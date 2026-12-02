"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { AlertTriangle, Grid3x3, MessageCircle, Mic, MicOff, Moon, Phone, PhoneIncoming, PhoneOff, Plus, WifiOff, X } from "lucide-react";
import { PHONE_CALL_RESULT_LABELS, toBdInternationalDigits } from "@clothing-brand/shared";
import { Button, buttonVariants } from "@/components/ui/button";
import { formatPriceWhole } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { CallState } from "./softphone-provider";
import { CallScript } from "./call-script";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"];

/** Sent after an unanswered call (ad landing pages and customer messages are Bangla; owner 2026-11-04). */
const MISSED_CALL_TEXT = "আসসালামু আলাইকুম, আপনার অর্ডারটি কনফার্ম করতে আমরা কল করেছিলাম। সুবিধামতো সময়ে কল ব্যাক করবেন বা এখানে রিপ্লাই দিবেন। ধন্যবাদ।";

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
    case "late":
      return "Outside calling hours";
    case "connecting":
      return "Connecting…";
    case "ringing":
      return "Ringing…";
    case "incoming":
      return "Incoming call";
    case "active":
      return elapsed;
    case "ended":
      if (call.error && call.result !== "NO_ANSWER" && call.result !== "BUSY") return "Call failed";
      if (call.result && call.result !== "ANSWERED" && call.result !== "CANCELLED") return PHONE_CALL_RESULT_LABELS[call.result];
      return elapsed ? `Call ended · ${elapsed}` : "Call ended";
  }
}

/** "Rafi Ahmed" → "RA", "Test call" → "TC"; null for no name (the phone icon stands in). */
function initials(name?: string): string | null {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return null;
  return (parts[0]![0]! + (parts[1]?.[0] ?? "")).toUpperCase();
}

const titleCase = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();

interface SoftphoneDockProps {
  call: CallState;
  onHangUp: () => void;
  onAnswer: () => void;
  onToggleMute: () => void;
  onTone: (tone: string) => void;
  onCallAnyway: () => void;
  onClose: () => void;
}

/** The call in progress, pinned in the bottom corner (above the phone tab bar), so staff keep working the order while
 * they talk. */
export function SoftphoneDock({ call, onHangUp, onAnswer, onToggleMute, onTone, onCallAnyway, onClose }: SoftphoneDockProps) {
  const [keypad, setKeypad] = useState(false);
  const [frozen, setFrozen] = useState("");
  const elapsed = useElapsed(call.phase === "active" ? call.answeredAt : undefined);
  useEffect(() => {
    if (elapsed) setFrozen(elapsed);
  }, [elapsed]);
  useEffect(() => {
    if (call.phase === "connecting") setFrozen("");
  }, [call.phase]);

  if (typeof document === "undefined") return null;
  const live = call.phase !== "ended" && call.phase !== "late";
  const unreached = call.phase === "ended" && (call.result === "NO_ANSWER" || call.result === "BUSY");
  const failed = call.phase === "ended" && Boolean(call.error) && !unreached;
  const title = call.name ?? call.number;

  return createPortal(
    <section
      role="region"
      aria-label="Phone call"
      className="ui-floating fixed bottom-[calc(49px+env(safe-area-inset-bottom,0px)+0.75rem)] right-4 lg:bottom-4 z-overlay w-[min(20rem,calc(100vw-2rem))] p-4 animate-pop-in"
    >
      <div className="flex items-center gap-3">
        {/* The person, as the order page shows them (initials), with the call's state as a small badge. While it rings,
            one soft ring breathes out from the avatar — the card's only motion. */}
        <span aria-hidden="true" className="relative shrink-0">
          {(call.phase === "ringing" || call.phase === "incoming") && (
            <span className="absolute inset-0 rounded-full bg-accent/20 motion-safe:animate-ping" />
          )}
          <span className="relative flex h-11 w-11 items-center justify-center rounded-full bg-ink-900/[0.06] text-sm font-semibold text-fg">
            {initials(call.name) ?? <Phone size={18} className="text-fg-muted" />}
          </span>
          <span
            className={cn(
              "absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full ring-2 ring-surface",
              failed ? "bg-danger-600 text-white" : unreached || call.phase === "late" ? "bg-warning-500 text-white" : live ? "bg-success-600 text-white" : "bg-ink-400 text-white",
            )}
          >
            {call.phase === "late" ? <Moon size={11} /> : call.phase === "incoming" ? <PhoneIncoming size={11} /> : failed || (!live && unreached) ? <PhoneOff size={11} /> : <Phone size={11} />}
          </span>
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-base font-semibold leading-tight text-fg">{title}</p>
          <p aria-live="polite" className={cn("mt-0.5 truncate text-xs tabular-nums", failed ? "text-danger-600" : unreached ? "text-warning-700" : "text-fg-muted")}>
            {call.name && call.phase !== "active" ? `${call.number} · ` : ""}
            {call.phase === "active" ? (call.name ? call.number : "On call") : statusText(call, call.phase === "ended" ? frozen : elapsed)}
          </p>
        </div>
        {call.phase === "active" && <span className="shrink-0 text-lg font-semibold tabular-nums tracking-tight text-fg">{elapsed}</span>}
        {!live && (
          <button type="button" onClick={onClose} aria-label="Close" className="-mr-1 -mt-1 rounded-full p-1.5 text-fg-subtle transition-colors hover:bg-ink-900/[0.05] hover:text-fg">
            <X size={16} />
          </button>
        )}
      </div>

      {/* Caller ID for incoming calls: who this is and their latest order. */}
      {call.direction === "in" && call.caller !== undefined && (call.phase === "incoming" || call.phase === "active") && (
        <div className="mt-3 rounded-lg bg-ink-900/[0.04] px-3 py-2 text-sm">
          {call.caller?.lastOrder ? (
            <>
              <p className="text-fg-muted">
                {call.caller.orderCount} {call.caller.orderCount === 1 ? "order" : "orders"} · last{" "}
                <span className="whitespace-nowrap font-medium text-fg">{call.caller.lastOrder.orderNumber}</span>
              </p>
              <p className="text-fg-muted">
                {titleCase(call.caller.lastOrder.status)} · {formatPriceWhole(call.caller.lastOrder.total)}
              </p>
              <Link href={`/admin/orders/${call.caller.lastOrder.id}`} className="mt-1 inline-block font-medium text-accent underline-offset-2 hover:underline">
                Open order
              </Link>
            </>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <span className="text-fg-muted">New number, no orders yet</span>
              <Link href={`/admin/orders/new?phone=${encodeURIComponent(call.number)}`} className="inline-flex items-center gap-1 font-medium text-accent underline-offset-2 hover:underline">
                <Plus size={14} aria-hidden="true" /> New order
              </Link>
            </div>
          )}
        </div>
      )}

      {call.direction === "out" && call.orderId && (call.phase === "ringing" || call.phase === "active") && <CallScript orderId={call.orderId} />}

      {call.phase === "active" && (call.quality?.weakNetwork || call.quality?.micSilent) && (
        <ul className="mt-3 space-y-1 text-xs text-warning-700" role="status">
          {call.quality.weakNetwork && (
            <li className="flex items-center gap-1.5">
              <WifiOff size={13} aria-hidden="true" /> Weak internet — the customer may not hear you clearly.
            </li>
          )}
          {call.quality.micSilent && (
            <li className="flex items-center gap-1.5">
              <AlertTriangle size={13} aria-hidden="true" /> Your microphone is silent. Check it isn&apos;t muted on the headset.
            </li>
          )}
        </ul>
      )}

      {call.phase === "late" && (
        <div className="mt-3 space-y-3">
          <p className="text-sm text-fg-muted">It&apos;s late or early for the customer. Calls between 9 am and 9 pm get answered more often.</p>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" onClick={onClose}>
              Not now
            </Button>
            <Button onClick={onCallAnyway}>
              <Phone size={16} aria-hidden="true" /> Call anyway
            </Button>
          </div>
        </div>
      )}

      {failed && (
        <div className="mt-3 space-y-2">
          <p className="text-sm text-fg-muted">{call.error}</p>
          <a href={`tel:${call.number}`} className="inline-flex items-center gap-1.5 text-sm font-medium text-accent underline-offset-2 hover:underline">
            <Phone size={14} aria-hidden="true" /> Call from phone instead
          </a>
        </div>
      )}

      {/* Didn't get through: leave a message they can answer. */}
      {unreached && (
        <div className="mt-3 flex flex-wrap gap-2">
          <a
            href={`https://wa.me/${toBdInternationalDigits(call.number)}?text=${encodeURIComponent(MISSED_CALL_TEXT)}`}
            target="_blank"
            rel="noreferrer"
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            <MessageCircle size={14} aria-hidden="true" /> WhatsApp
          </a>
          <a href={`sms:${call.number}?body=${encodeURIComponent(MISSED_CALL_TEXT)}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
            SMS
          </a>
        </div>
      )}

      {call.phase === "incoming" && (
        <div className="mt-4 grid grid-cols-2 gap-2">
          <Button variant="destructive" className="h-11 rounded-full" onClick={onHangUp}>
            <PhoneOff size={16} aria-hidden="true" /> Decline
          </Button>
          <Button className="h-11 rounded-full bg-success-600 hover:bg-success-700" onClick={onAnswer}>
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
              className="h-11 w-11 rounded-full aria-pressed:border-ink-900 aria-pressed:bg-ink-900 aria-pressed:text-surface"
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
              className="h-11 w-11 rounded-full aria-pressed:border-ink-900 aria-pressed:bg-ink-900 aria-pressed:text-surface"
              onClick={() => setKeypad((k) => !k)}
              disabled={call.phase !== "active"}
              aria-pressed={keypad}
              aria-label="Keypad"
              title="Keypad"
            >
              <Grid3x3 size={17} />
            </Button>
            <Button variant="destructive" className="ml-auto h-11 flex-1 rounded-full" onClick={onHangUp}>
              <PhoneOff size={16} aria-hidden="true" /> {call.phase === "active" ? "Hang up" : "Cancel"}
            </Button>
          </div>
        </>
      )}
    </section>,
    document.body,
  );
}
