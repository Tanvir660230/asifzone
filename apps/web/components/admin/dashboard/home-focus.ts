"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { OperationsStageId } from "@clothing-brand/shared";
import type { SegmentedOption } from "@/components/ui/tabs";
import { useCapabilities } from "@/hooks/use-capability";

/**
 * What Home is for, for the person holding the phone (ERP v2 wave 3). The shop has callers, packers and someone on the
 * money, and the owner who sees it all — one Home that answers "what's my work now?" for each, instead of four pages.
 * It is a view, not a permission: every section still asks its own capability, and the API enforces every call.
 */
export type HomeFocus = "all" | "calls" | "packing" | "money";

/** Which steps of the day's work line each focus shows (empty: no work line). */
export const HOME_FOCUS_STAGES: Record<HomeFocus, readonly OperationsStageId[]> = {
  all: ["confirm", "prepare", "pack", "dispatch", "delivery", "returns"],
  calls: ["confirm"],
  packing: ["prepare", "pack", "dispatch", "returns"],
  money: [],
};

const LABELS: Record<HomeFocus, string> = {
  all: "Everything",
  calls: "Calls",
  packing: "Packing",
  money: "Money",
};

/** Kept per device: a shop phone is usually one person's, and the choice must not need a server round trip. */
export const HOME_FOCUS_STORAGE_KEY = "az-admin-home-focus";

export function useHomeFocus() {
  const { can } = useCapabilities();
  const canOrders = can("orders.view");
  const canMoney = can("finance.view") || can("payments.view");

  const available = useMemo<HomeFocus[]>(() => {
    const list: HomeFocus[] = ["all"];
    if (canOrders) list.push("calls", "packing");
    if (canMoney) list.push("money");
    return list;
  }, [canOrders, canMoney]);

  // Someone who works only in the books (an accountant role) has no order work: their Home opens on the money.
  const fallback: HomeFocus = !canOrders && canMoney ? "money" : "all";

  // Read after mount so the server's markup and the first client paint agree.
  const [stored, setStored] = useState<HomeFocus | null>(null);
  useEffect(() => {
    try {
      const v = window.localStorage.getItem(HOME_FOCUS_STORAGE_KEY);
      if (v === "all" || v === "calls" || v === "packing" || v === "money") setStored(v);
    } catch {
      // Storage blocked (private mode): the choice simply isn't remembered.
    }
  }, []);

  const focus: HomeFocus = stored && available.includes(stored) ? stored : fallback;

  const setFocus = useCallback((next: HomeFocus) => {
    setStored(next);
    try {
      window.localStorage.setItem(HOME_FOCUS_STORAGE_KEY, next);
    } catch {
      // ignore — see above
    }
  }, []);

  const options = useMemo<SegmentedOption<HomeFocus>[]>(
    () =>
      available.map((value) => ({
        value,
        label: LABELS[value],
        testId: `home-focus-${value}`,
      })),
    [available],
  );

  return { focus, setFocus, options };
}
