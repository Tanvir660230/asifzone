import { describe, expect, it } from "vitest";
import type { DehydratedState } from "@tanstack/react-query";
import { keepQuery, trimToFit, usable } from "./query-persist";

const q = (key: string, size: number) => ({ queryKey: [key], queryHash: key, state: { data: "x".repeat(size), status: "success" } });
const state = (...queries: ReturnType<typeof q>[]) => ({ mutations: [], queries }) as unknown as DehydratedState;

describe("console cache", () => {
  it("keeps everything when it fits", () => {
    const s = state(q("a", 10), q("b", 10));
    expect(trimToFit(s, 10_000)).toBe(s);
  });

  it("drops the biggest answers first until it fits", () => {
    const kept = trimToFit(state(q("small", 100), q("huge", 5000), q("mid", 1000)), 2000);
    expect(kept.queries.map((x) => x.queryKey[0])).toEqual(["small", "mid"]);
  });

  it("keeps read-only views, never what an edit form fills itself from", () => {
    expect(keepQuery(["admin-orders", { page: 1 }])).toBe(true);
    expect(keepQuery(["stock-hub", "overview"])).toBe(true);
    expect(keepQuery(["finance", "center", 30])).toBe(true);
    expect(keepQuery(["analytics-summary", "30d"])).toBe(true);
    expect(keepQuery(["product", "p1"])).toBe(false);
    expect(keepQuery(["settings"])).toBe(false);
    expect(keepQuery(["finance", "expenses"])).toBe(false);
    expect(keepQuery(["current-admin"])).toBe(false);
  });

  it("uses a snapshot only from this build and less than a day old", () => {
    const now = Date.now();
    const s = state();
    expect(usable({ build: "dev", savedAt: now - 1000, state: s }, now)).toBe(true);
    expect(usable({ build: "dev", savedAt: now - 25 * 3600_000, state: s }, now)).toBe(false);
    expect(usable({ build: "older-deploy", savedAt: now, state: s }, now)).toBe(false);
    expect(usable(undefined, now)).toBe(false);
  });
});
