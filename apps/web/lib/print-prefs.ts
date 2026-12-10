import type { PrintPrefs, PrintPrefsSource, PrintPrefsView, PrintSurface } from "@clothing-brand/shared";

/**
 * Print settings that follow the person who prints (docs/superpowers/plans/2026-12-11-print-settings-sync.md): the
 * pure parts — this browser's device key, which settings a page opens with, and a save that waits for the clicking
 * to stop. The hook in hooks/use-print-preferences.ts wires them to the API.
 */

const DEVICE_KEY = "admin:print-device";

function newKey(): string {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID().toLowerCase();
  return `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** A random id this browser keeps for itself, so a phone and the shop PC can hold different print settings. */
export function getPrintDeviceKey(): string {
  if (typeof window === "undefined") return "";
  try {
    const saved = window.localStorage.getItem(DEVICE_KEY);
    if (saved && /^[a-z0-9-]{8,40}$/.test(saved)) return saved;
    const key = newKey();
    window.localStorage.setItem(DEVICE_KEY, key);
    return key;
  } catch {
    // Private mode / storage off: one key for this visit; settings then follow the account only.
    return "";
  }
}

const hasFields = (o: object | undefined) => Boolean(o && Object.keys(o).length > 0);

/**
 * What a page opens with. This device's saved settings win. Settings this browser kept before they moved to the
 * account count as this device's and are adopted (saved to the server once) — unless the server already holds this
 * device's own. Otherwise the server's answer: this admin's last anywhere, the shop default, or nothing.
 */
export function resolveInitialPrefs<S extends PrintSurface>(
  view: PrintPrefsView<S> | undefined,
  legacy: Partial<PrintPrefs<S>>,
): { prefs: PrintPrefs<S>; source: PrintPrefsSource; adoptLegacy: boolean } {
  if (view?.source === "device") return { prefs: view.prefs, source: "device", adoptLegacy: false };
  if (hasFields(legacy)) return { prefs: legacy as PrintPrefs<S>, source: "device", adoptLegacy: Boolean(view) };
  if (view) return { prefs: view.prefs, source: view.source, adoptLegacy: false };
  return { prefs: {} as PrintPrefs<S>, source: "none", adoptLegacy: false };
}

/** Saves once the changes stop for `ms` (an offset stepper clicked five times is one save, with the last value). */
export function createDebouncedSaver<T>(fn: (value: T) => void, ms = 600) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: { value: T } | null = null;
  const run = () => {
    timer = null;
    if (!pending) return;
    const { value } = pending;
    pending = null;
    fn(value);
  };
  return {
    push(value: T) {
      pending = { value };
      if (timer) clearTimeout(timer);
      timer = setTimeout(run, ms);
    },
    flush() {
      if (timer) clearTimeout(timer);
      run();
    },
  };
}
