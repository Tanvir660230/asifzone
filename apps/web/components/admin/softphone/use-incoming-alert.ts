"use client";

import { useEffect } from "react";
import type { CallState } from "./softphone-provider";

/** One ring: two short soft tones, repeated every RING_EVERY_MS until the call is answered, declined or gone. */
const RING_EVERY_MS = 2600;
const TONES = [
  { hz: 659, at: 0, len: 0.32 },
  { hz: 523, at: 0.4, len: 0.42 },
];

function ringOnce(ctx: AudioContext) {
  const start = ctx.currentTime + 0.02;
  for (const t of TONES) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = t.hz;
    // A short fade in and out, so it chimes rather than clicks.
    gain.gain.setValueAtTime(0, start + t.at);
    gain.gain.linearRampToValueAtTime(0.18, start + t.at + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + t.at + t.len);
    osc.connect(gain).connect(ctx.destination);
    osc.start(start + t.at);
    osc.stop(start + t.at + t.len + 0.05);
  }
}

/** Ask once, from a click (browsers allow the prompt only then), whether calls may show a desktop notification. */
export function askForCallAlerts() {
  if (typeof window === "undefined" || !("Notification" in window) || Notification.permission !== "default") return;
  void Notification.requestPermission().catch(() => {});
}

/**
 * A customer ringing in: a ringtone in this tab, and — when the admin is in another tab or window — a desktop
 * notification that brings them back. Both stop the moment the call is answered, declined or hangs up.
 */
export function useIncomingAlert(call: CallState | null) {
  const ringing = call?.phase === "incoming";
  const who = call ? (call.name ?? call.number) : "";
  useEffect(() => {
    if (!ringing) return;
    let ctx: AudioContext | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    try {
      ctx = new AudioContext();
      void ctx.resume().catch(() => {});
      ringOnce(ctx);
      timer = setInterval(() => ctx && ringOnce(ctx), RING_EVERY_MS);
    } catch {
      // No audio (blocked autoplay, old browser): the panel and notification still show the call.
    }

    let note: Notification | null = null;
    if ("Notification" in window && Notification.permission === "granted" && document.visibilityState !== "visible") {
      try {
        note = new Notification("Incoming call", { body: who, tag: "incoming-call", requireInteraction: true });
        note.onclick = () => {
          window.focus();
          note?.close();
        };
      } catch {
        // Some browsers only allow notifications from a service worker; the ringtone still plays.
      }
    }

    const title = document.title;
    document.title = `Incoming call · ${who}`;
    return () => {
      if (timer) clearInterval(timer);
      void ctx?.close().catch(() => {});
      note?.close();
      document.title = title;
    };
  }, [ringing, who]);
}
