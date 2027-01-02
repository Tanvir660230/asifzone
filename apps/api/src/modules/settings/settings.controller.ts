import type { Request, Response } from "express";
import { asyncHandler } from "../../lib/async-handler";
import { processLogoImage, processFaviconImage, processPaymentMethodsImage, processSocialImage } from "../uploads/upload.service";
import * as settingsService from "./settings.service";
import { getAppIcon, isAppIconName } from "./app-icon";
import { loadTaxConfig, pricingConfigDrift } from "../../domain/pricing/pricing-config";
import { capabilities } from "../../providers/registry";
import { publicIntegrationIds } from "./integrations.service";
import { listConfigRevisions } from "../../domain/config/config-revisions";
import { recordAudit } from "../../lib/audit";

/** StoreSetting plus the one tax field that lives only in the TaxSetting authority (D10), plus (Phase 12 D-4) which online
 * gateways this deployment can actually use — booleans only — so checkout never offers a gateway that cannot work. The
 * store's own toggles (onlinePaymentEnabled / epsPaymentEnabled) are unchanged and still apply on top. */
async function withTaxConfig<T extends object>(settings: T) {
  return {
    ...settings,
    shippingTaxable: (await loadTaxConfig()).shippingTaxable,
    onlineGateways: capabilities().payments,
    // Pixel / sign-in / push ids saved in Settings › Integrations — the web app overlays them on its own environment.
    integrationIds: publicIntegrationIds(),
  };
}

export const get = asyncHandler(async (_req: Request, res: Response) => {
  res.json({ settings: await withTaxConfig(await settingsService.getSettings()) });
});

export const appIcon = asyncHandler(async (req: Request, res: Response) => {
  const name = req.params.name!;
  const { faviconUrl } = await settingsService.getSettings();
  const icon = isAppIconName(name) ? await getAppIcon(faviconUrl, name) : null;
  if (!icon) {
    res.status(404).json({ error: "No such icon" });
    return;
  }
  // Every link carries the favicon's own id (?v=), so a new favicon is a new address.
  res.set("Cache-Control", "public, max-age=86400").type("png").send(icon);
});

export const update = asyncHandler(async (req: Request, res: Response) => {
  res.json({ settings: await withTaxConfig(await settingsService.updateSettings(req.body, { adminId: req.admin?.adminId ?? null })) });
});

/** Settings › Change history: what was changed, by whom, newest first. */
export const history = asyncHandler(async (req: Request, res: Response) => {
  res.set("Cache-Control", "no-store");
  const limit = Number(req.query.limit) || undefined;
  const before = typeof req.query.before === "string" && req.query.before ? req.query.before : null;
  const page = await listConfigRevisions("store-settings", { limit, before });
  res.json({ ...page, notRestorable: [...settingsService.NOT_RESTORABLE_SETTINGS] });
});

/** Puts back the values one change replaced (a new change in the history; nothing is rewritten). */
export const restore = asyncHandler(async (req: Request, res: Response) => {
  const { settings, skipped } = await settingsService.restoreSettingsRevision(req.params.id!, req.admin?.adminId ?? null);
  res.locals.auditHandled = true;
  recordAudit({ adminId: req.admin?.adminId ?? null, action: "settings.restore", entityType: "settings", entityId: req.params.id!, ipAddress: req.ip ?? null, metadata: { revisionId: req.params.id, skipped } });
  res.json({ settings: await withTaxConfig(settings), skipped });
});

export const pricingDrift = asyncHandler(async (_req: Request, res: Response) => {
  res.json({ drift: await pricingConfigDrift() });
});

export const uploadLogo = asyncHandler(async (req: Request, res: Response) => {
  if (!req.file) {
    res.status(400).json({ error: "No image file provided" });
    return;
  }
  const url = await processLogoImage(req.file.buffer);
  res.status(201).json({ url });
});

export const uploadFavicon = asyncHandler(async (req: Request, res: Response) => {
  if (!req.file) {
    res.status(400).json({ error: "No image file provided" });
    return;
  }
  const url = await processFaviconImage(req.file.buffer);
  res.status(201).json({ url });
});

export const uploadSocialImage = asyncHandler(async (req: Request, res: Response) => {
  if (!req.file) {
    res.status(400).json({ error: "No image file provided" });
    return;
  }
  const url = await processSocialImage(req.file.buffer);
  res.status(201).json({ url });
});

export const uploadPaymentMethodsImage = asyncHandler(async (req: Request, res: Response) => {
  if (!req.file) {
    res.status(400).json({ error: "No image file provided" });
    return;
  }
  const url = await processPaymentMethodsImage(req.file.buffer);
  res.status(201).json({ url });
});
