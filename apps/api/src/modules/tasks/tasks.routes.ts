import { ADMIN_ROLES } from "@clothing-brand/shared";
import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler";
import { requireAdmin, requireSelf } from "../../middlewares/require-admin";
import { validate } from "../../middlewares/validate";
import { completeTask, createTask, deleteTask, dueFor, listTasks, myDueCount, reopenTask, rescheduleTask, taskPeople, updateTask } from "./tasks.service";

/** My work: everyone signed in to the admin has tasks; whose they are is decided in the service. */
export const tasksRouter = Router();
// Self-service: every admin has their own work; who may see or delete what is decided in the service.
tasksRouter.use(requireAdmin, requireSelf);

const subjectType = z.enum(["ORDER", "CUSTOMER", "SUPPLIER"]);
const when = z.enum(["today", "tomorrow", "next_week"]);
const role = z.enum(ADMIN_ROLES);

const createSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    note: z.string().max(2000).nullable().optional(),
    dueAt: z.coerce.date().optional(),
    when: when.optional(),
    assigneeId: z.string().min(1).max(64).nullable().optional(),
    role: role.nullable().optional(),
    subjectType: subjectType.nullable().optional(),
    subjectId: z.string().min(1).max(64).nullable().optional(),
    subjectLabel: z.string().max(120).nullable().optional(),
  })
  .strict();

const updateSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    note: z.string().max(2000).nullable().optional(),
    dueAt: z.coerce.date().optional(),
    when: when.optional(),
    assigneeId: z.string().min(1).max(64).nullable().optional(),
    role: role.nullable().optional(),
  })
  .strict();

const listQuery = z.object({
  scope: z.enum(["mine", "all"]).default("mine"),
  subjectType: subjectType.optional(),
  subjectId: z.string().max(64).optional(),
  assigneeId: z.string().max(64).optional(),
});

tasksRouter.get(
  "/",
  asyncHandler(async (req, res) => res.json(await listTasks(listQuery.parse(req.query), req.admin!))),
);

tasksRouter.get(
  "/due-count",
  asyncHandler(async (req, res) => res.json({ count: await myDueCount(req.admin!) })),
);

tasksRouter.get("/people", asyncHandler(async (_req, res) => res.json(await taskPeople())));

tasksRouter.post(
  "/",
  validate(createSchema),
  asyncHandler(async (req, res) => {
    const { when: w, dueAt, ...rest } = req.body as z.infer<typeof createSchema>;
    res.status(201).json(await createTask({ ...rest, dueAt: dueAt ?? (await dueFor(w ?? "today")) }, req.admin!));
  }),
);

tasksRouter.patch(
  "/:id",
  validate(updateSchema),
  asyncHandler(async (req, res) => {
    const { when: w, ...rest } = req.body as z.infer<typeof updateSchema>;
    if (w) await rescheduleTask(req.params.id!, w, req.admin!);
    res.json(await updateTask(req.params.id!, rest, req.admin!));
  }),
);

tasksRouter.post("/:id/done", asyncHandler(async (req, res) => res.json(await completeTask(req.params.id!, req.admin!))));
tasksRouter.post("/:id/reopen", asyncHandler(async (req, res) => res.json(await reopenTask(req.params.id!, req.admin!))));
tasksRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    await deleteTask(req.params.id!, req.admin!);
    res.status(204).end();
  }),
);
