import { Router } from "express";
import { asyncHandler } from "../../lib/async-handler";
import { courierWebhookRateLimit } from "../../middlewares/rate-limit";
import { handleVoiceHook, type VoiceHookPayload } from "./auto-confirm-call.service";

/** Public: IP Call BD's report on an automatic confirmation call. The signed token in the path is the key. */
export const voiceHookRouter = Router();

voiceHookRouter.post("/:token", courierWebhookRateLimit, asyncHandler(async (req, res) => {
  const body = (req.body && typeof req.body === "object" ? req.body : {}) as VoiceHookPayload;
  const { outcome } = await handleVoiceHook(String(req.params.token), body);
  res.json({ ok: true, outcome });
}));
