import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { priceCutNeedsApproval } from "@clothing-brand/shared";
import { app } from "../../app";
import { prisma } from "../../config/prisma";
import { signAccessToken } from "../../lib/jwt";
import { asOwner, cleanupFixtures, createStockedProduct, trackOrder } from "../../test-fixtures";
import { listConfigRevisions } from "../config/config-revisions";
import { getApprovalPolicy, updateApprovalPolicy } from "./price-approval.service";

// ERP OS W4: a staff price cut past the owner's limit waits for approval; the order is unchanged until approved.

const CSRF = "vitest-csrf";
const RUN = Date.now();
let staffId: string;
let variantId: string;
let startPolicy: Awaited<ReturnType<typeof getApprovalPolicy>>;

function asStaff() {
  const cookie = [`access_token=${signAccessToken({ adminId: staffId, role: "STAFF" })}`, `csrf_token=${CSRF}`];
  const auth = (r: request.Test) => r.set("Cookie", cookie).set("X-CSRF-Token", CSRF);
  return {
    get: (url: string) => auth(request(app).get(url)),
    post: (url: string, body?: object) => auth(request(app).post(url)).send(body ?? {}),
    patch: (url: string, body: object) => auth(request(app).patch(url)).send(body),
    put: (url: string, body: object) => auth(request(app).put(url)).send(body),
  };
}

const orderBody = (phone: string, extra: object = {}) => ({
  items: [{ variantId, quantity: 1 }],
  customerName: `Vitest Price Cut ${RUN}`,
  customerPhone: phone,
  shippingDivision: "Dhaka",
  shippingDistrict: "Dhaka",
  shippingArea: "Mirpur",
  shippingAddressLine: "House 10, Road 2",
  paymentMethod: "COD",
  ...extra,
});

beforeAll(async () => {
  staffId = (await prisma.adminUser.create({ data: { name: `Vitest Cut Staff ${RUN}`, email: `vt-cut-${RUN}@example.com`, passwordHash: "x", role: "STAFF" } })).id;
  const product = await createStockedProduct({ stocks: [20], basePrice: 1000 });
  variantId = product.variants[0]!.id;
  startPolicy = await getApprovalPolicy();
}, 60_000);

afterAll(async () => {
  await updateApprovalPolicy(startPolicy, { adminId: null });
  await prisma.priceApproval.deleteMany({ where: { orderNumber: { not: "" }, requestedByAdminId: staffId } });
  await cleanupFixtures();
  await prisma.adminUser.deleteMany({ where: { id: staffId } });
  await prisma.$disconnect();
});

describe("the rule (pure)", () => {
  const policy = { priceCutPercent: 10, priceCutAmount: 150 };
  it("is off with no limits, and never stops a surcharge", () => {
    expect(priceCutNeedsApproval(-900, 1000, { priceCutPercent: null, priceCutAmount: null })).toBe(false);
    expect(priceCutNeedsApproval(500, 1000, policy)).toBe(false);
  });
  it("stops a cut past either limit, and lets a cut at the limit through", () => {
    expect(priceCutNeedsApproval(-100, 1000, policy)).toBe(false);
    expect(priceCutNeedsApproval(-101, 1000, policy)).toBe(true); // over 10%
    expect(priceCutNeedsApproval(-160, 5000, policy)).toBe(true); // over ৳150
  });
  it("lets a smaller cut than the one on the order through", () => {
    expect(priceCutNeedsApproval(-200, 1000, policy, -300)).toBe(false);
    expect(priceCutNeedsApproval(-350, 1000, policy, -300)).toBe(true);
  });
});

describe("price-cut approval (ERP OS W4)", () => {
  it("the policy is owner only, kept in the history, and off by default for every existing store", async () => {
    expect((await asStaff().get("/api/settings/approval-policy")).status).toBe(403);
    const owner = await asOwner();
    const saved = await owner.put("/api/settings/approval-policy", { priceCutPercent: 10, priceCutAmount: null });
    expect(saved.status).toBe(200);
    expect(saved.body.policy).toEqual({ priceCutPercent: 10, priceCutAmount: null });
    const rows = (await listConfigRevisions("approval-policy", { limit: 1 })).items;
    expect(rows[0]!.changes.find((c) => c.field === "priceCutPercent")!.after).toBe(10);
    // Never on the public settings row.
    const pub = await request(app).get("/api/settings");
    expect(JSON.stringify(pub.body)).not.toContain("priceCutPercent");
  });

  it("staff Adjust price past the limit: order unchanged, a request waits; the owner approves and the cut applies", async () => {
    const staff = asStaff();
    const made = await staff.post("/api/orders/admin", orderBody("01712349001"));
    expect(made.status).toBe(201);
    const order = made.body.order;
    trackOrder(order.id);
    const total = Number(order.total);

    // Within the limit: applies at once.
    const small = await staff.patch(`/api/orders/${order.id}/price`, { priceAdjustment: -50 });
    expect(small.status).toBe(200);
    expect(Number(small.body.order.total)).toBe(total - 50);

    // Past it: 202, the order keeps its price.
    const big = await staff.patch(`/api/orders/${order.id}/price`, { priceAdjustment: -300, note: "regular customer" });
    expect(big.status).toBe(202);
    expect(big.body.pendingApproval).toMatchObject({ status: "PENDING", requestedAdjustment: -300, cutPercent: 30 });
    expect(Number(big.body.order.total)).toBe(total - 50);
    expect((await staff.get(`/api/orders/${order.id}/price-approval`)).body.approval.id).toBe(big.body.pendingApproval.id);

    // Staff can't approve their own.
    expect((await staff.post(`/api/orders/price-approvals/${big.body.pendingApproval.id}/approve`)).status).toBe(403);

    const owner = await asOwner();
    const list = await owner.get("/api/orders/price-approvals");
    expect(list.body.items.some((i: { id: string }) => i.id === big.body.pendingApproval.id)).toBe(true);
    const ok = await owner.post(`/api/orders/price-approvals/${big.body.pendingApproval.id}/approve`, { note: "fine" });
    expect(ok.status).toBe(200);
    expect(ok.body.approval.status).toBe("APPROVED");
    const after = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(Number(after.total)).toBe(total - 300);
    expect((await owner.post(`/api/orders/price-approvals/${big.body.pendingApproval.id}/approve`)).status).toBe(409);

    // The owner's own cut never waits.
    expect((await owner.patch(`/api/orders/${order.id}/price`, { priceAdjustment: -400 })).status).toBe(200);
  });

  it("a newer request withdraws the older one; rejecting leaves the price", async () => {
    const staff = asStaff();
    const made = await staff.post("/api/orders/admin", orderBody("01712349002"));
    trackOrder(made.body.order.id);
    const id = made.body.order.id;
    const first = (await staff.patch(`/api/orders/${id}/price`, { priceAdjustment: -200 })).body.pendingApproval;
    const second = (await staff.patch(`/api/orders/${id}/price`, { priceAdjustment: -250 })).body.pendingApproval;
    expect((await prisma.priceApproval.findUniqueOrThrow({ where: { id: first.id } })).status).toBe("WITHDRAWN");
    const owner = await asOwner();
    const no = await owner.post(`/api/orders/price-approvals/${second.id}/reject`, { note: "too much" });
    expect(no.body.approval.status).toBe("REJECTED");
    expect(Number((await prisma.order.findUniqueOrThrow({ where: { id } })).priceAdjustment)).toBe(0);
  });

  it("New order with an agreed total past the limit: made at the normal price, the cut waits; paid now is refused", async () => {
    const staff = asStaff();
    const made = await staff.post("/api/orders/admin", orderBody("01712349003", { finalTotal: 600, pricingNote: "friend" }));
    expect(made.status).toBe(201);
    trackOrder(made.body.order.id);
    expect(Number(made.body.order.priceAdjustment)).toBe(0);
    const pending = (await staff.get(`/api/orders/${made.body.order.id}/price-approval`)).body.approval;
    expect(pending.requestedAdjustment).toBe(Math.round((600 - Number(made.body.order.total)) * 100) / 100);
    expect(pending.totalAfter).toBe(600);

    const paid = await staff.post("/api/orders/admin", orderBody("01712349004", { finalTotal: 600, markPaid: true }));
    expect(paid.status).toBe(409);
    expect(paid.body.details?.code ?? paid.body.code).toBe("PRICE_CUT_NEEDS_APPROVAL");
  });
});
