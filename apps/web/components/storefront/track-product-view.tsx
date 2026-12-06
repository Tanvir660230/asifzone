"use client";

import { useEffect } from "react";
import { addRecentlyViewed } from "@/lib/recently-viewed";
import { logProductView } from "@/lib/api/storefront";
import { pixelViewContent } from "@/lib/pixels";

interface TrackProductViewProps {
  productId: string;
  productName: string;
  categoryId: string;
  price: number;
  /** The product's active variant ids: Google Ads remarketing matches them against the Merchant feed's rows. */
  variantIds?: string[];
}

/** Renders nothing — on mount, records this view to the visitor's local "recently viewed" list,
 * beacons a real, anonymous view-count log to the server (powers "N people viewed today"), and
 * fires the ad-pixel ViewContent event (Meta, TikTok, Google Ads). */
export function TrackProductView({ productId, productName, categoryId, price, variantIds }: TrackProductViewProps) {
  // A string, so a new array with the same ids (a parent re-render) isn't a new view.
  const variantKey = variantIds?.join(",") ?? "";

  useEffect(() => {
    addRecentlyViewed({ productId, categoryId, price });
    logProductView(productId);
    pixelViewContent({ productId, productName, price, variantIds: variantKey ? variantKey.split(",") : undefined });
  }, [productId, productName, categoryId, price, variantKey]);

  return null;
}
