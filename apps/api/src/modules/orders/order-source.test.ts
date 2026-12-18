import { describe, it, expect, vi, beforeEach } from "vitest";
import { orderSourcesOrNothing } from "./order-source";

// A failed source lookup must never read as "not known" (a false statement on the order page): it is logged and
// answers null, so the list and detail leave `source` out and show nothing.
const { captureError } = vi.hoisted(() => ({ captureError: vi.fn() }));
vi.mock("../../lib/observability/error-capture", () => ({ captureError }));
vi.mock("../analytics/traffic.service", () => ({ creditedChannels: vi.fn(async () => Promise.reject(new Error("pageview query timed out"))) }));
vi.mock("../../config/prisma", () => ({
  prisma: { conversation: { findMany: vi.fn(async () => []) }, orderAttribution: { findMany: vi.fn(async () => []) } },
}));

describe("orderSourcesOrNothing", () => {
  beforeEach(() => captureError.mockClear());

  it("a failed lookup is logged and answers null — never a map of 'not known'", async () => {
    const out = await orderSourcesOrNothing([{ id: "o1", sessionId: "s1", heardFrom: null, conversationId: null }]);
    expect(out).toBeNull();
    expect(captureError).toHaveBeenCalledTimes(1);
    expect((captureError.mock.calls[0]![0] as Error).message).toBe("pageview query timed out");
  });

  it("no orders: an empty answer without any lookup", async () => {
    expect(await orderSourcesOrNothing([])).toEqual(new Map());
    expect(captureError).not.toHaveBeenCalled();
  });
});
