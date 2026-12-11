import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrintPrefsView } from "@clothing-brand/shared";
import { createDebouncedSaver, getPrintDeviceKey, resolveInitialPrefs } from "./print-prefs";

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

describe("getPrintDeviceKey", () => {
  beforeEach(() => {
    vi.stubGlobal("window", { localStorage: memoryStorage() });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("makes one key per browser and keeps it", () => {
    const first = getPrintDeviceKey();
    expect(first).toMatch(/^[a-z0-9-]{8,40}$/);
    expect(getPrintDeviceKey()).toBe(first);
  });
});

const view = (source: PrintPrefsView["source"], prefs: object): PrintPrefsView<"shipping-labels"> => ({ source, prefs, recent: [], storeDefault: null });

describe("resolveInitialPrefs", () => {
  const legacy = { templateId: "sticker-3x3", copies: 2 };

  it("this device's saved settings beat what the browser kept before", () => {
    expect(resolveInitialPrefs(view("device", { copies: 1 }), legacy)).toEqual({ prefs: { copies: 1 }, source: "device", adoptLegacy: false });
  });

  it("the browser's old settings beat another device's, the shop's or nothing — and get adopted", () => {
    for (const source of ["account", "store", "none"] as const) {
      expect(resolveInitialPrefs(view(source, { copies: 5 }), legacy)).toEqual({ prefs: legacy, source: "device", adoptLegacy: true });
    }
  });

  it("without old settings it uses what the server resolved", () => {
    expect(resolveInitialPrefs(view("store", { copies: 5 }), {})).toEqual({ prefs: { copies: 5 }, source: "store", adoptLegacy: false });
    expect(resolveInitialPrefs(undefined, {})).toEqual({ prefs: {}, source: "none", adoptLegacy: false });
    expect(resolveInitialPrefs(undefined, legacy)).toEqual({ prefs: legacy, source: "device", adoptLegacy: false });
  });
});

describe("createDebouncedSaver", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("sends one save with the last value after quick changes", () => {
    const fn = vi.fn();
    const saver = createDebouncedSaver(fn, 600);
    for (const copies of [1, 2, 3, 4, 5]) {
      saver.push({ copies });
      vi.advanceTimersByTime(20);
    }
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(600);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith({ copies: 5 });
  });

  it("flush sends what is waiting at once, and nothing when nothing waits", () => {
    const fn = vi.fn();
    const saver = createDebouncedSaver(fn, 600);
    saver.flush();
    expect(fn).not.toHaveBeenCalled();
    saver.push({ copies: 2 });
    saver.flush();
    expect(fn).toHaveBeenCalledWith({ copies: 2 });
    vi.advanceTimersByTime(1000);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
