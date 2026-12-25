"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { NO_SIZE_VALUE } from "@clothing-brand/shared";
import { formatPrice } from "@/lib/format";
import { resolveImageUrl } from "@/lib/image-url";
import { variantDisplayPrice } from "@/lib/pricing-display";
import { cn } from "@/lib/utils";
import { colorImage, useLandingSelection } from "./landing-selection";

/**
 * The landing page's phone-width order bar: the product, its price and one button that takes the shopper to the form.
 * It is there from the first screen — on a short phone the photo fills the view and the price and the form are a scroll
 * away, and most ad visitors never scroll that far — hides while the form itself is on screen (it would only cover it),
 * and is not shown from 1024px, where the form sits beside the photos. It follows the shopper's choice: the chosen
 * colour's photo, the chosen variant's price, and what is chosen so far. While it shows, <html data-landing-bar> lifts
 * whatever else docks at the bottom (the cookie notice) above it (globals.css, `--bottom-bar`).
 */
export function LandingStickyCta({ price: pagePrice, was: pageWas, imageUrl: pageImage }: { price: string; was: string | null; imageUrl: string | null }) {
  const { product, options, size, color, quantity, quotedTotal } = useLandingSelection();
  const variant = options.resolve(size, color);
  const chosen = variant ? variantDisplayPrice(product, variant.id) : null;
  // With a quantity or a delivery-inclusive quote, the bar shows the total the form shows; otherwise the unit price.
  const qty = Math.max(1, quantity);
  const price = quotedTotal !== null ? formatPrice(quotedTotal) : chosen ? formatPrice(Number(chosen.price) * qty) : pagePrice;
  const was = quotedTotal !== null || qty > 1 ? null : chosen ? (chosen.was !== null && Number(chosen.was) > Number(chosen.price) ? formatPrice(chosen.was) : null) : pageWas;
  const photo = color ? colorImage(product, color) : null;
  const imageUrl = photo ? resolveImageUrl(photo.url) : pageImage;
  const picked = [color, size && size !== NO_SIZE_VALUE ? size : null, qty > 1 ? `× ${qty}` : null].filter(Boolean).join(" · ");
  const [formVisible, setFormVisible] = useState(false);

  useEffect(() => {
    const form = document.getElementById("order");
    if (!form) return;
    const o = new IntersectionObserver(([entry]) => setFormVisible(Boolean(entry?.isIntersecting)), { threshold: 0.05 });
    o.observe(form);
    return () => o.disconnect();
  }, []);

  const shown = !formVisible;

  useEffect(() => {
    const root = document.documentElement;
    if (shown) root.dataset.landingBar = "";
    else delete root.dataset.landingBar;
    return () => {
      delete root.dataset.landingBar;
    };
  }, [shown]);

  return (
    <div
      aria-hidden={!shown}
      className={cn(
        "fixed inset-x-0 bottom-0 z-dock border-t border-line bg-surface/95 px-4 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] pt-3 shadow-floatLg backdrop-blur transition-transform duration-slow ease-smooth lg:hidden",
        shown ? "translate-y-0" : "translate-y-full",
      )}
      lang="bn"
      data-testid="landing-sticky-cta"
    >
      <div className="mx-auto flex max-w-xl items-center gap-3">
        {imageUrl && (
          <span className="relative h-12 w-10 shrink-0 overflow-hidden rounded-md bg-surface-muted">
            <Image src={imageUrl} alt="" fill sizes="40px" className="object-cover" />
          </span>
        )}
        <div className="min-w-0 leading-tight">
          {quotedTotal !== null && <p className="text-xs text-fg-muted">ডেলিভারিসহ মোট</p>}
          <p className="text-lg font-bold tabular-nums text-fg">
            {price}
            {was && <span className="ml-1.5 text-xs font-normal text-fg-muted line-through">{was}</span>}
          </p>
          {/* Until a size is chosen the photo already says the colour; what an ad visitor needs to know is that they pay at
              the door. After that, what they chose. */}
          {size && picked ? (
            <p className="truncate text-xs text-fg-muted" lang="en">
              {picked}
            </p>
          ) : (
            <p className="truncate text-xs text-fg-muted">ক্যাশ অন ডেলিভারি</p>
          )}
        </div>
        <a
          href="#order"
          tabIndex={shown ? 0 : -1}
          className="glossy ml-auto inline-flex h-12 flex-1 items-center justify-center rounded-[var(--control-radius)] bg-accent px-5 text-base font-bold text-accent-fg active:scale-[0.98]"
        >
          অর্ডার করুন
        </a>
      </div>
    </div>
  );
}
