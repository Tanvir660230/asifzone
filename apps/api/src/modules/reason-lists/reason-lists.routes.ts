import { Router } from "express";
import { z } from "zod";
import { REASON_LISTS, updateReasonListSchema, type ReasonListKey } from "@clothing-brand/shared";
import { listConfigRevisions } from "../../domain/config/config-revisions";
import { asyncHandler } from "../../lib/async-handler";
import { recordAudit } from "../../lib/audit";
import { requireAdmin, requirePermission } from "../../middlewares/require-admin";
import { validate } from "../../middlewares/validate";
import { getReasonLists, restoreReasonListRevision, updateReasonList } from "./reason-lists.service";

/** Settings › Reasons (docs/REASON_LISTS.md). Whoever works on orders reads the lists; changing them is a store setting. */
export const reasonListsRouter = Router();
reasonListsRouter.use(requireAdmin);

const listParams = z.object({ list: z.enum(REASON_LISTS) });
const idParams = z.object({ id: z.string().min(1).max(64) });

reasonListsRouter.get(
  "/", requirePermission("orders.read"),
  asyncHandler(async (_req, res) => {
    res.set("Cache-Control", "no-store");
    res.json({ lists: await getReasonLists() });
  }),
);

reasonListsRouter.get(
  "/history", requirePermission("settings.manage"),
  asyncHandler(async (req, res) => {
    res.set("Cache-Control", "no-store");
    const before = typeof req.query.before === "string" && req.query.before ? req.query.before : null;
    res.json(await listConfigRevisions("reason-lists", { limit: Number(req.query.limit) || undefined, before }));
  }),
);

reasonListsRouter.post(
  "/history/:id/restore", requirePermission("settings.manage"), validate(idParams, "params"),
  asyncHandler(async (req, res) => {
    const lists = await restoreReasonListRevision(String(req.params.id), req.admin!.adminId);
    recordAudit({ adminId: req.admin!.adminId, action: "reasons.restore", entityType: "ReasonList", entityId: String(req.params.id), ipAddress: req.ip ?? null });
    res.json({ lists });
  }),
);

reasonListsRouter.put(
  "/:list", requirePermission("settings.manage"), validate(listParams, "params"), validate(updateReasonListSchema),
  asyncHandler(async (req, res) => {
    const list = req.params.list as ReasonListKey;
    const lists = await updateReasonList(list, req.body, { adminId: req.admin!.adminId });
    recordAudit({ adminId: req.admin!.adminId, action: "reasons.update", entityType: "ReasonList", entityId: list, ipAddress: req.ip ?? null });
    res.json({ lists });
  }),
);
