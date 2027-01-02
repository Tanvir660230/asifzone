import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { ownFieldValuesSchema, updateOwnFieldsSchema, type OwnFieldPlace } from "@clothing-brand/shared";
import { listConfigRevisions } from "../../domain/config/config-revisions";
import { asyncHandler } from "../../lib/async-handler";
import { recordAudit } from "../../lib/audit";
import { requireAdmin, requirePermission, requireSelf } from "../../middlewares/require-admin";
import { validate } from "../../middlewares/validate";
import { getOwnFields, getOwnFieldValues, ownFieldRecordName, restoreOwnFieldsRevision, saveOwnFieldValues, updateOwnFields } from "./own-fields.service";

/** Settings › Your fields (docs/OWN_FIELDS.md). Staff read the list and fill them in; changing the list itself is a store setting. */
export const ownFieldsRouter = Router();
ownFieldsRouter.use(requireAdmin);

const idParams = z.object({ id: z.string().min(1).max(64) });

ownFieldsRouter.get(
  "/", requireSelf,
  asyncHandler(async (_req, res) => {
    res.set("Cache-Control", "no-store");
    res.json(await getOwnFields());
  }),
);

ownFieldsRouter.put(
  "/", requirePermission("settings.manage"), validate(updateOwnFieldsSchema),
  asyncHandler(async (req, res) => {
    const list = await updateOwnFields(req.body, { adminId: req.admin!.adminId });
    recordAudit({ adminId: req.admin!.adminId, action: "fields.update", entityType: "OwnField", ipAddress: req.ip ?? null });
    res.json(list);
  }),
);

ownFieldsRouter.get(
  "/history", requirePermission("settings.manage"),
  asyncHandler(async (req, res) => {
    res.set("Cache-Control", "no-store");
    const before = typeof req.query.before === "string" && req.query.before ? req.query.before : null;
    res.json(await listConfigRevisions("own-fields", { limit: Number(req.query.limit) || undefined, before }));
  }),
);

ownFieldsRouter.post(
  "/history/:id/restore", requirePermission("settings.manage"), validate(idParams, "params"),
  asyncHandler(async (req, res) => {
    const list = await restoreOwnFieldsRevision(String(req.params.id), req.admin!.adminId);
    recordAudit({ adminId: req.admin!.adminId, action: "fields.restore", entityType: "OwnField", entityId: String(req.params.id), ipAddress: req.ip ?? null });
    res.json(list);
  }),
);

const save = (place: OwnFieldPlace) =>
  asyncHandler(async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const { ownFields, changed } = await saveOwnFieldValues(place, id, req.body, req.admin!.adminId);
    if (changed.length) {
      recordAudit({ adminId: req.admin!.adminId, action: "fields.set", entityType: ownFieldRecordName(place), entityId: id, metadata: { fields: changed }, ipAddress: req.ip ?? null });
    }
    res.json({ ownFields });
  });
ownFieldsRouter.put("/orders/:id", requirePermission("orders.manage"), validate(idParams, "params"), validate(ownFieldValuesSchema), save("orders"));
ownFieldsRouter.put("/customers/:id", requirePermission("customers.manage"), validate(idParams, "params"), validate(ownFieldValuesSchema), save("customers"));
ownFieldsRouter.put("/suppliers/:id", requirePermission("suppliers.manage"), validate(idParams, "params"), validate(ownFieldValuesSchema), save("suppliers"));
ownFieldsRouter.put("/employees/:id", requirePermission("finance.sensitive"), validate(idParams, "params"), validate(ownFieldValuesSchema), save("employees"));

// An order and a customer bring theirs along; a supplier's and an employee's are read on their own, by whoever may read the record.
const read = (place: OwnFieldPlace) =>
  asyncHandler(async (req: Request, res: Response) => {
    res.set("Cache-Control", "no-store");
    res.json(await getOwnFieldValues(place, String(req.params.id)));
  });
ownFieldsRouter.get("/suppliers/:id", requirePermission("suppliers.read"), validate(idParams, "params"), read("suppliers"));
ownFieldsRouter.get("/employees/:id", requirePermission("finance.sensitive"), validate(idParams, "params"), read("employees"));
