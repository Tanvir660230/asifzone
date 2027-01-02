import { Router } from "express";
import { conversationListQuerySchema, conversationReplySchema, updateConversationSchema, type ConversationListQuery } from "@clothing-brand/shared";
import { requireAdmin, requirePermission } from "../../middlewares/require-admin";
import { validate } from "../../middlewares/validate";
import { asyncHandler } from "../../lib/async-handler";
import { readyAnswers } from "../social-inbox/answers/saved-answers.service";
import { listTemplates } from "../social-inbox/templates.service";
import { z } from "zod";
import { chatConversion, deleteConversation, discardDraft, getConversation, listConversations, replyToConversation, updateConversation } from "./inbox.service";

/** /api/v1/admin/conversations — Messages › Inbox (R2). Reading and triage: content.manage (as the contact form was);
 * replying to a customer: customers.message. */
export const inboxRouter = Router();
inboxRouter.use(requireAdmin);

inboxRouter.get(
  "/", requirePermission("content.manage"), validate(conversationListQuerySchema, "query"),
  asyncHandler(async (req, res) => {
    res.json(await listConversations(req.query as unknown as ConversationListQuery, req.admin!.adminId));
  }),
);
// The WhatsApp account's approved templates the composer can fill (replies after the 24-hour window).
inboxRouter.get(
  "/whatsapp-templates", requirePermission("customers.message"),
  asyncHandler(async (_req, res) => {
    res.json({ templates: await listTemplates() });
  }),
);
// Chats → orders, per channel, for the Inbox's summary line (before "/:id").
inboxRouter.get(
  "/conversion", requirePermission("content.manage"), validate(z.object({ days: z.coerce.number().int().min(1).max(365).default(30) }), "query"),
  asyncHandler(async (req, res) => {
    res.json(await chatConversion(Number((req.query as { days?: number }).days ?? 30)));
  }),
);
inboxRouter.get(
  "/:id", requirePermission("content.manage"),
  asyncHandler(async (req, res) => {
    res.json(await getConversation(req.params.id!));
  }),
);
/** The saved answers, filled in for this customer, to put in a reply. */
inboxRouter.get(
  "/:id/answers", requirePermission("customers.message"),
  asyncHandler(async (req, res) => {
    res.json({ answers: await readyAnswers(req.params.id!) });
  }),
);

inboxRouter.patch(
  "/:id", requirePermission("content.manage"), validate(updateConversationSchema),
  asyncHandler(async (req, res) => {
    res.json(await updateConversation(req.params.id!, req.body, req.admin!.adminId));
  }),
);
inboxRouter.delete(
  "/:id", requirePermission("content.manage"),
  asyncHandler(async (req, res) => {
    await deleteConversation(req.params.id!);
    res.status(204).send();
  }),
);
inboxRouter.delete(
  "/:id/draft", requirePermission("customers.message"),
  asyncHandler(async (req, res) => {
    await discardDraft(req.params.id!);
    res.status(204).send();
  }),
);
inboxRouter.post(
  "/:id/replies", requirePermission("customers.message"), validate(conversationReplySchema),
  asyncHandler(async (req, res) => {
    res.status(201).json(await replyToConversation(req.params.id!, req.body, req.admin!.adminId));
  }),
);
