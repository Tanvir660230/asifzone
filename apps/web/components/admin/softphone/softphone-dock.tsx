"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Grid3x3, Mic, MicOff, Phone, PhoneIncoming, PhoneOff, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { CallState } from "./softphone-provider";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"];

function useElapsed(since?: number): string {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!since) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [since]);
  if (!since) return "";
  const s = Math.max(0, Math.floor((now - since) / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

function statusText(call: CallState, elapsed: string): string {
  switch (call.phase) {
    case "connecting":
      return "Connecting…";
    case "ringing":
      return "Ringing…";
    case "incoming":
      return "Incoming call";
    case "active":
      return elapsed;
    case "ended":
      return call.error ? "Call failed" : elapsed ? `Call ended · ${elapsed}` : "Call ended";
  }
}

interface SoftphoneDockProps {
  call: CallState;
  onHangUp: () => void;
  onAnswer: () => void;
  onToggleMute: () => void;
  onTone: (tone: string) => void;
  onClose: () => void;
}

/** The call in progress, pinned above everything in the bottom corner (above the phone tab bar), so staff can keep
 * working the order while they talk. */
export function SoftphoneDock({ call, onHangUp, onAnswer, onToggleMute, onTone, onClose }: SoftphoneDockProps) {
  const [keypad, setKeypad] = useState(false);
  const [frozen, setFrozen] = useState<string>("");
  const elapsed = useElapsed(call.phase === "active" ? call.answeredAt : undefined);
  // Keep the talk time on the "Call ended" line after the timer stops.
  useEffect(() => {
    if (elapsed) setFrozen(elapsed);
  }, [elapsed]);
  useEffect(() => {
    if (call.phase === "connecting") setFrozen("");
  }, [call.phase]);

  if (typeof document === "undefined") return null;
  const live = call.phase !== "ended";
  const title = call.name ?? call.number;

  return createPortal(
    <section
      role="region"
      aria-label="Phone call"
      className="ui-floating fixed bottom-[calc(var(--dock-offset)+1rem)] right-4 z-overlay w-[min(20rem,calc(100vw-2rem))] p-4 animate-pop-in"
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className={cn(
            "flex h-10 w-10 shrink-0 items-center justify-center rounded-full",
            call.error ? "bg-danger-50 text-danger-600" : live ? "bg-accent/10 text-accent" : "bg-ink-900/[0.05] text-fg-muted",
          )}
        >
          {call.phase === "incoming" ? <PhoneIncoming size={18} /> : call.error ? <PhoneOff size={18} /> : <Phone size={18} />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-fg">{title}</p>
          {call.name && <p className="tabular-nums text-xs text-fg-muted">{call.number}</p>}
          <p aria-live="polite" className={cn("mt-0.5 text-xs tabular-nums", call.error ? "text-danger-600" : "text-fg-subtle")}>
            {statusText(call, call.phase === "ended" ? frozen : elapsed)}
          </p>
        </div>
        {!live && (
          <button type="button" onClick={onClose} aria-label="Close" className="-mr-1 -mt-1 rounded-full p-1.5 text-fg-subtle transition-colors hover:bg-ink-900/[0.05] hover:text-fg">
            <X size={16} />
          </button>
        )}
      </div>

      {call.error && (
        <div className="mt-3 space-y-2">
          <p className="text-sm text-fg-muted">{call.error}</p>
          <a href={`tel:${call.number}`} className="inline-flex items-center gap-1.5 text-sm font-medium text-accent underline-offset-2 hover:underline">
            <Phone size={14} aria-hidden="true" /> Call from phone instead
          </a>
        </div>
      )}

      {call.phase === "incoming" && (
        <div className="mt-4 grid grid-cols-2 gap-2">
          <Button variant="destructive" onClick={onHangUp}>
            <PhoneOff size={16} aria-hidden="true" /> Decline
          </Button>
          <Button onClick={onAnswer}>
            <Phone size={16} aria-hidden="true" /> Answer
          </Button>
        </div>
      )}

      {(call.phase === "connecting" || call.phase === "ringing" || call.phase === "active") && (
        <>
          {keypad && call.phase === "active" && (
            <div className="mt-3 grid grid-cols-3 gap-1.5" role="group" aria-label="Keypad">
              {KEYS.map((k) => (
                <Button key={k} variant="outline" size="sm" className="h-10 text-base tabular-nums" onClick={() => onTone(k)}>
                  {k}
                </Button>
              ))}
            </div>
          )}
          <div className="mt-4 flex items-center gap-2">
            <Button
              variant="outline"
              size="icon"
              onClick={onToggleMute}
              disabled={call.phase !== "active"}
              aria-pressed={call.muted}
              aria-label={call.muted ? "Unmute" : "Mute"}
              title={call.muted ? "Unmute" : "Mute"}
            >
              {call.muted ? <MicOff size={17} /> : <Mic size={17} />}
            </Button>
            <Button
              variant="outline"
              size="icon"
              onClick={() => setKeypad((k) => !k)}
              disabled={call.phase !== "active"}
              aria-pressed={keypad}
              aria-label="Keypad"
              title="Keypad"
            >
              <Grid3x3 size={17} />
            </Button>
            <Button variant="destructive" className="ml-auto flex-1" onClick={onHangUp}>
              <PhoneOff size={16} aria-hidden="true" /> {call.phase === "active" ? "Hang up" : "Cancel"}
            </Button>
          </div>
        </>
      )}
    </section>,
    document.body,
  );
}
