"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { NO_ANSWER_MIN_RINGING_MS, type CallerCard, type PhoneCallResult, type PhoneLine } from "@clothing-brand/shared";
import type { Invitation, Inviter, Registerer, Session, UserAgent } from "sip.js";
import { toast } from "@/components/ui/toast";
import { getErrorMessage } from "@/lib/api-client";
import { getPhoneLine } from "@/lib/api/phone-line";
import * as callsApi from "@/lib/api/phone-calls";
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

interface SoftphoneContextValue {
  resolveLine: () => Promise<PhoneLine>;
  call: (number: string, options?: CallOptions) => void;
  busy: boolean;
  /** Subscribe to finished calls; returns the unsubscribe. */
  onCallEnded: (listener: (e: CallEnded) => void) => () => void;
  dialer: { active: boolean; start: () => void; stop: () => void; next: () => void };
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
  }, [refreshLive]);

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
            registererRef.current = null;
            if (err && sessionRef.current) finish("FAILED", "The connection to IP Call BD dropped.");
          },
        },
      });
      await ua.start();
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
                reject(new Error(code === 401 || code === 403 ? "IP Call BD refused the extension or password. Check them in Settings › Integrations (or Team for your own line)." : `IP Call BD refused the line (${code}).`));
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
        throw err;
      }
      uaRef.current = ua;
      registererRef.current = registerer;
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

  // With a line, the browser registers a moment after the admin opens — so a customer ringing back reaches it even before
  // anyone has called out. Quietly: no line, no permission or a refused password just leaves it unregistered.
  useEffect(() => {
    const t = setTimeout(() => {
      resolveLine()
        .then((line) => (line.configured ? ensureAgent(line) : undefined))
        .catch(() => {});
    }, BACKGROUND_REGISTER_MS);
    return () => clearTimeout(t);
  }, [ensureAgent, resolveLine]);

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
    () => ({ resolveLine, call: startCall, busy: Boolean(call && call.phase !== "ended"), onCallEnded, dialer }),
    [call, dialer, onCallEnded, resolveLine, startCall],
  );

  useIncomingAlert(call);

  return (
    <SoftphoneContext.Provider value={value}>
      {children}
      <audio ref={audioRef} autoPlay hidden />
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
