"use client";

import { useEffect, useSyncExternalStore } from "react";

/**
 * Whether a full-screen work surface (calling mode) covers the admin shell. On a laptop the call in progress normally
 * sits in the shell's own column beside the page — under a full-screen surface that column is hidden, so the call has
 * to float above it instead (owner 2026-12-17: "the call doesn't show when calling mode dials").
 */
let open = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Call from a full-screen surface while it is on screen. */
export function useCoversShell(active = true) {
  useEffect(() => {
    if (!active) return;
    open += 1;
    emit();
    return () => {
      open -= 1;
      emit();
    };
  }, [active]);
}

/** True while something covers the shell — the call must float rather than sit in the shell's column. */
export function useShellCovered(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => open > 0,
    () => false,
  );
}

/**
 * Orders on screen right now (an order page, the list's drawer, calling mode's card). On a phone the call shrinks to a
 * slim bar once the customer picks up — only worth it when the order being talked about is already in front of the
 * person; otherwise the read-back (items, amount, address) has to stay in the call panel.
 */
const onScreen = new Map<string, number>();
const orderListeners = new Set<() => void>();
let onScreenVersion = 0;

function subscribeOrders(listener: () => void) {
  orderListeners.add(listener);
  return () => orderListeners.delete(listener);
}

/** Call from a view that shows `orderId` in full while it is mounted. */
export function useShowsOrder(orderId: string | null | undefined) {
  useEffect(() => {
    if (!orderId) return;
    onScreen.set(orderId, (onScreen.get(orderId) ?? 0) + 1);
    onScreenVersion += 1;
    orderListeners.forEach((l) => l());
    return () => {
      const n = (onScreen.get(orderId) ?? 1) - 1;
      if (n <= 0) onScreen.delete(orderId);
      else onScreen.set(orderId, n);
      onScreenVersion += 1;
      orderListeners.forEach((l) => l());
    };
  }, [orderId]);
}

/** Whether `orderId` is on screen in full (see useShowsOrder). */
export function useOrderOnScreen(orderId: string | null | undefined): boolean {
  useSyncExternalStore(
    subscribeOrders,
    () => onScreenVersion,
    () => 0,
  );
  return Boolean(orderId && onScreen.has(orderId));
}
