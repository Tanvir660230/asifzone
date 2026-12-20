import { beforeEach, describe, expect, it, vi } from "vitest";
import { RUN_REMEMBER_MS, dialledAt, forgetRunList, rememberInRun, runList } from "./calling-run";

describe("calling run memory", () => {
  // The suite runs without a browser: a small in-memory store stands in for localStorage.
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), clear: () => store.clear() },
    });
  });

  it("remembers who was dialled and skipped, each on its own list", () => {
    rememberInRun("dialled", "lead-1", 1_000);
    rememberInRun("skippedLeads", "lead-2", 1_000);
    rememberInRun("skippedOrders", "order-1", 1_000);
    expect(dialledAt("lead-1", 2_000)).toBe(1_000);
    expect(dialledAt("lead-2", 2_000)).toBeNull();
    expect(runList("skippedLeads", 2_000)).toEqual(["lead-2"]);
    expect(runList("skippedOrders", 2_000)).toEqual(["order-1"]);
  });

  it("forgets after two hours, and one list can be cleared without the others", () => {
    const t = Date.now();
    rememberInRun("dialled", "lead-1", t);
    rememberInRun("skippedLeads", "lead-2", t);
    expect(dialledAt("lead-1", t + RUN_REMEMBER_MS)).toBeNull();
    forgetRunList("skippedLeads");
    expect(runList("skippedLeads", t + 1_000)).toEqual([]);
    expect(dialledAt("lead-1", t + 1_000)).toBe(t);
  });

  it("reads a broken store as empty", () => {
    window.localStorage.setItem("calling.run", "{not json");
    expect(runList("dialled")).toEqual([]);
  });
});
