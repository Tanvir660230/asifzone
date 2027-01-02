"use client";

import { useSyncExternalStore } from "react";

const noSubscribe = () => () => {};

/**
 * False while the page is server-rendered and hydrating, true after. Use it for anything that must not happen before the
 * page's own code runs: a date built from this device's clock, or a form's submit button (pressed too early, the browser
 * sends the form itself, which reloads the page and empties what was typed).
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(noSubscribe, () => true, () => false);
}
