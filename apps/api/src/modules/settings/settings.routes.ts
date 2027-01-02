import { Router } from "express";
import {
  createShippingZoneSchema,
  metaHistoryImportSchema,
  updateIntegrationsSchema,
  updateShippingZoneSchema,
  updateSettingsSchema,
  whatsAppConnectSchema,
} from "@clothing-brand/shared";
import { connectWhatsApp } from "./whatsapp-connect.service";
import { requestPastChatsImport } from "../social-inbox/history-import";
import { PAGE_WEBHOOK_FIELDS, subscribeAppToPage } from "../../providers/social/meta-graph";
import { env } from "../../config/env";
import { AppError } from "../../lib/app-error";
import { asyncHandler } from "../../lib/async-handler";
import { createShippingZone, deleteShippingZone, listShippingZones, restoreZoneRevision, updateShippingZone } from "./shipping-zones.service";
import { listConfigRevisions } from "../../domain/config/config-revisions";
import { validate } from "../../middlewares/validate";
import { requireAdmin, requirePermission } from "../../middlewares/require-admin";
import { imageUpload } from "../uploads/upload.middleware";
import * as settingsController from "./settings.controller";
import { recordAudit } from "../../lib/audit";
import { adminOwnLine } from "../phone-calls/staff-line.service";
import { generateWebPushKeys, getIntegrationsView, getPhoneLine, updateIntegrations } from "./integrations.service";
import { getAdSignals } from "./ad-signals.service";
import { settingsOverview } from "./settings-overview";
import { z } from "zod";
import { approvalPolicySchema } from "@clothing-brand/shared";
import { getApprovalPolicy, restoreApprovalPolicyRevision, updateApprovalPolicy } from "../../domain/orders/price-approval.service";
import { createServiceKey, listServiceKeys, revokeServiceKey } from "../../domain/auth/service-keys";

export const settingsRouter = Router();

// No secrets live on this model (gateway keys and other credentials are in IntegrationSetting, below) — every field here is safe to
// read publicly, and the storefront needs several of them (name, social links, shipping fee).
settingsRouter.get("/", settingsController.get);
// Store-wide config (payment/shipping/tax) — OWNER-only; a STAFF account shouldn't be able to
// change what the whole store charges or how it's branded.
// Reconciliation: do the legacy StoreSetting mirrors still match the TaxSetting / ShippingZone authorities?
// (docs/PRICING_INVARIANTS.md §10). Empty `drift` = consistent.
settingsRouter.get("/pricing-config-drift", requireAdmin, requirePermission("ops.read"), settingsController.pricingDrift);
settingsRouter.patch("/", requireAdmin, requirePermission("settings.manage"), validate(updateSettingsSchema), settingsController.update);
// Settings › All rules: what every setting started as and who changed it last (docs/ALL_RULES.md).
settingsRouter.get(
  "/overview", requireAdmin, requirePermission("settings.manage"),
  asyncHandler(async (_req, res) => {
    res.set("Cache-Control", "no-store");
    res.json(await settingsOverview());
  }),
);
// Change history (docs/modules/configuration): every saved change with its before/after, and putting one back.
settingsRouter.get("/history", requireAdmin, requirePermission("settings.manage"), settingsController.history);
settingsRouter.post("/history/:id/restore", requireAdmin, requirePermission("settings.manage"), settingsController.restore);

// The IP Call BD line for the admin's browser softphone (Call buttons). The one place a secret leaves the API: SIP over
// WebRTC registers from the browser, so it needs the extension password. Staff who call customers (orders.read) only;
// never cached. An admin with their own extension (Team page) gets that one.
settingsRouter.get(
  "/phone-line", requireAdmin, requirePermission("orders.read"),
  asyncHandler(async (req, res) => {
    res.set("Cache-Control", "no-store");
    res.json(getPhoneLine(req.admin ? await adminOwnLine(req.admin.adminId) : null));
  }),
);

// Integrations (Settings › Integrations): third-party credentials, OWNER-only. Secrets are write-only — the view returns
// their source and last four characters, never a value. Audited with the changed keys only.
settingsRouter.get(
  "/integrations", requireAdmin, requirePermission("settings.manage"),
  asyncHandler(async (_req, res) => {
    res.json(getIntegrationsView());
  }),
);
// Settings › Ads & tracking: the purchase-timing choice with the store's last week beside it. Saved through PATCH
// /integrations (AD_PURCHASE_TIMING), so it is audited and kept like every other integration value.
settingsRouter.get(
  "/ad-signals", requireAdmin, requirePermission("settings.manage"),
  asyncHandler(async (_req, res) => {
    res.json(await getAdSignals());
  }),
);
settingsRouter.patch(
  "/integrations", requireAdmin, requirePermission("settings.manage"), validate(updateIntegrationsSchema),
  asyncHandler(async (req, res) => {
    const keys = await updateIntegrations(req.body, req.admin?.adminId ?? null);
    res.locals.auditHandled = true;
    recordAudit({ adminId: req.admin?.adminId ?? null, action: "settings.integrations_update", entityType: "settings", entityId: "integrations", ipAddress: req.ip ?? null, metadata: { keys } });
    res.json(getIntegrationsView());
  }),
);
// Service keys (Settings › Integrations › Chat app): a trusted program (the Tahafi chat app) sends confirmed chat orders
// and reads their status (domain/auth/service-keys.ts). OWNER-only; the key is in the create response once, never again.
const createServiceKeySchema = z.object({ name: z.string().trim().min(1).max(80) }).strict();
settingsRouter.get(
  "/service-keys", requireAdmin, requirePermission("settings.manage"),
  asyncHandler(async (_req, res) => {
    res.json({ serviceKeys: await listServiceKeys() });
  }),
);
settingsRouter.post(
  "/service-keys", requireAdmin, requirePermission("settings.manage"), validate(createServiceKeySchema),
  asyncHandler(async (req, res) => {
    const created = await createServiceKey(req.body.name, req.admin!.adminId);
    res.locals.auditHandled = true;
    recordAudit({ adminId: req.admin!.adminId, action: "settings.service_key_create", entityType: "settings", entityId: created.serviceKey.id, ipAddress: req.ip ?? null, metadata: { name: created.serviceKey.name, prefix: created.serviceKey.prefix } });
    res.status(201).json(created);
  }),
);
settingsRouter.post(
  "/service-keys/:id/revoke", requireAdmin, requirePermission("settings.manage"),
  asyncHandler(async (req, res) => {
    const revoked = await revokeServiceKey(req.params.id!);
    res.locals.auditHandled = true;
    recordAudit({ adminId: req.admin!.adminId, action: "settings.service_key_revoke", entityType: "settings", entityId: revoked.id, ipAddress: req.ip ?? null });
    res.json({ serviceKey: revoked });
  }),
);
// Connect WhatsApp (Social Inbox): finishes Meta's Embedded Signup and saves the number, token and account id.
settingsRouter.post(
  "/integrations/whatsapp/connect", requireAdmin, requirePermission("settings.manage"), validate(whatsAppConnectSchema),
  asyncHandler(async (req, res) => {
    const { phoneNumber, warnings } = await connectWhatsApp(req.body, req.admin?.adminId ?? null);
    res.locals.auditHandled = true;
    recordAudit({
      adminId: req.admin?.adminId ?? null,
      action: "settings.integrations_update",
      entityType: "settings",
      entityId: "integrations",
      ipAddress: req.ip ?? null,
      metadata: { keys: ["WHATSAPP_PHONE_NUMBER_ID", "WHATSAPP_ACCESS_TOKEN", "WHATSAPP_WABA_ID"], whatsappConnect: { coexistence: req.body.coexistence } },
    });
    res.json({ view: getIntegrationsView(), phoneNumber, warnings });
  }),
);
// Import past chats (Social Inbox): queues a background copy of recent Messenger / Instagram conversations.
settingsRouter.post(
  "/integrations/meta/import-history", requireAdmin, requirePermission("settings.manage"), validate(metaHistoryImportSchema),
  asyncHandler(async (req, res) => {
    await requestPastChatsImport(req.body.days);
    res.status(202).json({ queued: true });
  }),
);
// Messenger Page webhooks: (re)subscribes the app to every field the Inbox and the chat-ad Purchase need, and says
// which ones Meta now sends (missing = the app's own Webhooks settings in the Meta dashboard lack that field).
settingsRouter.post(
  "/integrations/meta/subscribe-page", requireAdmin, requirePermission("settings.manage"),
  asyncHandler(async (req, res) => {
    const pageId = env.metaInbox.pageId;
    const token = env.metaInbox.pageAccessToken;
    if (!pageId || !token) throw AppError.badRequest("Set the Facebook Page id and Page access token first");
    const fields = await subscribeAppToPage(pageId, token);
    res.locals.auditHandled = true;
    recordAudit({ adminId: req.admin?.adminId ?? null, action: "settings.integrations_update", entityType: "settings", entityId: "integrations", ipAddress: req.ip ?? null, metadata: { metaPageSubscribe: fields } });
    res.json({ fields, missing: PAGE_WEBHOOK_FIELDS.filter((f) => !fields.includes(f)) });
  }),
);
settingsRouter.post(
  "/integrations/webpush/generate-keys", requireAdmin, requirePermission("settings.manage"),
  asyncHandler(async (req, res) => {
    const keys = await generateWebPushKeys(req.admin?.adminId ?? null);
    res.locals.auditHandled = true;
    recordAudit({ adminId: req.admin?.adminId ?? null, action: "settings.integrations_update", entityType: "settings", entityId: "integrations", ipAddress: req.ip ?? null, metadata: { keys, generated: true } });
    res.json(getIntegrationsView());
  }),
);

// Delivery zones (Admin V2 DR-17) — what checkout charges per address; OWNER-only like the rest of store config.
settingsRouter.get(
  "/shipping-zones", requireAdmin, requirePermission("settings.manage"),
  asyncHandler(async (_req, res) => {
    res.json({ items: await listShippingZones() });
  }),
);
// ERP OS W4: approval policy (owner only, never on the public settings row) with its change history.
settingsRouter.get("/approval-policy", requireAdmin, requirePermission("settings.manage"), asyncHandler(async (_req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({ policy: await getApprovalPolicy() });
}));
settingsRouter.put("/approval-policy", requireAdmin, requirePermission("settings.manage"), validate(approvalPolicySchema), asyncHandler(async (req, res) => {
  res.json({ policy: await updateApprovalPolicy(req.body, { adminId: req.admin?.adminId ?? null }) });
}));
settingsRouter.get("/approval-policy/history", requireAdmin, requirePermission("settings.manage"), asyncHandler(async (req, res) => {
  res.set("Cache-Control", "no-store");
  const before = typeof req.query.before === "string" && req.query.before ? req.query.before : null;
  res.json(await listConfigRevisions("approval-policy", { limit: Number(req.query.limit) || undefined, before }));
}));
settingsRouter.post("/approval-policy/history/:id/restore", requireAdmin, requirePermission("settings.manage"), asyncHandler(async (req, res) => {
  res.json({ policy: await restoreApprovalPolicyRevision(req.params.id!, req.admin?.adminId ?? null) });
}));
// Zone history (ERP OS W2): every zone change with before/after, and putting one back. Registered before /:id routes.
settingsRouter.get(
  "/shipping-zones/history", requireAdmin, requirePermission("settings.manage"),
  asyncHandler(async (req, res) => {
    res.set("Cache-Control", "no-store");
    const before = typeof req.query.before === "string" && req.query.before ? req.query.before : null;
    res.json(await listConfigRevisions("shipping-zones", { limit: Number(req.query.limit) || undefined, before }));
  }),
);
settingsRouter.post(
  "/shipping-zones/history/:id/restore", requireAdmin, requirePermission("settings.manage"),
  asyncHandler(async (req, res) => {
    res.json(await restoreZoneRevision(req.params.id!, req.admin?.adminId ?? null));
  }),
);
settingsRouter.post(
  "/shipping-zones", requireAdmin, requirePermission("settings.manage"), validate(createShippingZoneSchema),
  asyncHandler(async (req, res) => {
    res.status(201).json(await createShippingZone(req.body, { adminId: req.admin?.adminId ?? null }));
  }),
);
settingsRouter.patch(
  "/shipping-zones/:id", requireAdmin, requirePermission("settings.manage"), validate(updateShippingZoneSchema),
  asyncHandler(async (req, res) => {
    res.json(await updateShippingZone(req.params.id!, req.body, { adminId: req.admin?.adminId ?? null }));
  }),
);
settingsRouter.delete(
  "/shipping-zones/:id", requireAdmin, requirePermission("settings.manage"),
  asyncHandler(async (req, res) => {
    await deleteShippingZone(req.params.id!, { adminId: req.admin?.adminId ?? null });
    res.status(204).send();
  }),
);
settingsRouter.post(
  "/upload-logo",
  requireAdmin,
  requirePermission("settings.manage"),
  imageUpload.single("image"),
  settingsController.uploadLogo,
);
settingsRouter.post(
  "/upload-favicon",
  requireAdmin,
  requirePermission("settings.manage"),
  imageUpload.single("image"),
  settingsController.uploadFavicon,
);
settingsRouter.post(
  "/upload-social-image",
  requireAdmin,
  requirePermission("settings.manage"),
  imageUpload.single("image"),
  settingsController.uploadSocialImage,
);
settingsRouter.post(
  "/upload-payment-methods-image",
  requireAdmin,
  requirePermission("settings.manage"),
  imageUpload.single("image"),
  settingsController.uploadPaymentMethodsImage,
);
