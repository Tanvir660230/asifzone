import type { Request, Response } from "express";
import { asyncHandler } from "../../lib/async-handler";
import * as smsSettingsService from "./sms-settings.service";
import { listConfigRevisions } from "../../domain/config/config-revisions";

export const get = asyncHandler(async (_req: Request, res: Response) => {
  res.json({ settings: await smsSettingsService.getSmsSettings() });
});

export const update = asyncHandler(async (req: Request, res: Response) => {
  res.json({ settings: await smsSettingsService.updateSmsSettings(req.body, { adminId: req.admin?.adminId ?? null }) });
});

/** SMS › Change history: what was changed, by whom, newest first (ERP OS W2). */
export const history = asyncHandler(async (req: Request, res: Response) => {
  res.set("Cache-Control", "no-store");
  const before = typeof req.query.before === "string" && req.query.before ? req.query.before : null;
  res.json(await listConfigRevisions("sms-settings", { limit: Number(req.query.limit) || undefined, before }));
});

export const restore = asyncHandler(async (req: Request, res: Response) => {
  res.json({ settings: await smsSettingsService.restoreSmsSettingsRevision(req.params.id!, req.admin?.adminId ?? null) });
});
