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
