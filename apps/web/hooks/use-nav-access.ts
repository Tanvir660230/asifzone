"use client";

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { getStoreCapabilities } from "@/lib/api/admin-home";
import type { NavAccess, NavBadgeSource, StoreCapability } from "@/lib/admin/navigation";
import { isFeatureEnabled, type FeatureFlag } from "@/lib/admin/features";
import { useCapabilities } from "@/hooks/use-capability";
import { useAttentionCounts } from "@/hooks/use-attention-counts";
import { FRAME_QUERY } from "@/lib/admin/load-failures";

/** What the navigation manifest needs to know about this admin and installation — capabilities, feature flags and what
 * the store's own data says it does (Q-G). */
export function useNavAccess(): NavAccess & { ready: boolean } {
  const { can, ready } = useCapabilities();
  const store = useQuery({ queryKey: ["admin", "store-capabilities"], queryFn: getStoreCapabilities, enabled: ready, staleTime: 10 * 60_000, meta: FRAME_QUERY });
  const production = store.data?.production;
  const features = store.data?.features;
  return useMemo(
    () => ({
      can,
      // The store's answer (the owner's switches included) once it arrives; the installation default until then.
      flagEnabled: (flag: FeatureFlag) => (features ? features.includes(flag) : isFeatureEnabled(flag)),
      storeHas: (c: StoreCapability) => (c === "production" ? production === true : false),
      ready,
    }),
    [can, ready, production, features],
  );
}

/** Work-queue counts for nodes that declare a `badge` — the same numbers as the dashboard's Action Center. */
export function useNavBadges(): Record<NavBadgeSource, number> {
  const attention = useAttentionCounts();
  return {
    orders: (attention.orderStats?.pending ?? 0) + (attention.orderStats?.returnRequestsPending ?? 0),
    messages: (attention.pendingReviews ?? 0) + (attention.unreadFeedback ?? 0),
    // The module adds both up; its pages show their own share, so a count on Messages points at the page it belongs to.
    inbox: attention.unreadFeedback ?? 0,
    reviews: attention.pendingReviews ?? 0,
    finance: attention.financeAlerts ?? 0,
    calls: attention.callbacksOpen ?? 0,
    tasks: attention.tasksDue ?? 0,
  };
}
