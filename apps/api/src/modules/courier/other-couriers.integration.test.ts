import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

// Steadfast's own answer is stubbed; the other-couriers look-up runs for real against a stubbed fetch.
vi.mock("../../providers/courier/steadfast", async (original) => ({
  ...(await original<typeof import("../../providers/courier/steadfast")>()),
  getSteadfastFraudCheck: vi.fn(async () => ({
    totalParcels: 1, volumeRange: "1", successRate: 100, cancellationRate: 0, returnRate: 0, deliveredCount: 1, cancelledCount: 0,
    fraudReports: 0, doubtfulReports: false, fraudCategories: [],
  })),
}));

import { overrideIntegrationsForTests } from "../../config/integration-overrides";
import { prisma } from "../../config/prisma";
import { deliveryScoresByCustomerId, scorePhone } from "./courier-score.service";
import { courierScoresByPhones } from "./courier.service";

const PHONE = "01790000411";
const answer = (pathao: [number, number]) => ({
  mobile_number: PHONE,
  apis: {
    Pathao: { courier_name: "Pathao", total_parcels: pathao[0] + pathao[1], total_delivered_parcels: pathao[0], total_cancelled_parcels: pathao[1], success: true },
    Steadfast: { courier_name: "Steadfast", total_parcels: 10, total_delivered_parcels: 10, total_cancelled_parcels: 0, status: "ok" },
  },
});

let restore = () => {};
let customerId = "";
const liveBefore = process.env.LIVE_PROVIDERS;
const fetchMock = vi.fn();

beforeAll(async () => {
  await prisma.courierScoreCheck.deleteMany({ where: { phone: PHONE } });
  await prisma.customer.deleteMany({ where: { phone: PHONE } });
  customerId = (await prisma.customer.create({ data: { name: "Other couriers test", phone: PHONE } })).id;
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  restore();
  fetchMock.mockReset();
  if (liveBefore === undefined) delete process.env.LIVE_PROVIDERS;
  else process.env.LIVE_PROVIDERS = liveBefore;
});

afterAll(async () => {
  vi.unstubAllGlobals();
  await prisma.courierScoreCheck.deleteMany({ where: { phone: PHONE } });
  await prisma.customer.deleteMany({ where: { phone: PHONE } });
});

const withKey = () => {
  process.env.LIVE_PROVIDERS = "on";
  restore = overrideIntegrationsForTests({ FRAUDCHECKER_API_KEY: "test-key" });
};
const respond = (body: unknown, status = 200) => fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));

describe("other couriers' record on a courier check", () => {
  it("without a key nothing is asked and the check is Steadfast's alone", async () => {
    const r = await scorePhone(PHONE, { source: "admin", customerId });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(r.otherCouriers).toEqual([]);
    expect((await prisma.courierScoreCheck.findFirstOrThrow({ where: { phone: PHONE }, orderBy: { checkedAt: "desc" } })).otherCouriers).toBeNull();
  });

  it("with a key the other couriers' parcels are stored on the check and the customer, without Steadfast", async () => {
    withKey();
    respond(answer([0, 3]));
    const r = await scorePhone(PHONE, { source: "admin", customerId });
    expect(r.otherCouriers).toEqual([{ name: "Pathao", delivered: 0, returned: 3 }]);
    expect(String(fetchMock.mock.calls[0]![0])).toContain(`phone=${PHONE}`);
    expect((await deliveryScoresByCustomerId([customerId])).get(customerId)?.otherCouriers).toEqual([{ name: "Pathao", delivered: 0, returned: 3 }]);
  });

  it("a fresh stored answer is reused: the daily searches are not spent twice on one phone", async () => {
    withKey();
    const r = await scorePhone(PHONE, { source: "checkout", customerId });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(r.otherCouriers).toEqual([{ name: "Pathao", delivered: 0, returned: 3 }]);
  });

  it("after 3 days it asks again; a blank or failed answer keeps what was known", async () => {
    withKey();
    await prisma.courierScoreCheck.updateMany({ where: { phone: PHONE }, data: { checkedAt: new Date(Date.now() - 4 * 24 * 60 * 60 * 1000) } });
    respond(answer([0, 0]));
    expect((await scorePhone(PHONE, { source: "admin", customerId })).otherCouriers).toEqual([{ name: "Pathao", delivered: 0, returned: 3 }]);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await prisma.courierScoreCheck.updateMany({ where: { phone: PHONE }, data: { checkedAt: new Date(Date.now() - 4 * 24 * 60 * 60 * 1000) } });
    respond({ status: "error", message: "Invalid API key" }, 403);
    expect((await scorePhone(PHONE, { source: "admin", customerId })).otherCouriers).toEqual([{ name: "Pathao", delivered: 0, returned: 3 }]);

    await prisma.courierScoreCheck.updateMany({ where: { phone: PHONE }, data: { checkedAt: new Date(Date.now() - 4 * 24 * 60 * 60 * 1000) } });
    respond(answer([2, 3]));
    expect((await scorePhone(PHONE, { source: "admin", customerId })).otherCouriers).toEqual([{ name: "Pathao", delivered: 2, returned: 3 }]);
  });

  it("the by-phone check (New order, the chat app) carries the other couriers too, fresh and stored", async () => {
    withKey();
    await prisma.courierScoreCheck.deleteMany({ where: { phone: PHONE } });
    respond(answer([4, 1]));
    const [fresh] = await courierScoresByPhones([PHONE], 0);
    expect(fresh).toMatchObject({ status: "OK", cached: false, otherCouriers: [{ name: "Pathao", delivered: 4, returned: 1 }] });
    const [stored] = await courierScoresByPhones([PHONE], 7);
    expect(stored).toMatchObject({ status: "OK", cached: true, otherCouriers: [{ name: "Pathao", delivered: 4, returned: 1 }] });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("a look-up that throws never breaks the Steadfast check", async () => {
    withKey();
    await prisma.courierScoreCheck.deleteMany({ where: { phone: PHONE } });
    fetchMock.mockRejectedValueOnce(new Error("network down"));
    const r = await scorePhone(PHONE, { source: "admin", customerId });
    expect(r).toMatchObject({ successRate: 100, otherCouriers: [] });
  });
});
