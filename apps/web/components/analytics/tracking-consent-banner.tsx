"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { storeLayout } from "@/lib/theme-layout";
import { configuredTrackerNames, isPixelExcludedPath, trackingConfigured } from "@/lib/pixels";
import {
  getAdTrackingConsent,
  OPEN_CONSENT_PREFERENCES_EVENT,
  setAdTrackingConsent,
  trackingConsentMode,
  type AdTrackingConsent,
} from "@/lib/pixels/consent";

/** Asks the shopper once whether advertising and analytics trackers (Meta / TikTok pixels, Clarity) may run. The answer is
 * the one consent decision `hasAdTrackingConsent()` reads (lib/pixels/consent.ts); until it is given nothing is tracked.
 * Shown only when this build has a tracker configured, never on admin or preview screens. The footer's "Tracking
 * preferences" link reopens it. */
export function TrackingConsentBanner() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!trackingConfigured()) return;
    if (getAdTrackingConsent() === null) setOpen(true);
    const reopen = () => setOpen(true);
    window.addEventListener(OPEN_CONSENT_PREFERENCES_EVENT, reopen);
    return () => window.removeEventListener(OPEN_CONSENT_PREFERENCES_EVENT, reopen);
  }, []);

  if (!open || !trackingConfigured() || isPixelExcludedPath(pathname)) return null;

  const notice = trackingConsentMode() === "notice";
  // Only the trackers this store actually runs — naming one that isn't set up would be untrue.
  const trackers = configuredTrackerNames().join(", ");

  const choose = (decision: AdTrackingConsent) => {
    setOpen(false);
    setAdTrackingConsent(decision);
  };

  // Where it sits. Everywhere but the product page: above whatever is docked at the bottom. On a phone's product page
  // the bottom is the buying bar (price, Add to Cart, Buy Now) with the product's name just above it — the notice used
  // to cover all of it, so a visitor from an ad saw a photo and a cookie question and nothing to buy with (360×640,
  // 2026-12-20; 68% of visits start on a product page). There it sits under the header instead, over the top edge of
  // the photo. From 1024px there is no buying bar and it goes back to the bottom.
  const onProductPage = pathname?.startsWith("/product/") ?? false;
  const position = onProductPage
    ? "top-[calc(var(--sticky-top)+0.5rem)] lg:top-auto lg:bottom-6"
    : "bottom-[calc(var(--dock-offset)+0.75rem)] sm:bottom-[calc(var(--dock-offset)+1.5rem)]";

  if (storeLayout() === "tahafi") {
    // The tahafi preset: one calm row above the dock — two short lines and two buttons, a fixed height so a font swap
    // can't reshape it (the old card grew and shrank as it loaded, moving the page), and solid rather than blurred.
    return (
      <div
        role="dialog"
        aria-live="polite"
        aria-label="Tracking preferences"
        data-consent-banner
        className={cn("solid-panel fixed inset-x-3 z-50 mx-auto flex h-[3.75rem] max-w-xl items-center gap-2 rounded-full py-2 pl-4 pr-2 shadow-floatLg", position)}
      >
        <p className="line-clamp-2 min-w-0 flex-1 text-[0.8125rem] leading-snug text-fg-muted">
          {notice ? "We use cookies to measure our ads." : "May we use cookies to measure our ads?"}{" "}
          <Link href="/privacy-policy" className="text-fg underline underline-offset-2">
            Privacy
          </Link>
        </p>
        <Button variant="ghost" size="sm" className="shrink-0 whitespace-nowrap px-3" onClick={() => choose("denied")}>
          Decline
        </Button>
        <Button size="sm" className="shrink-0 whitespace-nowrap px-4" onClick={() => choose("granted")}>
          {notice ? "OK" : "Allow"}
        </Button>
      </div>
    );
  }

  // The other presets: on a phone one row — a short line and the two buttons side by side, about 3.5rem tall — where
  // there used to be a card of three text lines over a row of buttons (a fifth of a small screen). From 640px the full
  // sentence, naming the trackers, as before.
  return (
    <div
      role="dialog"
      aria-live="polite"
      aria-label="Tracking preferences"
      data-consent-banner
      className={cn(
        "glass fixed inset-x-3 z-50 mx-auto flex max-w-2xl items-center gap-2 rounded-2xl border border-ink-200 py-2 pl-3.5 pr-2 shadow-floatLg sm:inset-x-6 sm:gap-4 sm:p-4",
        position,
      )}
    >
      <p className="min-w-0 flex-1 text-[0.8125rem] leading-snug text-ink-700 sm:text-sm">
        <span className="sm:hidden">{notice ? "We use cookies to measure our ads." : "May we use cookies to measure our ads?"}</span>
        <span className="hidden sm:inline">
          {notice
            ? `We use cookies (${trackers}) to measure our ads and improve the shop. You can decline.`
            : `May we use cookies (${trackers}) to measure our ads and improve the shop?`}
        </span>{" "}
        <Link href="/privacy-policy" className="underline underline-offset-2 hover:text-ink-900">
          Privacy<span className="hidden sm:inline"> policy</span>
        </Link>
      </p>
      <div className="flex shrink-0 gap-1.5 sm:gap-2">
        <Button variant="outline" size="sm" className="whitespace-nowrap max-sm:px-3" onClick={() => choose("denied")}>
          Decline
        </Button>
        <Button size="sm" className="whitespace-nowrap max-sm:px-3.5" onClick={() => choose("granted")}>
          {notice ? "OK" : "Allow"}
        </Button>
      </div>
    </div>
  );
}
