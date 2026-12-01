"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { PhoneLine } from "@clothing-brand/shared";
import type { Invitation, Inviter, Registerer, Session, UserAgent } from "sip.js";
import { toast } from "@/components/ui/toast";
import { getErrorMessage } from "@/lib/api-client";
import { getPhoneLine } from "@/lib/api/phone-line";
import { dialableNumber } from "@/lib/admin/softphone-number";
import { SoftphoneDock } from "./softphone-dock";

/**
 * The admin's browser softphone (Settings › Integrations › IP Call BD). A Call button asks `resolveLine()` whether the
 * store has a line; if so it offers "Call in browser", which runs the call here over SIP / WebRTC (sip.js, loaded only
 * when the first call starts). The phone registers once and stays registered while the admin is open, so customers who
 * ring the line back reach the browser too. One call at a time.
 */

export type CallPhase = "connecting" | "ringing" | "incoming" | "active" | "ended";

export interface CallState {
  phase: CallPhase;
  direction: "out" | "in";
  number: string;
  name?: string;
  /** When the call was answered (for the timer). */
  answeredAt?: number;
  /** Set when the call ended because something went wrong — shown with a "Call from phone" fallback. */
  error?: string;
  muted: boolean;
}

interface SoftphoneContextValue {
  /** The store's line, fetched on first use. `null` while unknown. */
  resolveLine: () => Promise<PhoneLine>;
  call: (number: string, name?: string) => void;
  busy: boolean;
}

const SoftphoneContext = createContext<SoftphoneContextValue | null>(null);

export function useSoftphone(): SoftphoneContextValue | null {
  return useContext(SoftphoneContext);
}

type Sip = typeof import("sip.js");

const ICE_SERVERS: RTCIceServer[] = [{ urls: "stun:stun.l.google.com:19302" }];
const AUDIO_ONLY = { constraints: { audio: true, video: false } };
/** How long "Call ended" stays on screen. */
const ENDED_LINGER_MS = 3500;

function micErrorMessage(err: unknown): string {
  const name = (err as { name?: string } | null)?.name;
  if (name === "NotAllowedError" || name === "SecurityError") return "Microphone is blocked. Allow it for this site in the browser, or call from your phone.";
  if (name === "NotFoundError") return "No microphone found on this computer. Call from your phone instead.";
  return getErrorMessage(err, "The call could not start.");
}

export function SoftphoneProvider({ children }: { children: ReactNode }) {
  const [call, setCall] = useState<CallState | null>(null);
  const lineRef = useRef<Promise<PhoneLine> | null>(null);
  const sipRef = useRef<Sip | null>(null);
  const uaRef = useRef<UserAgent | null>(null);
  const registererRef = useRef<Registerer | null>(null);
  const sessionRef = useRef<Session | null>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const lingerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const resolveLine = useCallback(() => {
    if (!lineRef.current) {
      lineRef.current = getPhoneLine().catch((err) => {
        lineRef.current = null; // try again on the next click
        throw err;
      });
    }
    return lineRef.current;
  }, []);

  const finish = useCallback((error?: string) => {
    sessionRef.current = null;
    if (audioRef.current) audioRef.current.srcObject = null;
    // The first reason given wins: a refusal reports before or after the session's own "terminated".
    setCall((c) => (c ? { ...c, phase: "ended", error: c.error ?? error } : c));
  }, []);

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
          playRemoteAudio(session); // ringback / early media
        } else if (state === sip.SessionState.Established) {
          playRemoteAudio(session);
          setCall((c) => (c ? { ...c, phase: "active", answeredAt: Date.now() } : c));
        } else if (state === sip.SessionState.Terminated) {
          finish();
        }
      });
    },
    [finish, playRemoteAudio],
  );

  /** The registered user agent, started on first use and reused after. */
  const ensureAgent = useCallback(
    async (line: Extract<PhoneLine, { configured: true }>): Promise<{ sip: Sip; ua: UserAgent }> => {
      const sip = (sipRef.current ??= await import("sip.js"));
      if (uaRef.current?.isConnected() && registererRef.current?.state === sip.RegistererState.Registered) return { sip, ua: uaRef.current };

      const uri = sip.UserAgent.makeURI(`sip:${line.extension}@${line.domain}`);
      if (!uri) throw new Error("The IP Call BD extension in Settings › Integrations is not valid.");
      const ua = new sip.UserAgent({
        uri,
        transportOptions: { server: line.websocketUrl },
        authorizationUsername: line.extension,
        authorizationPassword: line.password,
        displayName: line.extension,
        logLevel: "error",
        sessionDescriptionHandlerFactoryOptions: { peerConnectionConfiguration: { iceServers: ICE_SERVERS } },
        delegate: {
          onInvite: (invitation: Invitation) => {
            if (sessionRef.current) {
              invitation.reject({ statusCode: 486 }).catch(() => {});
              return;
            }
            const from = invitation.remoteIdentity.uri.user ?? "Unknown";
            setCall({ phase: "incoming", direction: "in", number: from, name: invitation.remoteIdentity.displayName || undefined, muted: false });
            watch(invitation, sip);
          },
          onDisconnect: (err?: Error) => {
            registererRef.current = null;
            if (err && sessionRef.current) finish("The connection to IP Call BD dropped.");
          },
        },
      });
      await ua.start();
      const registerer = new sip.Registerer(ua, { expires: 300 });
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("IP Call BD did not answer. Check the extension and password in Settings › Integrations.")), 10_000);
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
                reject(new Error(code === 401 || code === 403 ? "IP Call BD refused the extension or password. Check them in Settings › Integrations." : `IP Call BD refused the line (${code}).`));
              },
            },
          })
          .catch((err) => {
            clearTimeout(timer);
            reject(err);
          });
      });
      uaRef.current = ua;
      registererRef.current = registerer;
      return { sip, ua };
    },
    [finish, watch],
  );

  const startCall = useCallback(
    (raw: string, name?: string) => {
      const number = dialableNumber(raw);
      if (!number) {
        toast.error("This phone number can't be dialled.");
        return;
      }
      if (sessionRef.current) {
        toast.warning("Finish the current call first.");
        return;
      }
      if (lingerRef.current) clearTimeout(lingerRef.current);
      setCall({ phase: "connecting", direction: "out", number, name, muted: false });

      void (async () => {
        try {
          const line = await resolveLine();
          if (!line.configured) throw new Error("IP Call BD is not set up. Add the line in Settings › Integrations.");
          // Ask for the microphone first, so a blocked mic says so instead of failing inside the SIP stack.
          const probe = await navigator.mediaDevices.getUserMedia({ audio: true });
          probe.getTracks().forEach((t) => t.stop());
          const { sip, ua } = await ensureAgent(line);
          const target = sip.UserAgent.makeURI(`sip:${number}@${line.domain}`);
          if (!target) throw new Error("This phone number can't be dialled.");
          const inviter: Inviter = new sip.Inviter(ua, target, { earlyMedia: true, sessionDescriptionHandlerOptions: AUDIO_ONLY });
          watch(inviter, sip);
          setCall((c) => (c ? { ...c, phase: "ringing" } : c));
          await inviter.invite({
            requestDelegate: {
              onReject: (response) => {
                const code = response.message.statusCode;
                const reason =
                  code === 486 || code === 600 ? "The number is busy."
                  : code === 404 || code === 484 ? "The line could not reach this number."
                  : code === 403 || code === 402 ? "The IP Call BD line is not allowed to call this number (check balance or call permission)."
                  : code === 408 || code === 480 ? "No answer."
                  : code === 487 ? undefined
                  : `The call was refused (${code}).`;
                if (reason) finish(reason);
              },
            },
          });
        } catch (err) {
          sessionRef.current = null;
          finish(micErrorMessage(err));
        }
      })();
    },
    [ensureAgent, finish, resolveLine, watch],
  );

  const hangUp = useCallback(() => {
    const session = sessionRef.current;
    const sip = sipRef.current;
    if (!session || !sip) {
      setCall(null);
      return;
    }
    try {
      if (session.state === sip.SessionState.Established) void session.bye();
      else if (session instanceof sip.Inviter) void session.cancel();
      else if (session instanceof sip.Invitation) void session.reject();
    } catch {
      /* already ending */
    }
    finish();
  }, [finish]);

  const answer = useCallback(() => {
    const session = sessionRef.current;
    const sip = sipRef.current;
    if (!session || !sip || !(session instanceof sip.Invitation)) return;
    session.accept({ sessionDescriptionHandlerOptions: AUDIO_ONLY }).catch((err) => finish(micErrorMessage(err)));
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

  // Leaving the admin (tab closed, signed out) ends the call and frees the registration.
  useEffect(() => {
    const stop = () => {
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
      if (lingerRef.current) clearTimeout(lingerRef.current);
    };
  }, []);

  // A normal hang-up fades on its own; an error stays until closed, since it carries the "call from phone" fallback.
  useEffect(() => {
    if (call?.phase !== "ended" || call.error) return;
    lingerRef.current = setTimeout(() => setCall((c) => (c?.phase === "ended" && !c.error ? null : c)), ENDED_LINGER_MS);
    return () => {
      if (lingerRef.current) clearTimeout(lingerRef.current);
    };
  }, [call?.phase, call?.error]);

  // Closing the tab mid-call asks first.
  useEffect(() => {
    if (!call || call.phase === "ended") return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [call]);

  const value = useMemo<SoftphoneContextValue>(
    () => ({ resolveLine, call: startCall, busy: Boolean(call && call.phase !== "ended") }),
    [call, resolveLine, startCall],
  );

  return (
    <SoftphoneContext.Provider value={value}>
      {children}
      <audio ref={audioRef} autoPlay hidden />
      {call && <SoftphoneDock call={call} onHangUp={hangUp} onAnswer={answer} onToggleMute={toggleMute} onTone={sendTone} onClose={() => setCall(null)} />}
    </SoftphoneContext.Provider>
  );
}
