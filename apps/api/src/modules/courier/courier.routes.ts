import { Router } from "express";
import {
  courierCodChangeSchema,
  courierHandoverResolveSchema,
  courierPickupSchema,
  courierPickupSettingsSchema,
  courierReturnRequestSchema,
} from "@clothing-brand/shared";
import { courierWebhookRateLimit } from "../../middlewares/rate-limit";
import { requireAdmin, requirePermission } from "../../middlewares/require-admin";
import { validate } from "../../middlewares/validate";
import { asyncHandler } from "../../lib/async-handler";
import { can } from "../../domain/auth/authorization";
import * as courierController from "./courier.controller";
import * as desk from "./courier-desk.service";

export const courierRouter = Router();

courierRouter.post("/steadfast/webhook", courierWebhookRateLimit, courierController.webhook);
courierRouter.get("/steadfast/balance", requireAdmin, requirePermission("courier.manage"), courierController.balance);

// Courier bridge (docs/COURIER_BRIDGE.md): the Courier desk and its asks.
courierRouter.get(
  "/desk",
  requireAdmin,
  requirePermission("orders.read"),
  asyncHandler(async (req, res) => {
    const d = await desk.courierDesk({ money: can(req.admin, "courier.manage") });
    res.json(d);
  }),
);
courierRouter.get(
  "/orders/:id/history",
  requireAdmin,
  requirePermission("orders.read"),
  asyncHandler(async (req, res) => res.json(await desk.parcelHistory(String(req.params.id), { fresh: req.query.fresh === "1" }))),
);
courierRouter.post(
  "/orders/:id/cod-change",
  requireAdmin,
  requirePermission("courier.manage"),
  validate(courierCodChangeSchema),
  asyncHandler(async (req, res) => res.json(await desk.requestCodChange(String(req.params.id), req.body, req.admin!.adminId))),
);
courierRouter.post(
  "/orders/:id/return-request",
  requireAdmin,
  requirePermission("courier.manage"),
  validate(courierReturnRequestSchema),
  asyncHandler(async (req, res) => res.json(await desk.requestCourierReturn(String(req.params.id), req.body.reason, req.admin!.adminId))),
);
courierRouter.post(
  "/pickup",
  requireAdmin,
  requirePermission("courier.manage"),
  validate(courierPickupSchema),
  asyncHandler(async (req, res) => res.json(await desk.requestPickup(req.body, req.admin!.adminId))),
);
courierRouter.put(
  "/pickup-settings",
  requireAdmin,
  requirePermission("settings.manage"),
  validate(courierPickupSettingsSchema),
  asyncHandler(async (req, res) => res.json(await desk.savePickupSettings(req.body))),
);
courierRouter.get(
  "/police-stations",
  requireAdmin,
  requirePermission("courier.manage"),
  asyncHandler(async (_req, res) => res.json({ districts: await desk.policeStations() })),
);
courierRouter.post(
  "/handover-parcels/:id/resolve",
  requireAdmin,
  requirePermission("parcels.scan"),
  validate(courierHandoverResolveSchema),
  asyncHandler(async (req, res) => res.json(await desk.resolveHandoverParcel(String(req.params.id), req.body.note, req.admin!.adminId))),
);
