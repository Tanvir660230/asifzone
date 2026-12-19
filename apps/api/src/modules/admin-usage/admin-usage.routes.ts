import { Router } from "express";
import { z } from "zod";
import { addDays, businessDate } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { asyncHandler } from "../../lib/async-handler";
import { requireAdmin, requirePermission, requireSelf } from "../../middlewares/require-admin";
import { validate } from "../../middlewares/validate";
import { storeContext } from "../../domain/metrics/store-time";

/**
 * How often staff open each admin page (audit 2026-12-19). The admin shell reports the navigation node it is on; the
 * server keeps one count per store day, page and admin — nothing about what was on screen. The owner reads it beside
 * Settings › Admin features before switching a module off.
 */
export const adminUsageRouter = Router();

const viewSchema = z.object({ nodeId: z.string().min(1).max(80).regex(/^[a-z0-9.-]+$/) });
const usageQuerySchema = z.object({ days: z.coerce.number().int().min(1).max(365).default(30) });

async function storeDay(offset = 0): Promise<Date> {
  const { timezone } = await storeContext();
  return new Date(`${addDays(businessDate(new Date(), timezone), offset)}T00:00:00.000Z`);
}

adminUsageRouter.post(
  "/views",
  requireAdmin,
  // Each person counts only their own page opens.
  requireSelf,
  validate(viewSchema),
  asyncHandler(async (req, res) => {
    const { nodeId } = req.body as z.infer<typeof viewSchema>;
    const day = await storeDay();
    const adminId = req.admin!.adminId;
    await prisma.adminPageView.upsert({
      where: { day_nodeId_adminId: { day, nodeId, adminId } },
      create: { day, nodeId, adminId, count: 1 },
      update: { count: { increment: 1 }, lastAt: new Date() },
    });
    // A page open is not a change to the store: keep it out of the audit log.
    res.locals.auditHandled = true;
    res.status(204).end();
  }),
);

adminUsageRouter.get(
  "/",
  requireAdmin,
  requirePermission("audit.read"),
  validate(usageQuerySchema, "query"),
  asyncHandler(async (req, res) => {
    const { days } = req.query as unknown as z.infer<typeof usageQuerySchema>;
    const since = await storeDay(-(days - 1));
    const rows = await prisma.adminPageView.groupBy({
      by: ["nodeId"],
      where: { day: { gte: since } },
      _sum: { count: true },
      _max: { lastAt: true },
    });
    const people = await prisma.adminPageView.groupBy({ by: ["nodeId", "adminId"], where: { day: { gte: since } } });
    const peopleBy = new Map<string, number>();
    for (const p of people) peopleBy.set(p.nodeId, (peopleBy.get(p.nodeId) ?? 0) + 1);
    const first = await prisma.adminPageView.findFirst({ orderBy: { day: "asc" }, select: { day: true } });
    res.json({
      days,
      since: since.toISOString().slice(0, 10),
      countingSince: first?.day.toISOString().slice(0, 10) ?? null,
      pages: rows
        .map((r) => ({ nodeId: r.nodeId, opens: r._sum.count ?? 0, people: peopleBy.get(r.nodeId) ?? 0, lastAt: r._max.lastAt?.toISOString() ?? null }))
        .sort((a, b) => b.opens - a.opens),
    });
  }),
);
