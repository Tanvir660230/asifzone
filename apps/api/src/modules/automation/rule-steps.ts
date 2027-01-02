/** The two steps every kind of rule can take: a task in My work, and the bell. */
import { permissionsForAdmin } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { PERMISSION_FIELDS } from "../../domain/auth/authorization";
import { AppError } from "../../lib/app-error";
import { createTask, dueFor, type TaskSubjectType } from "../tasks/tasks.service";
import type { RuleAction } from "./automation.rules";

export interface StepRule {
  id: string;
  name: string;
  createdById: string;
}
export interface StepSubject {
  type: TaskSubjectType;
  id: string;
  label: string;
  link: string;
  /** What to know beside the rule's own words: which sizes, how many left. */
  note?: string;
}

/** Made as the rule's author would make it, on the record, so it lists there and in My work. */
export async function addRuleTask(action: Extract<RuleAction, { type: "task" }>, rule: StepRule, subject: StepSubject): Promise<string> {
  const author = await prisma.adminUser.findUnique({ where: { id: rule.createdById }, select: { id: true, ...PERMISSION_FIELDS } });
  if (!author) throw AppError.badRequest("the rule's author is gone");
  const t = await createTask(
    {
      title: action.title,
      note: [subject.note, `Rule: ${rule.name}`].filter(Boolean).join("\n"),
      dueAt: await dueFor(action.due),
      assigneeId: action.assigneeId ?? null,
      role: action.assigneeId ? null : (action.role ?? null),
      subjectType: subject.type,
      subjectId: subject.id,
      subjectLabel: subject.label,
    },
    { adminId: author.id, role: author.role, permissions: permissionsForAdmin(author) },
  );
  return `Task: ${t.title}${t.assignee ? ` (for ${t.assignee.name})` : ""}`;
}

export async function ringRuleBell(action: Extract<RuleAction, { type: "alert" }>, rule: StepRule, subject: StepSubject): Promise<string> {
  await prisma.notification.create({
    data: { type: "automation", title: `${action.title} · ${subject.label}`, body: [subject.note, `Rule: ${rule.name}`].filter(Boolean).join(" · "), link: subject.link },
  });
  return `Alert: ${action.title}`;
}
