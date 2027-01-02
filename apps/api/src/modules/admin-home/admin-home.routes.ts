import { Router } from "express";
import { requireAdmin, requirePermission, requireSelf } from "../../middlewares/require-admin";
import { asyncHandler } from "../../lib/async-handler";
import {
  createSavedViewSchema,
  listPreferencesParamsSchema,
  listPreferencesSchema,
  updateAdminLanguageSchema, updateHomeLayoutSchema,
  printPrefsParamsSchema,
  printPrefsQuerySchema,
  savePrintPrefsSchema,
  savedViewListQuerySchema,
  storePrintDefaultSchema,
  updateSavedViewSchema,
  usedPrintPrefsSchema,
  type PrintSurface,
} from "@clothing-brand/shared";
import { validate } from "../../middlewares/validate";
import { adminAttention } from "./attention.service";
import { saveAdminLanguage } from "./admin-language.service";
import { getHomeLayout, saveHomeLayout } from "./home-layout.service";
import { getListPreferences, updateListPreferences } from "./list-preferences.service";
import { getPrintPreferences, markPrintPreferencesUsed, savePrintPreferences, setStorePrintDefault } from "./print-preferences.service";
import { storeCapabilities } from "./store-capabilities.service";
import { capabilities } from "../../providers/registry";
import { createSavedView, deleteSavedView, listSavedViews, updateSavedView } from "./saved-views.service";

/** /api/v1/admin — composite reads for the Store Console shell (Blueprint V2 PERF-03). */
export const adminHomeRouter = Router();
adminHomeRouter.use(requireAdmin);

/** GET /api/v1/admin/attention — any signed-in admin; each section is filtered to that admin's own permissions. */
adminHomeRouter.get(
  "/attention", requireSelf,
  asyncHandler(async (req, res) => {
    res.json(await adminAttention(req.admin!));
  }),
);

/** GET /api/v1/admin/store-capabilities — what this store's own data says it does (Q-G): the menu shows Production only
 * where the store has production. `capabilities`: which SMS, courier and payment actions can work here, yes or no only, so
 * a person who may send SMS but not see system health is still offered it. Any signed-in admin; it reveals no record,
 * only whether such records exist. */
adminHomeRouter.get(
  "/store-capabilities", requireSelf,
  asyncHandler(async (_req, res) => {
    res.json({ ...(await storeCapabilities()), capabilities: capabilities() });
  }),
);

/** Saved list views (DR-18) — the caller's own plus the team's shared ones; any admin manages their own. */
adminHomeRouter.get(
  "/views", requireSelf, validate(savedViewListQuerySchema, "query"),
  asyncHandler(async (req, res) => {
    res.json({ items: await listSavedViews(req.admin!.adminId, String(req.query.list)) });
  }),
);
adminHomeRouter.post(
  "/views", requireSelf, validate(createSavedViewSchema),
  asyncHandler(async (req, res) => {
    res.status(201).json(await createSavedView(req.admin!.adminId, req.body));
  }),
);
adminHomeRouter.patch(
  "/views/:id", requireSelf, validate(updateSavedViewSchema),
  asyncHandler(async (req, res) => {
    res.json(await updateSavedView(req.admin!.adminId, req.params.id!, req.body));
  }),
);
adminHomeRouter.delete(
  "/views/:id", requireSelf,
  asyncHandler(async (req, res) => {
    await deleteSavedView(req.admin!.adminId, req.params.id!);
    res.status(204).send();
  }),
);

/** List display preferences (density, page size, hidden columns) — the caller's own; any admin manages their own. */
adminHomeRouter.get(
  "/list-preferences/:list", requireSelf, validate(listPreferencesParamsSchema, "params"),
  asyncHandler(async (req, res) => {
    res.json(await getListPreferences(req.admin!.adminId, req.params.list!));
  }),
);
adminHomeRouter.put(
  "/list-preferences/:list", requireSelf, validate(listPreferencesParamsSchema, "params"), validate(listPreferencesSchema),
  asyncHandler(async (req, res) => {
    res.json(await updateListPreferences(req.admin!.adminId, req.params.list!, req.body));
  }),
);

/** Home as this person arranged it (docs/HOME_LAYOUT.md) — the caller's own. */
adminHomeRouter.get(
  "/home-layout", requireSelf,
  asyncHandler(async (req, res) => {
    res.json({ layout: await getHomeLayout(req.admin!.adminId) });
  }),
);
adminHomeRouter.put(
  "/home-layout", requireSelf, validate(updateHomeLayoutSchema),
  asyncHandler(async (req, res) => {
    res.json({ layout: await saveHomeLayout(req.admin!.adminId, req.body.layout) });
  }),
);

/** The language of this person's own console (docs/ADMIN_LANGUAGE.md). */
adminHomeRouter.put(
  "/language", requireSelf, validate(updateAdminLanguageSchema),
  asyncHandler(async (req, res) => {
    res.json({ language: await saveAdminLanguage(req.admin!.adminId, req.body.language) });
  }),
);

/** Print settings (docs/superpowers/plans/2026-12-11-print-settings-sync.md) — the caller's own, per device; any admin
 * manages their own. The shop default is read by everyone and set only with settings.manage. */
adminHomeRouter.get(
  "/print-preferences/:surface", requireSelf, validate(printPrefsParamsSchema, "params"), validate(printPrefsQuerySchema, "query"),
  asyncHandler(async (req, res) => {
    const device = typeof req.query.device === "string" ? req.query.device : undefined;
    res.json(await getPrintPreferences(req.admin!.adminId, req.params.surface as PrintSurface, device));
  }),
);
adminHomeRouter.put(
  "/print-preferences/:surface", requireSelf, validate(printPrefsParamsSchema, "params"), validate(savePrintPrefsSchema),
  asyncHandler(async (req, res) => {
    res.json(await savePrintPreferences(req.admin!.adminId, req.params.surface as PrintSurface, req.body.device, req.body.prefs));
  }),
);
adminHomeRouter.post(
  "/print-preferences/:surface/used", requireSelf, validate(printPrefsParamsSchema, "params"), validate(usedPrintPrefsSchema),
  asyncHandler(async (req, res) => {
    res.json(await markPrintPreferencesUsed(req.admin!.adminId, req.params.surface as PrintSurface, req.body.prefs));
  }),
);
adminHomeRouter.put(
  "/print-defaults/:surface", requirePermission("settings.manage"), validate(printPrefsParamsSchema, "params"), validate(storePrintDefaultSchema),
  asyncHandler(async (req, res) => {
    res.json(await setStorePrintDefault(req.params.surface as PrintSurface, req.body.prefs));
  }),
);
