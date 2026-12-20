import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { overrideIntegrationsForTests } from "../../config/integration-overrides";
import { getSteadfastFraudCheck, getSteadfastPayments, getSteadfastReturnRequests, getSteadfastStatusByConsignmentId } from "./steadfast";
import { CourierOutcomeUnknownError, CourierRateLimitedError } from "../errors";

// Real response bodies captured 2026-10-03 (phone redacted).
const SCORE_WITH_HISTORY = {
  status: 200,
  phone: "01700000000",
  score: null,
  level: null,
  reasons: [],
  scoring_disabled: true,
  doubtful_reports: false,
  total_reports: 0,
  delivery_ratio: 96,
  cancellation_ratio: 3,
  volume_band: "high",
  volume_range: "25+",
  fraud_categories: [],
  return_ratio: 3,
};

function mockFetch(body: unknown, status = 200) {
  const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("getSteadfastFraudCheck", () => {
  let restore: () => void = () => {};
  beforeEach(() => {
    restore = overrideIntegrationsForTests({ STEADFAST_API_KEY: "key", STEADFAST_SECRET_KEY: "secret", STEADFAST_BASE_URL: "https://steadfast.test/api/v1" });
  });
  afterEach(() => {
    restore();
    vi.unstubAllGlobals();
  });

  it("calls the score endpoint, not the retired count endpoint", async () => {
    const fetchMock = mockFetch(SCORE_WITH_HISTORY);
    await getSteadfastFraudCheck("01700000000");
    expect(fetchMock).toHaveBeenCalledWith("https://steadfast.test/api/v1/fraud_check/score/01700000000", expect.anything());
  });

  it("maps ratios and the volume range (an answer without counts)", async () => {
    mockFetch(SCORE_WITH_HISTORY);
    await expect(getSteadfastFraudCheck("01700000000")).resolves.toEqual({
      totalParcels: 25,
      volumeRange: "25+",
      successRate: 96,
      cancellationRate: 3,
      returnRate: 3,
      deliveredCount: null,
      cancelledCount: null,
      fraudReports: 0,
      doubtfulReports: false,
      fraudCategories: [],
    });
  });

  it("reads the exact counts, the return ratio and the reports (live shape, 2026-12-08)", async () => {
    mockFetch({
      status: 200, phone: "01700000000", score: null, level: null, reasons: [], scoring_disabled: true, doubtful_reports: true, total_reports: 2,
      delivery_ratio: 93, cancellation_ratio: 6, volume_band: "medium", volume_range: "10+", delivered_count: 14, cancelled_count: 1,
      fraud_categories: [{ name: "Fake order", count: 2 }], return_ratio: 6,
    });
    await expect(getSteadfastFraudCheck("01700000000")).resolves.toEqual({
      totalParcels: 15,
      volumeRange: "10+",
      successRate: 93,
      cancellationRate: 6,
      returnRate: 6,
      deliveredCount: 14,
      cancelledCount: 1,
      fraudReports: 2,
      doubtfulReports: true,
      fraudCategories: [{ name: "Fake order", count: 2 }],
    });
  });

  it("reports no history when the volume range is empty", async () => {
    mockFetch({ ...SCORE_WITH_HISTORY, volume_range: "0", delivery_ratio: 0, cancellation_ratio: 0 });
    await expect(getSteadfastFraudCheck("01700000000")).resolves.toEqual({
      totalParcels: 0,
      volumeRange: null,
      successRate: null,
      cancellationRate: null,
      returnRate: null,
      deliveredCount: null,
      cancelledCount: null,
      fraudReports: 0,
      doubtfulReports: false,
      fraudCategories: [],
    });
  });

  it("rejects the retired endpoint's all-zero shape instead of caching it as 'no history'", async () => {
    mockFetch({ total_parcels: 0, total_delivered: 0, total_cancelled: 0, notice: "no longer returns parcel counts" });
    await expect(getSteadfastFraudCheck("01700000000")).rejects.toThrow(/Steadfast fraud check failed/);
  });
});

describe("getSteadfastFraudCheck rate limiting", () => {
  let restore: () => void = () => {};
  beforeEach(() => {
    restore = overrideIntegrationsForTests({ STEADFAST_API_KEY: "key", STEADFAST_SECRET_KEY: "secret", STEADFAST_BASE_URL: "https://steadfast.test/api/v1" });
    vi.useFakeTimers();
  });
  afterEach(() => {
    restore();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("waits and retries after HTTP 429", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("Too Many Attempts.", { status: 429, headers: { "Retry-After": "1" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify(SCORE_WITH_HISTORY), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const pending = getSteadfastFraudCheck("01700000000");
    await vi.advanceTimersByTimeAsync(1000);
    await expect(pending).resolves.toMatchObject({ successRate: 96 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("gives up with a clear message after repeated 429s", async () => {
    const fetchMock = vi.fn().mockImplementation(async () => new Response("", { status: 429 }));
    vi.stubGlobal("fetch", fetchMock);

    const pending = getSteadfastFraudCheck("01700000000");
    const assertion = expect(pending).rejects.toThrow(/try again in a minute/);
    await vi.advanceTimersByTimeAsync(2000 + 4000 + 8000);
    await assertion;
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });
});

describe("getSteadfastStatusByConsignmentId (Order Operations Phase 0)", () => {
  let restore: () => void = () => {};
  beforeEach(() => {
    restore = overrideIntegrationsForTests({ STEADFAST_API_KEY: "key", STEADFAST_SECRET_KEY: "secret", STEADFAST_BASE_URL: "https://steadfast.test/api/v1" });
  });
  afterEach(() => {
    restore();
    vi.unstubAllGlobals();
  });

  it("reads delivery_status from the status API", async () => {
    mockFetch({ status: 200, delivery_status: "delivered_approval_pending" });
    await expect(getSteadfastStatusByConsignmentId("123")).resolves.toBe("delivered_approval_pending");
  });

  it("turns HTTP 429 into a rate-limit error carrying Retry-After, without retrying", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 429, headers: { "Retry-After": "30" } }));
    vi.stubGlobal("fetch", fetchMock);
    const err = await getSteadfastStatusByConsignmentId("123").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CourierRateLimitedError);
    expect((err as CourierRateLimitedError).retryAfterMs).toBe(30_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("lets a timeout surface as an ordinary failure (a status read is never an 'unknown booking')", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new DOMException("The operation was aborted due to timeout", "TimeoutError")));
    const err = await getSteadfastStatusByConsignmentId("123").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(CourierOutcomeUnknownError);
    expect(err).not.toBeInstanceOf(CourierRateLimitedError);
  });
});

// Tahafi, 2026-12-20: the books stopped at the 10th payout. Steadfast lists payouts a page at a time, oldest first, so
// only the first page was ever read and every later payout was never brought in.
describe("getSteadfastPayments reads every page", () => {
  let restore: () => void = () => {};
  beforeEach(() => {
    restore = overrideIntegrationsForTests({ STEADFAST_API_KEY: "key", STEADFAST_SECRET_KEY: "secret", STEADFAST_BASE_URL: "https://steadfast.test/api/v1" });
  });
  afterEach(() => {
    restore();
    vi.unstubAllGlobals();
  });
  const row = (n: number) => ({ payment_id: `SFC-${n}`, amount: 100 + n, total: 90 + n, created_at: "2026-12-01 10:00:00" });
  const pageOf = (url: string) => Number(new URL(url).searchParams.get("page") ?? 1);

  it("follows the pages until one brings nothing new", async () => {
    const pages: Record<number, unknown[]> = { 1: [1, 2, 3].map(row), 2: [4, 5, 6].map(row), 3: [7].map(row) };
    const fetchMock = vi.fn().mockImplementation(async (url: string) => new Response(JSON.stringify({ payments: pages[pageOf(url)] ?? [] })));
    vi.stubGlobal("fetch", fetchMock);
    const data = (await getSteadfastPayments()) as { payments: Array<{ payment_id: string }> };
    expect(data.payments.map((p) => p.payment_id)).toEqual(["SFC-1", "SFC-2", "SFC-3", "SFC-4", "SFC-5", "SFC-6", "SFC-7"]);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("a list that ignores the page number is read once, not doubled", async () => {
    const fetchMock = vi.fn().mockImplementation(async () => new Response(JSON.stringify({ payments: [1, 2].map(row) })));
    vi.stubGlobal("fetch", fetchMock);
    const data = (await getSteadfastPayments()) as { payments: unknown[] };
    expect(data.payments).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("Laravel-style pages ({ data: { data: [...] } }) are read too, and a later page failing keeps what was read", async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) =>
      pageOf(url) === 1 ? new Response(JSON.stringify({ data: { data: [1, 2].map(row), last_page: 3 } })) : new Response("<html>", { status: 500 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const data = (await getSteadfastPayments()) as { payments: unknown[] };
    expect(data.payments).toHaveLength(2);
  });

  it("the first page failing is an error, as before", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => new Response("{}", { status: 500 })));
    await expect(getSteadfastPayments()).rejects.toThrow(/payments list failed/);
  });
});

describe("getSteadfastReturnRequests reads every page", () => {
  let restore: () => void = () => {};
  beforeEach(() => {
    restore = overrideIntegrationsForTests({ STEADFAST_API_KEY: "key", STEADFAST_SECRET_KEY: "secret", STEADFAST_BASE_URL: "https://steadfast.test/api/v1" });
  });
  afterEach(() => {
    restore();
    vi.unstubAllGlobals();
  });

  it("a return request on the second page is found", async () => {
    const pages: Record<number, unknown[]> = { 1: [{ id: 1, consignment_id: 11 }], 2: [{ id: 2, consignment_id: 22 }] };
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async (url: string) =>
      new Response(JSON.stringify({ data: pages[Number(new URL(url).searchParams.get("page") ?? 1)] ?? [], links: {}, meta: {} })),
    ));
    const data = (await getSteadfastReturnRequests()) as { data: Array<{ consignment_id: number }> };
    expect(data.data.map((r) => r.consignment_id)).toEqual([11, 22]);
  });
});
