import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { applyOwnTagsSchema, updateOwnTagsSchema, type TaggedKind } from "@clothing-brand/shared";
import { listConfigRevisions } from "../../domain/config/config-revisions";
import { asyncHandler } from "../../lib/async-handler";
import { recordAudit } from "../../lib/audit";
import { requireAdmin, requirePermission } from "../../middlewares/require-admin";
import { validate } from "../../middlewares/validate";
import { applyOwnTags, getOwnTags, restoreOwnTagsRevision, updateOwnTags } from "./own-tags.service";

/** Settings › Tags (docs/OWN_TAGS.md). Staff read the list and set tags; changing the list itself is a store setting. */
export const ownTagsRouter = Router();
ownTagsRouter.use(requireAdmin);

const idParams = z.object({ id: z.string().min(1).max(64) });

ownTagsRouter.get(
  "/", requirePermission("orders.read"),
  asyncHandler(async (_req, res) => {
    res.set("Cache-Control", "no-store");
    res.json(await getOwnTags());
  }),
);

ownTagsRouter.put(
  "/", requirePermission("settings.manage"), validate(updateOwnTagsSchema),
  asyncHandler(async (req, res) => {
    const list = await updateOwnTags(req.body, { adminId: req.admin!.adminId });
    recordAudit({ adminId: req.admin!.adminId, action: "tags.update", entityType: "OwnTag", ipAddress: req.ip ?? null });
    res.json(list);
  }),
);

ownTagsRouter.get(
  "/history", requirePermission("settings.manage"),
  asyncHandler(async (req, res) => {
    res.set("Cache-Control", "no-store");
    const before = typeof req.query.before === "string" && req.query.before ? req.query.before : null;
    res.json(await listConfigRevisions("own-tags", { limit: Number(req.query.limit) || undefined, before }));
  }),
);

ownTagsRouter.post(
  "/history/:id/restore", requirePermission("settings.manage"), validate(idParams, "params"),
  asyncHandler(async (req, res) => {
    const list = await restoreOwnTagsRevision(String(req.params.id), req.admin!.adminId);
    recordAudit({ adminId: req.admin!.adminId, action: "tags.restore", entityType: "OwnTag", entityId: String(req.params.id), ipAddress: req.ip ?? null });
    res.json(list);
  }),
);

const apply = (kind: TaggedKind) =>
  asyncHandler(async (req: Request, res: Response) => {
    const result = await applyOwnTags(kind, req.body, req.admin!.adminId);
    const ids: string[] = req.body.ids;
    recordAudit({
      adminId: req.admin!.adminId, action: "tags.set", entityType: kind === "orders" ? "Order" : "Customer", entityId: ids.length === 1 ? ids[0] : undefined,
      metadata: { count: ids.length, add: req.body.add, remove: req.body.remove }, ipAddress: req.ip ?? null,
    });
    res.json(result);
  });
ownTagsRouter.post("/orders", requirePermission("orders.manage"), validate(applyOwnTagsSchema), apply("orders"));
ownTagsRouter.post("/customers", requirePermission("customers.manage"), validate(applyOwnTagsSchema), apply("customers"));
