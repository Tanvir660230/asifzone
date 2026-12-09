"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { NO_ANSWER_MIN_RINGING_MS, type CallerCard, type PhoneCallPresenceView, type PhoneCallResult, type PhoneLine } from "@clothing-brand/shared";
import type { Invitation, Inviter, Registerer, Session, UserAgent } from "sip.js";
import { toast } from "@/components/ui/toast";
import { getErrorMessage } from "@/lib/api-client";
import { getPhoneLine } from "@/lib/api/phone-line";
import * as callsApi from "@/lib/api/phone-calls";
import { callPresenceKey, getCallPresence, releaseRing, sendCallHeartbeat, setCallAvailability } from "@/lib/api/phone-calls";
import { refreshCallPush } from "@/lib/admin/call-push";
import { useCapabilities } from "@/hooks/use-capability";
import { DialPad } from "./dial-pad";
import { takeNextConfirmation } from "@/lib/api/admin-orders";
import { dialableNumber } from "@/lib/admin/softphone-number";
import { getStoreConfig } from "@/lib/store-config";
import { SoftphoneDock } from "./softphone-dock";
import { orderToConfirmAfterCall } from "@/lib/admin/caller-order";
import { askForCallAlerts, useIncomingAlert } from "./use-incoming-alert";
import { watchCallQuality, type CallQuality } from "./call-quality";

/**
 * The admin's browser softphone (Settings › Integrations › IP Call BD, or the admin's own line from Team). A Call button
 * asks `resolveLine()` whether there is a line; if so it offers "Call in browser", which runs the call here over SIP /
 * WebRTC (sip.js, loaded when the admin opens). The phone registers a moment after the admin opens and stays registered,
 * so a customer ringing back reaches the browser too. One call at a time.
 *
 * Every call is logged (PhoneCall, modules/phone-calls) and its result is announced to `useCallEnded` listeners — the
 * order's confirmation panel records "No answer" / "Busy" from it. The dialer works the Call now queue back to back.
 */

export type CallPhase = "late" | "connecting" | "ringing" | "incoming" | "active" | "ended";

export interface CallState {
  phase: CallPhase;
  direction: "out" | "in";
  number: string;
  name?: string;
  orderId?: string;
  answeredAt?: number;
  /** Final result once ended. */
  result?: PhoneCallResult;
  /** Shown with a "Call from phone" fallback. */
  error?: string;
  muted: boolean;
  /** The caller card (both directions): undefined while it loads, null when it could not load. */
  caller?: CallerCard | null;
  /** The logged call row once the call has ended (for its note). */
  callId?: string | null;
  quality?: CallQuality;
}

export interface CallEnded {
  callId: string | null;
  orderId?: string;
  direction: "out" | "in";
  result: PhoneCallResult;
}

export interface CallOptions {
  name?: string;
  orderId?: string;
}

/** This browser's hold on the line: off (no line, or calls off), connecting, ready to ring, or lost (retrying). */
export type LineState = "none" | "off" | "connecting" | "ready" | "error";

export interface LineStatus {
  state: LineState;
  /** Why it is not ready, in words. */
  error: string | null;
  /** This admin takes incoming calls (Phone menu). Off: no ring here, calls out still work. */
  available: boolean;
  setAvailable: (available: boolean) => void;
  /** Connect again now (after an error). */
  reconnect: () => void;
}

interface SoftphoneContextValue {
  resolveLine: () => Promise<PhoneLine>;
  call: (number: string, options?: CallOptions) => void;
  busy: boolean;
  /** Subscribe to finished calls; returns the unsubscribe. */
  onCallEnded: (listener: (e: CallEnded) => void) => () => void;
  dialer: { active: boolean; start: () => void; stop: () => void; next: () => void };
  line: LineStatus;
  /** The dial pad: type or paste any number and call it. */
  openDialPad: (number?: string) => void;
}

const SoftphoneContext = createContext<SoftphoneContextValue | null>(null);

export function useSoftphone(): SoftphoneContextValue | null {
  return useContext(SoftphoneContext);
}

/** Runs `listener` for every call that ends while the component is mounted. */
export function useCallEnded(listener: (e: CallEnded) => void): void {
  const softphone = useSoftphone();
  const ref = useRef(listener);
  ref.current = listener;
  useEffect(() => softphone?.onCallEnded((e) => ref.current(e)), [softphone]);
}

type Sip = typeof import("sip.js");

const ICE_SERVERS: RTCIceServer[] = [{ urls: "stun:stun.l.google.com:19302" }];
const AUDIO_ONLY = { constraints: { audio: true, video: false } };
const ENDED_LINGER_MS = 3500;
/** An answered call whose order still waits for confirmation keeps its "what happened?" buttons this long at most. */
const OUTCOME_LINGER_MS = 120_000;
/** How long after the admin opens the line registers in the background. */
const BACKGROUND_REGISTER_MS = 2500;
const ICE_GATHERING_TIMEOUT_MS = 1000;
/** Store-local hours outside which a call asks first. */
const CALL_HOURS = { from: 9, until: 21 };
const DIALER_KEY = "softphone.dialer";
/** A dropped line tries again after this, doubling up to RECONNECT_MAX_MS. */
const RECONNECT_MIN_MS = 3_000;
const RECONNECT_MAX_MS = 60_000;
/** Back on screen after this long away: the socket may have died quietly (phones suspend it), so connect afresh. */
const STALE_AFTER_HIDDEN_MS = 20_000;
const HEARTBEAT_MS = 60_000;

function micErrorMessage(err: unknown): string {
  const name = (err as { name?: string } | null)?.name;
  if (name === "NotAllowedError" || name === "SecurityError") return "Microphone is blocked. Allow it for this site in the browser, or call from your phone.";
  if (name === "NotFoundError") return "No microphone found on this computer. Call from your phone instead.";
  return getErrorMessage(err, "The call could not start.");
}

/** The SIP response to an INVITE, in words, with the result it is logged as. */
function rejection(code: number): { result: PhoneCallResult; error?: string } {
  if (code === 486 || code === 600) return { result: "BUSY", error: "The number is busy." };
  if (code === 408 || code === 480) return { result: "NO_ANSWER", error: "No answer." };
  if (code === 487) return { result: "CANCELLED" };
  if (code === 404 || code === 484) return { result: "FAILED", error: "The line could not reach this number." };
  if (code === 402 || code === 403) return { result: "FAILED", error: "The IP Call BD line is not allowed to call this number (check balance or call permission)." };
  return { result: "FAILED", error: `The call was refused (${code}).` };
}

function storeHour(): number {
  const { timezone } = getStoreConfig();
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", hour12: false }).format(new Date())) % 24;
}

export function SoftphoneProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const refreshLive = useCallback(() => void queryClient.invalidateQueries({ queryKey: ["phone-calls-live"] }), [queryClient]);
  const [call, setCall] = useState<CallState | null>(null);
  const [dialerActive, setDialerActive] = useState(false);
  const lineRef = useRef<Promise<PhoneLine> | null>(null);
  const sipRef = useRef<Sip | null>(null);
  const uaRef = useRef<UserAgent | null>(null);
  const registererRef = useRef<Registerer | null>(null);
  const sessionRef = useRef<Session | null>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const lingerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const listenersRef = useRef(new Set<(e: CallEnded) => void>());
  /** The call being logged: its PhoneCall id (once created), result so far, when it started ringing, who it is for. */
  const logRef = useRef<{ id: Promise<string | null>; rowId?: string; result?: PhoneCallResult; sipCode?: number; ringingSince: number; orderId?: string; direction: "out" | "in"; answered: boolean; done: boolean } | null>(null);
  /** Each dial gets a number; cancelling while it connects moves the number on, and the dial stops at its next step. */
  const attemptRef = useRef(0);
  /** A call is connecting, ringing or live — an incoming ring meanwhile is refused as busy. */
  const busyRef = useRef(false);
  /** The registration in progress (one at a time: the background one at load and a dial may meet). */
  const agentRef = useRef<Promise<{ sip: Sip; ua: UserAgent }> | null>(null);
  const stopQualityRef = useRef<(() => void) | null>(null);
  const pendingCallRef = useRef<{ number: string; options: CallOptions } | null>(null);
  const [lineState, setLineState] = useState<LineState>("none");
  const [lineError, setLineError] = useState<string | null>(null);
  const [dialPad, setDialPad] = useState<{ open: boolean; number: string }>({ open: false, number: "" });
  /** Takes incoming calls (the Phone menu's switch); read inside SIP callbacks, so a ref beside the query. */
  const availableRef = useRef(true);
  /** The agent was stopped on purpose (calls off, page leaving): its disconnect is not a dropped line. */
  const quietRef = useRef(false);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const backoffRef = useRef(RECONNECT_MIN_MS);
  const connectRef = useRef<() => void>(() => {});
  const { can, ready } = useCapabilities();
  const mayCall = ready && can("orders.view");
  const presence = useQuery({ queryKey: callPresenceKey, queryFn: getCallPresence, enabled: mayCall, staleTime: 30_000, refetchInterval: 60_000, retry: false });
  const available = presence.data?.me.available ?? true;
  availableRef.current = available;

  // The dialer survives a reload (it moves page to page).
  useEffect(() => {
    setDialerActive(sessionStorage.getItem(DIALER_KEY) === "1");
  }, []);

  const resolveLine = useCallback(() => {
    if (!lineRef.current) {
      lineRef.current = getPhoneLine().catch((err) => {
        lineRef.current = null;
        throw err;
      });
    }
    return lineRef.current;
  }, []);

  /** Off the line on purpose (calls off): unregister, close the socket, and don't reconnect. */
  const goQuiet = useCallback(() => {
    quietRef.current = true;
    if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
    reconnectTimerRef.current = null;
    const ua = uaRef.current;
    const registerer = registererRef.current;
    uaRef.current = null;
    registererRef.current = null;
    if (ua) void (registerer ? registerer.unregister().catch(() => {}) : Promise.resolve()).finally(() => ua.stop().catch(() => {}));
    setLineState((s) => (s === "none" ? s : "off"));
    setLineError(null);
  }, []);

  /** Starts the log row for a call; never blocks or fails the call itself. */
  const beginLog = useCallback((direction: "out" | "in", number: string, orderId?: string) => {
    const log: NonNullable<typeof logRef.current> = { id: Promise.resolve(null), ringingSince: Date.now(), orderId, direction, answered: false, done: false };
    log.id = callsApi
      .startPhoneCall({ direction: direction === "out" ? "OUT" : "IN", phone: number, orderId })
      .then((r) => {
        log.rowId = r.id;
        refreshLive();
        return r.id;
      })
      .catch(() => null);
    logRef.current = log;
  }, [refreshLive]);

  /** Ends the call: logs the result once, tells listeners, shows "Call ended" or the error. */
  const finish = useCallback((fallback: PhoneCallResult, error?: string) => {
    sessionRef.current = null;
    busyRef.current = false;
    // Calls off: the line was taken only for this call out; let it go again once the call is over.
    if (!availableRef.current) setTimeout(() => !busyRef.current && !availableRef.current && goQuiet(), 1500);
    // The line dropped during the call (reconnecting waits for the call to end): join again now.
    else if (!registererRef.current) {
      backoffRef.current = RECONNECT_MIN_MS;
      connectRef.current();
    }
    stopQualityRef.current?.();
    stopQualityRef.current = null;
    if (audioRef.current) audioRef.current.srcObject = null;
    const log = logRef.current;
    let result: PhoneCallResult = fallback;
    if (log && !log.done) {
      log.done = true;
      result = log.answered ? "ANSWERED" : (log.result ?? fallback);
      // Hanging up after a long ring is a call nobody answered, not a mis-tap.
      if (result === "CANCELLED" && log.direction === "out" && Date.now() - log.ringingSince >= NO_ANSWER_MIN_RINGING_MS) result = "NO_ANSWER";
      if (log.direction === "in" && result === "CANCELLED") result = "MISSED";
      const sipCode = log.sipCode;
      void log.id.then((id) => {
        // An incoming call carries the order caller ID found, so it shows on that order.
        const orderId = log.direction === "in" ? log.orderId : undefined;
        if (id && result !== "RINGING") void callsApi.finishPhoneCall(id, { result, sipCode, answered: log.answered, orderId }).then(refreshLive, () => {});
        const event: CallEnded = { callId: id, orderId: log.orderId, direction: log.direction, result };
        // Rings this browser never handled (answered elsewhere, missed) have no note to write.
        if (id && result !== "ELSEWHERE" && result !== "MISSED") setCall((c) => (c && c.phase === "ended" && c.callId === undefined ? { ...c, callId: id } : c));
        listenersRef.current.forEach((l) => l(event));
      });
    }
    setCall((c) => (c ? { ...c, phase: "ended", result: c.result ?? result, error: c.error ?? error } : c));
  }, [goQuiet, refreshLive]);

  const playRemoteAudio = useCallback((session: Session) => {
    const pc = (session.sessionDescriptionHandler as { peerConnection?: RTCPeerConnection } | undefined)?.peerConnection;
    const audio = audioRef.current;
    if (!pc || !audio) return;
    const stream = new MediaStream();
    const add = (track: MediaStreamTrack | null) => {
      if (track?.kind === "audio" && !stream.getTracks().includes(track)) stream.addTrack(track);
    };
    pc.getReceivers().forEach((r) => add(r.track));
    pc.addEventListener("track", (e) => add(e.track));
    audio.srcObject = stream;
    audio.play().catch(() => {});
  }, []);

  const watch = useCallback(
    (session: Session, sip: Sip) => {
      sessionRef.current = session;
      session.stateChange.addListener((state) => {
        if (sessionRef.current !== session) return;
        if (state === sip.SessionState.Establishing) {
          playRemoteAudio(session);
        } else if (state === sip.SessionState.Established) {
          playRemoteAudio(session);
          const log = logRef.current;
          if (log && !log.answered) {
            log.answered = true;
            void log.id.then((id) => {
              if (id) void callsApi.markPhoneCallAnswered(id).catch(() => {});
            });
          }
          setCall((c) => (c ? { ...c, phase: "active", answeredAt: Date.now() } : c));
          const pc = (session.sessionDescriptionHandler as { peerConnection?: RTCPeerConnection } | undefined)?.peerConnection;
          stopQualityRef.current?.();
          stopQualityRef.current = pc ? watchCallQuality(pc, (quality) => setCall((c) => (c ? { ...c, quality } : c))) : null;
        } else if (state === sip.SessionState.Terminated) {
          finish("CANCELLED");
        }
      });
    },
    [finish, playRemoteAudio],
  );

  const registerAgent = useCallback(
    async (line: Extract<PhoneLine, { configured: true }>): Promise<{ sip: Sip; ua: UserAgent }> => {
      const sip = (sipRef.current ??= await import("sip.js"));
      if (uaRef.current?.isConnected() && registererRef.current?.state === sip.RegistererState.Registered) return { sip, ua: uaRef.current };
      // A dropped or half-registered agent is stopped before a new one starts (one socket, one registration per tab).
      if (uaRef.current) {
        const old = uaRef.current;
        uaRef.current = null;
        registererRef.current = null;
        void old.stop().catch(() => {});
      }
      quietRef.current = false;
      setLineState("connecting");

      const uri = sip.UserAgent.makeURI(`sip:${line.extension}@${line.domain}`);
      if (!uri) throw new Error("The IP Call BD extension is not valid.");
      const ua = new sip.UserAgent({
        uri,
        transportOptions: { server: line.websocketUrl },
        authorizationUsername: line.extension,
        authorizationPassword: line.password,
        displayName: line.extension,
        logLevel: "error",
        // Without a cap the browser waits up to 5 s gathering network routes before the call goes out (seen on the first
        // live call, 2026-12-02); the host and STUN candidates arrive well inside a second.
        sessionDescriptionHandlerFactoryOptions: { peerConnectionConfiguration: { iceServers: ICE_SERVERS }, iceGatheringTimeout: ICE_GATHERING_TIMEOUT_MS },
        delegate: {
          onInvite: (invitation: Invitation) => {
            if (sessionRef.current || busyRef.current) {
              invitation.reject({ statusCode: 486 }).catch(() => {});
              return;
            }
            // Calls off (registered only to call out): not here; the other phones on the line keep ringing.
            if (!availableRef.current) {
              invitation.reject({ statusCode: 480 }).catch(() => {});
              return;
            }
            busyRef.current = true;
            const from = dialableNumber(invitation.remoteIdentity.uri.user ?? "") ?? "Unknown";
            if (lingerRef.current) clearTimeout(lingerRef.current);
            setCall({ phase: "incoming", direction: "in", number: from, name: invitation.remoteIdentity.displayName || undefined, muted: false });
            beginLog("in", from);
            watch(invitation, sip);
            // Rung off because another phone on the line answered ("Call completed elsewhere", cause 200): not missed.
            invitation.delegate = {
              onCancel: (cancel) => {
                const reason = cancel.request.getHeader("Reason") ?? "";
                if (logRef.current && /cause=200|completed elsewhere/i.test(reason)) logRef.current.result = "ELSEWHERE";
              },
            };
            // The caller card: who this is, what is open and why they most likely call. The call is logged on the
            // order the card points at (the reason's order, else their newest).
            callsApi
              .lookupCaller(from)
              .then((caller) => {
                const orderId = caller.reason.orderId ?? caller.lastOrder?.id;
                setCall((c) => (c?.number === from ? { ...c, caller, name: c.name ?? caller.contact?.name ?? caller.customerName ?? undefined, orderId } : c));
                if (logRef.current && orderId) logRef.current.orderId = orderId;
              })
              .catch(() => setCall((c) => (c?.number === from ? { ...c, caller: null } : c)));
          },
          onDisconnect: (err?: Error) => {
            if (uaRef.current !== ua) return;
            registererRef.current = null;
            if (err && sessionRef.current) finish("FAILED", "The connection to IP Call BD dropped.");
            if (quietRef.current) return;
            // A dropped line (network change, the phone slept): say so and try again, so calls keep reaching this page.
            setLineState("error");
            setLineError("The connection to IP Call BD dropped. Reconnecting…");
            connectRef.current();
          },
        },
      });
      try {
        await ua.start();
      } catch (err) {
        void ua.stop().catch(() => {});
        setLineState("error");
        setLineError(navigator.onLine ? "Can't reach IP Call BD. Trying again…" : "No internet. Calls will reach this page once it is back.");
        throw err;
      }
      const registerer = new sip.Registerer(ua, { expires: 300 });
      const registered = new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("IP Call BD did not answer. Check the extension and password.")), 10_000);
        registerer.stateChange.addListener((state) => {
          if (state === sip.RegistererState.Registered) {
            clearTimeout(timer);
            resolve();
          }
        });
        registerer
          .register({
            requestDelegate: {
              onReject: (response) => {
                clearTimeout(timer);
                const code = response.message.statusCode;
                // A refused extension/password is not retried on its own (every try would be one more failed login).
                reject(
                  code === 401 || code === 403
                    ? Object.assign(new Error("IP Call BD refused the extension or password. Check them in Settings › Integrations (or Team for your own line)."), { refused: true })
                    : new Error(`IP Call BD refused the line (${code}).`),
                );
              },
            },
          })
          .catch((err) => {
            clearTimeout(timer);
            reject(err);
          });
      });
      try {
        await registered;
      } catch (err) {
        // Refused or no answer: close this socket rather than leave it open for the next try to pile onto.
        void ua.stop().catch(() => {});
        setLineState("error");
        setLineError(getErrorMessage(err, "Could not connect to IP Call BD."));
        throw err;
      }
      uaRef.current = ua;
      registererRef.current = registerer;
      backoffRef.current = RECONNECT_MIN_MS;
      setLineState("ready");
      setLineError(null);
      // The registration lapsed without the socket closing (a refresh the server refused or never answered): reconnect.
      registerer.stateChange.addListener((state) => {
        if (registererRef.current !== registerer || quietRef.current) return;
        if (state === sip.RegistererState.Unregistered || state === sip.RegistererState.Terminated) {
          registererRef.current = null;
          setLineState("error");
          setLineError("This page lost its place on the line. Reconnecting…");
          connectRef.current();
        }
      });
      return { sip, ua };
    },
    [beginLog, finish, watch],
  );

  const ensureAgent = useCallback(
    (line: Extract<PhoneLine, { configured: true }>) => {
      agentRef.current ??= registerAgent(line).finally(() => {
        agentRef.current = null;
      });
      return agentRef.current;
    },
    [registerAgent],
  );

  const dial = useCallback(
    (number: string, options: CallOptions) => {
      setCall({ phase: "connecting", direction: "out", number, name: options.name, orderId: options.orderId, muted: false });
      // The same caller card on an outgoing call, so staff see what is open before the customer picks up.
      callsApi
        .lookupCaller(number)
        .then((caller) => setCall((c) => (c?.number === number && c.direction === "out" ? { ...c, caller } : c)))
        .catch(() => setCall((c) => (c?.number === number && c.direction === "out" ? { ...c, caller: null } : c)));
      const attempt = ++attemptRef.current;
      const cancelled = () => attempt !== attemptRef.current;
      busyRef.current = true;
      void (async () => {
        try {
          const line = await resolveLine();
          if (cancelled()) return;
          if (!line.configured) throw new Error("IP Call BD is not set up. Add the line in Settings › Integrations.");
          const probe = await navigator.mediaDevices.getUserMedia({ audio: true });
          probe.getTracks().forEach((t) => t.stop());
          if (cancelled()) return;
          const { sip, ua } = await ensureAgent(line);
          if (cancelled()) return;
          const target = sip.UserAgent.makeURI(`sip:${number}@${line.domain}`);
          if (!target) throw new Error("This phone number can't be dialled.");
          const inviter: Inviter = new sip.Inviter(ua, target, { earlyMedia: true, sessionDescriptionHandlerOptions: AUDIO_ONLY });
          beginLog("out", number, options.orderId);
          watch(inviter, sip);
          await inviter.invite({
            requestDelegate: {
              // 180 Ringing / 183 Session Progress: the customer's phone is ringing now.
              onProgress: () => setCall((c) => (c?.phase === "connecting" ? { ...c, phase: "ringing" } : c)),
              onReject: (response) => {
                const code = response.message.statusCode ?? 0;
                const { result, error } = rejection(code);
                if (logRef.current) Object.assign(logRef.current, { result, sipCode: code });
                if (error) setCall((c) => (c ? { ...c, error: c.error ?? error } : c));
              },
            },
          });
        } catch (err) {
          if (!cancelled()) finish("FAILED", micErrorMessage(err));
        }
      })();
    },
    [beginLog, ensureAgent, finish, resolveLine, watch],
  );

  const startCall = useCallback(
    (raw: string, options: CallOptions = {}) => {
      // A click: the one moment the browser lets us ask for desktop call alerts.
      askForCallAlerts();
      const number = dialableNumber(raw);
      if (!number) {
        toast.error("This phone number can't be dialled.");
        return;
      }
      if (sessionRef.current || (call && call.phase !== "ended")) {
        toast.warning("Finish the current call first.");
        return;
      }
      if (lingerRef.current) clearTimeout(lingerRef.current);
      logRef.current = null;
      const hour = storeHour();
      if (hour < CALL_HOURS.from || hour >= CALL_HOURS.until) {
        pendingCallRef.current = { number, options };
        setCall({ phase: "late", direction: "out", number, name: options.name, orderId: options.orderId, muted: false });
        return;
      }
      dial(number, options);
    },
    [call, dial],
  );

  const callAnyway = useCallback(() => {
    const pending = pendingCallRef.current;
    pendingCallRef.current = null;
    if (pending) dial(pending.number, pending.options);
  }, [dial]);

  const hangUp = useCallback(() => {
    const session = sessionRef.current;
    const sip = sipRef.current;
    if (!session || !sip) {
      // Still connecting (no call placed yet): stop the dial where it is.
      attemptRef.current += 1;
      busyRef.current = false;
      setCall(null);
      return;
    }
    // The dial in progress stops reporting: a cancelled call ends as cancelled, not as the error its teardown raises.
    attemptRef.current += 1;
    let result: PhoneCallResult = "CANCELLED";
    try {
      if (session.state === sip.SessionState.Established) {
        result = "ANSWERED";
        void session.bye();
      } else if (session instanceof sip.Inviter) void session.cancel();
      else if (session instanceof sip.Invitation) {
        result = "DECLINED";
        if (logRef.current) logRef.current.result = "DECLINED";
        void session.reject();
        void releaseRing(session.request.callId).catch(() => {});
      }
    } catch {
      /* already ending */
    }
    finish(result);
  }, [finish]);

  const answer = useCallback(() => {
    const session = sessionRef.current;
    const sip = sipRef.current;
    if (!session || !sip || !(session instanceof sip.Invitation)) return;
    askForCallAlerts();
    session.accept({ sessionDescriptionHandlerOptions: AUDIO_ONLY }).catch((err) => finish("FAILED", micErrorMessage(err)));
  }, [finish]);

  const toggleMute = useCallback(() => {
    const pc = (sessionRef.current?.sessionDescriptionHandler as { peerConnection?: RTCPeerConnection } | undefined)?.peerConnection;
    if (!pc) return;
    setCall((c) => {
      if (!c) return c;
      const muted = !c.muted;
      pc.getSenders().forEach((s) => {
        if (s.track?.kind === "audio") s.track.enabled = !muted;
      });
      return { ...c, muted };
    });
  }, []);

  const sendTone = useCallback((tone: string) => {
    const pc = (sessionRef.current?.sessionDescriptionHandler as { peerConnection?: RTCPeerConnection } | undefined)?.peerConnection;
    pc?.getSenders().find((s) => s.track?.kind === "audio")?.dtmf?.insertDTMF(tone, 100, 70);
  }, []);

  // Dialer: claim the next Call now order and open it; its confirmation panel starts the call.
  const dialerNext = useCallback(() => {
    takeNextConfirmation()
      .then(({ next }) => {
        if (!next) {
          sessionStorage.removeItem(DIALER_KEY);
          setDialerActive(false);
          toast.success("Call now is empty — every order has been called.");
          return;
        }
        router.push(`/admin/orders/${next.orderId}?dial=1`);
      })
      .catch((err) => toast.error(getErrorMessage(err, "Could not take the next call")));
  }, [router]);

  const dialer = useMemo(
    () => ({
      active: dialerActive,
      start: () => {
        sessionStorage.setItem(DIALER_KEY, "1");
        setDialerActive(true);
        dialerNext();
      },
      stop: () => {
        sessionStorage.removeItem(DIALER_KEY);
        setDialerActive(false);
      },
      next: dialerNext,
    }),
    [dialerActive, dialerNext],
  );

  useEffect(() => {
    const stop = () => {
      // A call still going when the tab closes: hang it up and send its end on a request that outlives the page.
      const session = sessionRef.current;
      const sip = sipRef.current;
      const log = logRef.current;
      if (session && sip) {
        try {
          if (session.state === sip.SessionState.Established) void session.bye();
          else if (session instanceof sip.Inviter) void session.cancel();
          else if (session instanceof sip.Invitation) void session.reject();
        } catch {
          /* already ending */
        }
      }
      if (log && !log.done && log.rowId) {
        log.done = true;
        const result: PhoneCallResult = log.answered ? "ANSWERED" : log.direction === "in" ? "MISSED" : "CANCELLED";
        void callsApi.finishPhoneCall(log.rowId, { result, answered: log.answered, orderId: log.direction === "in" ? log.orderId : undefined }, { keepalive: true }).catch(() => {});
      }
      sessionRef.current = null;
      quietRef.current = true;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      registererRef.current?.unregister().catch(() => {});
      uaRef.current?.stop().catch(() => {});
      uaRef.current = null;
      registererRef.current = null;
    };
    window.addEventListener("pagehide", stop);
    return () => {
      window.removeEventListener("pagehide", stop);
      stop();
      stopQualityRef.current?.();
      if (lingerRef.current) clearTimeout(lingerRef.current);
    };
  }, []);

  /** Joins the line now (with a line set up and calls on). On failure, tries again later with a growing pause. */
  const connectNow = useCallback(() => {
    if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
    reconnectTimerRef.current = null;
    if (!availableRef.current) return;
    // Never during a call: a new agent stops the old one, and the call with it. finish() reconnects afterwards.
    if (busyRef.current || sessionRef.current) return;
    resolveLine()
      .then((line) => {
        if (!line.configured) {
          setLineState("none");
          return;
        }
        return ensureAgent(line).then(() => undefined);
      })
      .catch((err: unknown) => {
        if (!(err as { refused?: boolean } | null)?.refused) connectRef.current();
      });
  }, [ensureAgent, resolveLine]);

  // A dropped line or a failed try: again after a pause (3 s, doubling to a minute), while calls are on.
  connectRef.current = () => {
    if (reconnectTimerRef.current || !availableRef.current || quietRef.current) return;
    const delay = backoffRef.current;
    backoffRef.current = Math.min(RECONNECT_MAX_MS, delay * 2);
    reconnectTimerRef.current = setTimeout(() => {
      reconnectTimerRef.current = null;
      connectNow();
    }, delay);
  };

  // With a line and calls on, the browser registers a moment after the admin opens — so a customer ringing reaches it
  // even before anyone has called out. Calls off: it leaves the line (calls out still work: they join for the call).
  useEffect(() => {
    if (!mayCall) return;
    if (!available) {
      if (!busyRef.current) goQuiet();
      return;
    }
    quietRef.current = false;
    const t = setTimeout(connectNow, uaRef.current ? 0 : BACKGROUND_REGISTER_MS);
    return () => clearTimeout(t);
  }, [available, mayCall, connectNow, goQuiet]);

  // Phones suspend a page in the background and its socket can die without a word. Back on screen after a while, or
  // back online: connect afresh (unless a call is going), so the next ring reaches this page.
  useEffect(() => {
    let hiddenAt = 0;
    const wake = () => {
      if (document.visibilityState === "hidden") {
        hiddenAt = Date.now();
        return;
      }
      if (!availableRef.current || busyRef.current || sessionRef.current) return;
      const away = hiddenAt ? Date.now() - hiddenAt : 0;
      hiddenAt = 0;
      const sip = sipRef.current;
      const registered = Boolean(sip && uaRef.current?.isConnected() && registererRef.current?.state === sip.RegistererState.Registered);
      if (registered && away < STALE_AFTER_HIDDEN_MS) return;
      if (registered) {
        // Looked alive, but after this long away it may not be: drop it quietly and join again.
        registererRef.current = null;
      }
      backoffRef.current = RECONNECT_MIN_MS;
      connectNow();
    };
    const online = () => {
      backoffRef.current = RECONNECT_MIN_MS;
      if (availableRef.current && !busyRef.current) connectNow();
    };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", online);
    return () => {
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", online);
    };
  }, [connectNow]);

  // While this page has the line: tell the server every minute (and on every show / hide), so the team sees who takes
  // calls and phones get a notification only when nobody is looking at the admin.
  useEffect(() => {
    if (lineState !== "ready") return;
    const beat = () => void sendCallHeartbeat({ registered: true, onScreen: document.visibilityState === "visible" }).catch(() => {});
    beat();
    const id = setInterval(beat, HEARTBEAT_MS);
    document.addEventListener("visibilitychange", beat);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", beat);
      // Off the line: this page can't ring, so the phones get the notification again.
      void sendCallHeartbeat({ registered: false, onScreen: false }).catch(() => {});
    };
  }, [lineState]);

  // A call notification tapped while this admin is open (public/sw.js): show its page — unless a call is going, which a
  // navigation would end; then the tap only brought the admin forward.
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const open = (e: MessageEvent) => {
      const msg = e.data as { type?: string; path?: unknown } | null;
      if (msg?.type !== "open-from-notification" || typeof msg.path !== "string" || !msg.path.startsWith("/admin")) return;
      if (busyRef.current || sessionRef.current) return;
      router.push(msg.path);
    };
    navigator.serviceWorker.addEventListener("message", open);
    return () => navigator.serviceWorker.removeEventListener("message", open);
  }, [router]);

  // A phone set up for call notifications re-sends its subscription on each open (browsers rotate them now and then).
  useEffect(() => {
    if (mayCall) void refreshCallPush();
  }, [mayCall]);

  const setAvailable = useCallback(
    (next: boolean) => {
      const previous = queryClient.getQueryData<PhoneCallPresenceView>(callPresenceKey);
      if (previous) queryClient.setQueryData<PhoneCallPresenceView>(callPresenceKey, { ...previous, me: { available: next } });
      availableRef.current = next;
      setCallAvailability(next)
        .then(() => {
          toast.success(next ? "Calls on — incoming calls ring here." : "Calls off — incoming calls go to the rest of the team.");
          void queryClient.invalidateQueries({ queryKey: callPresenceKey });
        })
        .catch((err) => {
          if (previous) queryClient.setQueryData(callPresenceKey, previous);
          toast.error(getErrorMessage(err, "Could not change it. Try again."));
        });
    },
    [queryClient],
  );

  const reconnect = useCallback(() => {
    backoffRef.current = RECONNECT_MIN_MS;
    registererRef.current = null;
    connectNow();
  }, [connectNow]);

  const openDialPad = useCallback((number = "") => setDialPad({ open: true, number }), []);

  // A normal hang-up fades on its own; an error or a no-answer stays (they carry follow-up actions).
  useEffect(() => {
    if (call?.phase !== "ended" || call.error || call.result === "NO_ANSWER" || call.result === "BUSY") return;
    // A call that settles an order waiting for confirmation stays a while longer for its buttons (call-outcome-quick),
    // which close it once answered — here or on the order.
    const asks = Boolean(call.answeredAt && orderToConfirmAfterCall(call.caller, call.orderId));
    lingerRef.current = setTimeout(() => setCall((c) => (c?.phase === "ended" && !c.error ? null : c)), asks ? OUTCOME_LINGER_MS : ENDED_LINGER_MS);
    return () => {
      if (lingerRef.current) clearTimeout(lingerRef.current);
    };
  }, [call?.phase, call?.error, call?.result, call?.answeredAt, call?.caller, call?.orderId]);

  useEffect(() => {
    if (!call || call.phase === "ended" || call.phase === "late") return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [call]);

  const onCallEnded = useCallback((listener: (e: CallEnded) => void) => {
    listenersRef.current.add(listener);
    return () => {
      listenersRef.current.delete(listener);
    };
  }, []);

  const value = useMemo<SoftphoneContextValue>(
    () => ({
      resolveLine,
      call: startCall,
      busy: Boolean(call && call.phase !== "ended"),
      onCallEnded,
      dialer,
      line: { state: lineState, error: lineError, available, setAvailable, reconnect },
      openDialPad,
    }),
    [available, call, dialer, lineError, lineState, onCallEnded, openDialPad, reconnect, resolveLine, setAvailable, startCall],
  );

  useIncomingAlert(call);

  return (
    <SoftphoneContext.Provider value={value}>
      {children}
      <audio ref={audioRef} autoPlay hidden />
      <DialPad
        open={dialPad.open}
        initialNumber={dialPad.number}
        onClose={() => setDialPad((d) => ({ ...d, open: false }))}
        onCall={(number, options) => {
          setDialPad({ open: false, number: "" });
          startCall(number, options);
        }}
      />
      {call && (
        <SoftphoneDock
          call={call}
          onHangUp={hangUp}
          onAnswer={answer}
          onToggleMute={toggleMute}
          onTone={sendTone}
          onCallAnyway={callAnyway}
          onClose={() => setCall(null)}
        />
      )}
    </SoftphoneContext.Provider>
  );
}
