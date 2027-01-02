import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { readReportQuery, reportDue } from "@clothing-brand/shared";
import { app } from "../../app";
import { prisma } from "../../config/prisma";
import type { MetricsResult } from "../../domain/metrics/metrics.service";
import { signAccessToken } from "../../lib/jwt";
import { REPORT_NOTICE, reportLines, sendScheduledReports } from "./report-schedules.service";

// A saved report sent to the person who asked (docs/OWN_REPORTS.md): once a day, theirs only, and not after they lose access.

const CSRF = "vitest-csrf";
const ids: string[] = [];
type Role = "OWNER" | "FINANCE_VIEWER";
const as = (adminId: string, role: Role) => {
  const auth = (r: request.Test) => r.set("Cookie", [`access_token=${signAccessToken({ adminId, role })}`, `csrf_token=${CSRF}`]).set("X-CSRF-Token", CSRF);
  return { get: (u: string) => auth(request(app).get(u)), put: (u: string, b: object) => auth(request(app).put(u)).send(b) };
};
const admin = async (name: string, role: Role) => {
  const a = await prisma.adminUser.create({ data: { name, email: `report-${name}-${Date.now().toString(36)}@example.test`, passwordHash: "x", role } });
  ids.push(a.id);
  return a.id;
};
const view = (adminId: string, query: string, shared = false) => prisma.savedView.create({ data: { adminId, listKey: "reports", label: "Test sales", query, shared } });
const notices = (adminId: string) => prisma.notification.findMany({ where: { type: REPORT_NOTICE, adminId }, orderBy: { createdAt: "asc" } });
// Friday and Saturday, 09:27 in Dhaka.
const FRIDAY = new Date("2026-12-11T03:27:00Z");
const SATURDAY = new Date("2026-12-12T03:27:00Z");

let one = "";
let two = "";
let books = "";
beforeAll(async () => {
  [one, two, books] = [await admin("one", "OWNER"), await admin("two", "OWNER"), await admin("books", "FINANCE_VIEWER")];
});
afterAll(async () => {
  await prisma.adminUser.deleteMany({ where: { id: { in: ids } } });
  await prisma.$disconnect();
});

describe("the message", () => {
  const data = (d: Partial<MetricsResult>) => ({ currency: "BDT", metrics: {}, range: {}, ...d }) as MetricsResult;
  it("gives each figure a line, with the change when the report compares", () => {
    // Saved as the address bar writes it, commas encoded.
    const lines = reportLines(readReportQuery("c=1&m=orders_placed%2Crealised_net_sales&p=yesterday"), data({
      metrics: { orders_placed: { value: 14, unit: "count" }, realised_net_sales: { value: 12300, unit: "money" } },
      previous: { range: { from: "", to: "" }, metrics: {}, changePct: { orders_placed: 16.6, realised_net_sales: null } },
    }));
    expect(lines[0]).toBe("Orders placed: 14 (+17% vs before)");
    expect(lines[1]).toContain("12,300");
    expect(lines[1]).not.toContain("vs before");
  });
  it("gives a split report its first five rows and says how many are left", () => {
    const groups = Array.from({ length: 7 }, (_, i) => ({ key: `${i}`, label: `Size ${i}`, metrics: { units_sold: i } }));
    const lines = reportLines(readReportQuery("m=units_sold&p=yesterday&g=size"), data({ groups }));
    expect(lines).toHaveLength(6);
    expect(lines[0]).toMatch(/^Size 0: .* 0$/);
    expect(lines[5]).toBe("2 more in the report");
  });
  it("is due every morning, on Saturdays, or on the 1st", () => {
    expect([reportDue("day", "2026-12-11"), reportDue("week", "2026-12-11"), reportDue("week", "2026-12-12"), reportDue("month", "2026-12-12"), reportDue("month", "2027-01-01")]).toEqual([true, false, true, false, true]);
  });
});

describe("sending", () => {
  it("reaches only the person who asked, once a day, and stops when they stop it", async () => {
    const report = await view(one, "m=orders_placed&p=yesterday");
    const url = `/api/v1/metrics/report-schedules/${report.id}`;
    expect((await as(two, "OWNER").put(url, { every: "day" })).status).toBe(404); // not shared
    expect((await as(one, "OWNER").put(url, { every: "day" })).body).toEqual({ items: [{ viewId: report.id, every: "day" }] });

    await sendScheduledReports(FRIDAY);
    await sendScheduledReports(FRIDAY);
    const [notice, ...more] = await notices(one);
    expect(more).toEqual([]);
    expect(notice).toMatchObject({ title: "Test sales, 10 Dec 2026", link: `/admin/analytics/custom?m=orders_placed&p=yesterday&view=${report.id}` });
    expect(notice!.body).toMatch(/^Orders placed: \d+$/);

    const seen = async (id: string) => ((await as(id, "OWNER").get("/api/notifications")).body.items as Array<{ id: string }>).some((n) => n.id === notice!.id);
    expect(await seen(one)).toBe(true);
    expect(await seen(two)).toBe(false);

    await sendScheduledReports(SATURDAY);
    expect(await notices(one)).toHaveLength(2);
    expect((await as(one, "OWNER").put(url, { every: null })).body).toEqual({ items: [] });
    await sendScheduledReports(new Date("2026-12-13T03:27:00Z"));
    expect(await notices(one)).toHaveLength(2);
  });

  it("a weekly one waits for Saturday; one no longer shared, or whose reader was switched off, sends nothing", async () => {
    const report = await view(one, "m=orders_placed&p=last_7_days", true);
    expect((await as(two, "OWNER").put(`/api/v1/metrics/report-schedules/${report.id}`, { every: "week" })).status).toBe(200);
    await sendScheduledReports(FRIDAY);
    expect(await notices(two)).toHaveLength(0);
    await sendScheduledReports(SATURDAY);
    expect(await notices(two)).toHaveLength(1);

    const next = new Date("2026-12-19T03:27:00Z");
    await prisma.savedView.update({ where: { id: report.id }, data: { shared: false } });
    await sendScheduledReports(next);
    await prisma.savedView.update({ where: { id: report.id }, data: { shared: true } });
    await prisma.adminUser.update({ where: { id: two }, data: { isActive: false } });
    await sendScheduledReports(next);
    expect(await notices(two)).toHaveLength(1);
  });

  it("needs a period, and the right to read reports", async () => {
    const report = await view(one, "m=orders_placed");
    const url = `/api/v1/metrics/report-schedules/${report.id}`;
    const res = await as(one, "OWNER").put(url, { every: "day" });
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain("Choose a period");
    expect((await as(books, "FINANCE_VIEWER").put(url, { every: "day" })).status).toBe(403);
  });
});
