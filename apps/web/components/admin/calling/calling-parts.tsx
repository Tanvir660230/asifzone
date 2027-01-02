"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, PhoneForwarded } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useSoftphone } from "@/components/admin/softphone/softphone-provider";
import { timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";
import { dialledAt, rememberInRun } from "./calling-run";
import { UiText } from "@/components/ui/ui-text";

/** Small pieces calling mode's two queues share. */

/** What just happened, shown over the card for a moment before the next customer slides in. */
export interface Flash {
  tone: "success" | "neutral" | "danger";
  title: string;
  detail?: string;
}

/** How long the "done" moment stays before the next customer. Long enough to read, short enough not to wait for. */
export const FLASH_MS = 900;
/** For outcomes that need no reading ("No answer", "Busy"): just long enough to see it was saved. */
export const QUICK_FLASH_MS = 450;

export function DoneFlash({ flash }: { flash: Flash }) {
  return (
    <div role="status" aria-live="polite" className="absolute inset-0 z-raised flex items-center justify-center bg-canvas/85 backdrop-blur-sm">
      <div className="flex flex-col items-center gap-3 px-6 text-center animate-pop-in max-sm:px-4">
        <span
          className={cn(
            "flex h-16 w-16 items-center justify-center rounded-full",
            flash.tone === "success" ? "bg-success-100 text-success-fg" : flash.tone === "danger" ? "bg-danger-soft text-danger-fg" : "bg-accent/[0.06] text-fg",
          )}
        >
          <Check size={30} strokeWidth={2.5} aria-hidden="true" />
        </span>
        <p className="text-lg font-semibold tracking-tight text-fg"><UiText>{flash.title}</UiText></p>
        {flash.detail && <p className="text-sm text-fg-muted">{flash.detail}</p>}
      </div>
    </div>
  );
}

const AUTO_DIAL_KEY = "calling.autoDial";

/** The browser line is connected, so calling mode can dial by itself. */
export function useLineReady() {
  const softphone = useSoftphone();
  return Boolean(softphone && softphone.line.state === "ready");
}

/** "Dial by itself" — remembered on this device. Only offered with a ready browser line. */
export function useAutoDial(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(false);
  useEffect(() => setOn(localStorage.getItem(AUTO_DIAL_KEY) === "1"), []);
  return [
    on,
    (next: boolean) => {
      localStorage.setItem(AUTO_DIAL_KEY, next ? "1" : "0");
      setOn(next);
    },
  ];
}

export function AutoDialSwitch({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  const ready = useLineReady();
  if (!ready) return null;
  return (
    <label className="flex min-h-[40px] cursor-pointer items-center gap-2 text-sm text-fg">
      <Switch checked={on} onChange={onChange} aria-label="Dial by itself" />
      <span className="max-sm:sr-only"><UiText>Dial by itself</UiText></span>
    </label>
  );
}

const COUNTDOWN_S = 3;

/**
 * Dial by itself: on a new customer, counts down and calls through the browser line. Cancel stops this one; the switch
 * stops them all. A customer is dialled once — `dialKey` changes per customer — and that holds across leaving calling
 * mode and coming back: someone this device called in the last two hours is shown with "called … ago", never rung again
 * by itself.
 */
export function AutoDialCountdown({ enabled, dialKey, phone, name, orderId }: { enabled: boolean; dialKey: string; phone: string; name: string; orderId?: string }) {
  const softphone = useSoftphone();
  const ready = useLineReady();
  const active = enabled && ready && !softphone?.busy;
  const [left, setLeft] = useState(COUNTDOWN_S);
  const dialled = useRef<string | null>(null);
  const [cancelled, setCancelled] = useState<string | null>(null);
  // Read once per customer (the card is keyed by customer): a call made while they are on screen must not hide the
  // countdown's own "calling" state by turning into "called just now".
  const [calledBefore] = useState(() => dialledAt(dialKey));
  // Any call made while this customer is on screen — by the countdown or the Call button — is remembered.
  const onCall = Boolean(softphone?.busy);
  useEffect(() => {
    if (onCall) rememberInRun("dialled", dialKey);
  }, [onCall, dialKey]);

  useEffect(() => {
    if (!active || calledBefore !== null || dialled.current === dialKey || cancelled === dialKey) return;
    setLeft(COUNTDOWN_S);
    const id = setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(id);
  }, [active, calledBefore, dialKey, cancelled]);

  useEffect(() => {
    if (!active || calledBefore !== null || left > 0 || dialled.current === dialKey || cancelled === dialKey) return;
    dialled.current = dialKey;
    softphone?.call(phone, { name, orderId });
  }, [active, calledBefore, cancelled, dialKey, left, name, orderId, phone, softphone]);

  if (calledBefore !== null && !onCall) {
    return (
      <p role="status" className="flex items-center gap-2.5 rounded-xl bg-warning-100 px-3.5 py-2.5 text-sm text-warning-fg" data-testid="calling-called-before">
        <PhoneForwarded size={16} className="shrink-0" aria-hidden="true" />
        <span>You called {timeAgo(new Date(calledBefore).toISOString())} — write what happened, or call again.</span>
      </p>
    );
  }
  if (!active || dialled.current === dialKey || cancelled === dialKey) return null;
  return (
    <div role="status" className="flex items-center gap-3 rounded-xl bg-accent/10 px-3.5 py-2.5 text-sm text-fg">
      <PhoneForwarded size={16} className="shrink-0 text-accent" aria-hidden="true" />
      <span className="min-w-0 flex-1 tabular-nums">
        Calling in <span className="font-semibold">{left}</span>…
      </span>
      <Button variant="ghost" size="sm" onClick={() => setCancelled(dialKey)}>
        Not now
      </Button>
    </div>
  );
}

/** The bottom bar: thumb-reach actions, above the phone's home indicator. */
export function QueueFooter({ children }: { children: ReactNode }) {
  return (
    <footer className="border-t border-line-subtle bg-canvas/95 px-4 py-3 backdrop-blur pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
      <div className="flex max-w-5xl flex-wrap items-center gap-2">{children}</div>
    </footer>
  );
}
