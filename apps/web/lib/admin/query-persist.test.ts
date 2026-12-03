import { describe, expect, it } from "vitest";
import type { DehydratedState } from "@tanstack/react-query";
import { trimToFit, usable } from "./query-persist";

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

  it("uses a snapshot only from this build and less than a day old", () => {
    const now = Date.now();
    const s = state();
    expect(usable({ build: "dev", savedAt: now - 1000, state: s }, now)).toBe(true);
    expect(usable({ build: "dev", savedAt: now - 25 * 3600_000, state: s }, now)).toBe(false);
    expect(usable({ build: "older-deploy", savedAt: now, state: s }, now)).toBe(false);
    expect(usable(undefined, now)).toBe(false);
  });
});
