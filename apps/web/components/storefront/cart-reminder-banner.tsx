"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { X, ShoppingBag } from "lucide-react";
import { useCartStore } from "@/store/cart";
import { useCartDrawerStore } from "@/store/cart-drawer";
import { sessionGet, sessionSet } from "@/lib/safe-storage";

const REMINDER_THRESHOLD_MS = 30 * 60 * 1000; // 30 minutes of inactivity
const DISMISSED_KEY = "cart-reminder-dismissed";
/** Where the shopper is already with their bag or paying for it — a reminder of the bag there is noise over the form. */
const QUIET_PATHS = ["/cart", "/checkout", "/order-confirmation", "/pay"];

/** A passive, honest nudge — no server round-trip, just the shopper's own real cart state and
 * their own real inactivity. Never shown twice in the same browser session once dismissed. */
export function CartReminderBanner() {
  const items = useCartStore((s) => s.items);
  const lastActivityAt = useCartStore((s) => s.lastActivityAt);
  const openCartDrawer = useCartDrawerStore((s) => s.open);
  const [visible, setVisible] = useState(false);
  const pathname = usePathname() ?? "";
  const quiet = QUIET_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));

  useEffect(() => {
    // Zustand's persist middleware hydrates from localStorage asynchronously, so `items`/
    // `lastActivityAt` start out as the default empty state and update once real data loads —
    // this effect must re-run on that update, not just once at mount.
    if (items.length === 0) return;
    if (sessionGet(DISMISSED_KEY)) return;
    if (Date.now() - lastActivityAt < REMINDER_THRESHOLD_MS) return;
    setVisible(true);
  }, [items.length, lastActivityAt]);

  function dismiss() {
    setVisible(false);
    sessionSet(DISMISSED_KEY, "1");
  }

  function viewCart() {
    dismiss();
    openCartDrawer();
  }

  if (!visible || quiet) return null;

  return (
    <div
      // Above the phone's tab bar, and stopping short of the right edge: the contact bubble floats there at the same
      // height and used to sit on top of the Dismiss button (seen live on Tahafi, 2026-12-20).
      className="fixed bottom-[calc(var(--dock-offset)+1rem)] left-4 right-20 z-40 flex items-center gap-3 rounded-[var(--chip-radius)] border border-ink-200 bg-cream-50 py-1 pl-4 pr-1 shadow-floatLg animate-fade-in sm:left-auto sm:right-24 sm:w-full sm:max-w-sm"
    >
      <ShoppingBag size={18} className="shrink-0 text-brass-500" />
      <p className="flex-1 text-sm text-ink-700">
        Still interested?{" "}
        <button type="button" onClick={viewCart} className="font-medium underline hover:text-brass-600">
          Your cart is waiting
        </button>
      </p>
      <button type="button" onClick={dismiss} aria-label="Dismiss" className="grid h-11 w-11 shrink-0 place-items-center text-ink-400 hover:text-ink-700">
        <X size={16} />
      </button>
    </div>
  );
}
