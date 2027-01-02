import { Router } from "express";
import { metricsQuerySchema, metricsRangeQuerySchema, reportScheduleSchema } from "@clothing-brand/shared";
import { requireAdmin, requirePermission } from "../../middlewares/require-admin";
import { validate } from "../../middlewares/validate";
import { asyncHandler } from "../../lib/async-handler";
import * as metricsController from "./metrics.controller";
import { listReportSchedules, setReportSchedule } from "./report-schedules.service";

/** The reusable metrics API (docs/METRICS_REGISTRY.md §5) — every business number, one definition each. */
export const metricsRouter = Router();

metricsRouter.use(requireAdmin);
metricsRouter.get("/", requirePermission("analytics.read"), validate(metricsQuerySchema, "query"), metricsController.metrics);
metricsRouter.get("/definitions", requirePermission("analytics.read"), metricsController.definitions);
metricsRouter.get("/consistency", requirePermission("ops.read"), validate(metricsRangeQuerySchema, "query"), metricsController.consistency);

/** Saved reports this person gets in their bell (docs/OWN_REPORTS.md). Only their own, so reading reports is enough. */
metricsRouter.get(
  "/report-schedules", requirePermission("analytics.read"),
  asyncHandler(async (req, res) => {
    res.json({ items: await listReportSchedules(req.admin!.adminId) });
  }),
);
metricsRouter.put(
  "/report-schedules/:viewId", requirePermission("analytics.read"), validate(reportScheduleSchema),
  asyncHandler(async (req, res) => {
    res.json({ items: await setReportSchedule(req.admin!.adminId, req.params.viewId!, req.body.every) });
  }),
);
