"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { PhoneForwarded, SkipForward, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSoftphone } from "./softphone-provider";

const COUNTDOWN_S = 3;

/**
 * Back-to-back calling (the Call now queue): on an order opened by the dialer (`?dial=1`), counts down and calls in the
 * browser. Skip moves on without calling; Stop ends the run. The confirmation panel moves on after an outcome is saved.
 */
export function DialerBar({ phone, name, orderId, enabled }: { phone: string; name: string; orderId: string; enabled: boolean }) {
  const softphone = useSoftphone();
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const fromDialer = params.get("dial") === "1";
  const active = Boolean(softphone?.dialer.active && fromDialer && enabled);
  const [left, setLeft] = useState(COUNTDOWN_S);
  const started = useRef<string | null>(null);

  useEffect(() => {
    if (!active || started.current === orderId) return;
    setLeft(COUNTDOWN_S);
    const id = setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(id);
  }, [active, orderId]);

  useEffect(() => {
    if (!active || left > 0 || started.current === orderId) return;
    started.current = orderId;
    softphone?.call(phone, { name, orderId });
    // Drop ?dial=1 so a reload doesn't call again.
    router.replace(pathname);
  }, [active, left, name, orderId, pathname, phone, router, softphone]);

  if (!softphone || !active || started.current === orderId || typeof document === "undefined") return null;
  // Floats where the call card will appear, so it is seen wherever the confirmation panel sits on the page.
  return createPortal(
    <div
      role="status"
      className="ui-floating fixed bottom-[calc(49px+env(safe-area-inset-bottom,0px)+0.75rem)] right-4 lg:bottom-4 z-overlay flex w-[min(20rem,calc(100vw-2rem))] flex-wrap items-center gap-2 p-3 text-sm text-fg animate-pop-in"
    >
      <PhoneForwarded size={15} className="shrink-0 text-accent" aria-label="Calling next" />
      <span className="min-w-0 flex-1 truncate tabular-nums" title={name}>
        {name} · {left}s
      </span>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => {
          started.current = orderId;
          softphone.dialer.next();
        }}
      >
        <SkipForward size={14} aria-hidden="true" /> Skip
      </Button>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => {
          started.current = orderId;
          softphone.dialer.stop();
          router.replace(pathname);
        }}
      >
        <Square size={13} aria-hidden="true" /> Stop
      </Button>
    </div>,
    document.body,
  );
}
