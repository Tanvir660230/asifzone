"use client";

import { useEffect, useRef } from "react";
import { trackFunnelEvent } from "@/lib/analytics";

/** The shortest text that counts as "an address was written" — the landing order form's own rule. */
export const ADDRESS_WRITTEN_MIN = 8;

/** Records the order form's middle step once per form: the shopper has written an address (SHIPPING_INFO_ADDED).
 *
 * Between "form opened" (CHECKOUT_STARTED) and "order placed" there was nothing on the product page's order sheet or
 * the checkout page, so the 45% who start and don't finish (30 days to 2026-12-20) could not be split into "never
 * typed" and "typed, then left". Only the landing page form recorded it. The address text itself is never sent. */
export function useShippingInfoStep(addressLine: string | undefined, ids: { productId?: string; variantId?: string }, enabled = true): void {
  const sent = useRef(false);
  const written = (addressLine ?? "").trim().length >= ADDRESS_WRITTEN_MIN;
  const { productId, variantId } = ids;
  useEffect(() => {
    if (!enabled || !written || sent.current) return;
    sent.current = true;
    trackFunnelEvent("SHIPPING_INFO_ADDED", { productId, variantId });
  }, [enabled, written, productId, variantId]);
}
