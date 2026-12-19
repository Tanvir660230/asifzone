import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler";
import { recordAudit } from "../../lib/audit";
import { requireAdmin, requirePermission } from "../../middlewares/require-admin";
import { validate } from "../../middlewares/validate";
import { actionsSchema, ANY_RULE_STATUSES, conditionsSchema, MAX_WAIT_HOURS, TRIGGERS } from "./automation.rules";
import { createRule, deleteRule, listRules, listRuns, previewRule, restoreRuleRevision, updateRule } from "./automation.service";
import { listConfigRevisions } from "../../domain/config/config-revisions";

/** Rules (ERP redesign 2026-12-17): the owner's "when / if / then" for orders. Reading and changing them is a store
 * setting; the run log is open to whoever can read orders, so staff see why a task or hold appeared. */
export const automationRouter = Router();
automationRouter.use(requireAdmin);

const ruleSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    enabled: z.boolean().optional(),
    trigger: z.enum(TRIGGERS),
    statusTo: z.enum(ANY_RULE_STATUSES).nullable().optional(),
    afterHours: z.number().int().min(1).max(MAX_WAIT_HOURS).nullable().optional(),
    conditions: conditionsSchema,
    actions: actionsSchema,
  })
  .strict();

const patchSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    enabled: z.boolean().optional(),
    trigger: z.enum(TRIGGERS).optional(),
    statusTo: z.enum(ANY_RULE_STATUSES).nullable().optional(),
    afterHours: z.number().int().min(1).max(MAX_WAIT_HOURS).nullable().optional(),
    conditions: conditionsSchema.optional(),
    actions: actionsSchema.optional(),
  })
  .strict();

const previewSchema = z
  .object({ trigger: z.enum(TRIGGERS), statusTo: z.enum(ANY_RULE_STATUSES).nullable().optional(), afterHours: z.number().int().min(1).max(MAX_WAIT_HOURS).nullable().optional(), conditions: conditionsSchema })
  .strict();
const idParams = z.object({ id: z.string().min(1).max(64) });
const runsQuery = z.object({ ruleId: z.string().min(1).max(64).optional(), orderId: z.string().min(1).max(64).optional(), take: z.coerce.number().int().min(1).max(200).optional() });

automationRouter.get(
  "/rules", requirePermission("settings.manage"),
  asyncHandler(async (_req, res) => res.json({ rules: await listRules() })),
);

automationRouter.post(
  "/rules", requirePermission("settings.manage"), validate(ruleSchema),
  asyncHandler(async (req, res) => {
    const rule = await createRule(req.body, req.admin!.adminId);
    recordAudit({ adminId: req.admin!.adminId, action: "automation.rule_create", entityType: "AutomationRule", entityId: rule.id, metadata: { name: rule.name }, ipAddress: req.ip ?? null });
    res.status(201).json({ rule });
  }),
);

// Rule history (ERP OS W2): every rule added, changed or removed, and putting one change back. Before /rules/:id.
automationRouter.get(
  "/rules/history", requirePermission("settings.manage"),
  asyncHandler(async (req, res) => {
    res.set("Cache-Control", "no-store");
    const before = typeof req.query.before === "string" && req.query.before ? req.query.before : null;
    res.json(await listConfigRevisions("automation-rules", { limit: Number(req.query.limit) || undefined, before }));
  }),
);
automationRouter.post(
  "/rules/history/:id/restore", requirePermission("settings.manage"), validate(idParams, "params"),
  asyncHandler(async (req, res) => {
    const rule = await restoreRuleRevision(String(req.params.id), req.admin!.adminId);
    recordAudit({ adminId: req.admin!.adminId, action: "automation.rule_restore", entityType: "AutomationRule", entityId: rule.id, metadata: { revisionId: req.params.id }, ipAddress: req.ip ?? null });
    res.json({ rule });
  }),
);

automationRouter.post(
  "/rules/preview", requirePermission("settings.manage"), validate(previewSchema),
  asyncHandler(async (req, res) => res.json(await previewRule(req.body))),
);

automationRouter.patch(
  "/rules/:id", requirePermission("settings.manage"), validate(idParams, "params"), validate(patchSchema),
  asyncHandler(async (req, res) => {
    const rule = await updateRule(String(req.params.id), req.body, { adminId: req.admin!.adminId });
    recordAudit({ adminId: req.admin!.adminId, action: "automation.rule_update", entityType: "AutomationRule", entityId: rule.id, metadata: { fields: Object.keys(req.body) }, ipAddress: req.ip ?? null });
    res.json({ rule });
  }),
);

automationRouter.delete(
  "/rules/:id", requirePermission("settings.manage"), validate(idParams, "params"),
  asyncHandler(async (req, res) => {
    await deleteRule(String(req.params.id), { adminId: req.admin!.adminId });
    recordAudit({ adminId: req.admin!.adminId, action: "automation.rule_delete", entityType: "AutomationRule", entityId: String(req.params.id), ipAddress: req.ip ?? null });
    res.status(204).end();
  }),
);

automationRouter.get(
  "/runs", requirePermission("orders.read"),
  asyncHandler(async (req, res) => res.json({ runs: await listRuns(runsQuery.parse(req.query)) })),
);
