import { apiFetch } from "../api-client";

/** My work (apps/api/src/modules/tasks): follow-ups with an owner and a due day, on a record or on nothing. */
/** PRODUCT and LEAD are put there by a rule (docs/RULES.md). */
export type TaskSubjectType = "ORDER" | "CUSTOMER" | "SUPPLIER" | "PRODUCT" | "LEAD";
export type TaskWhen = "today" | "tomorrow" | "next_week";

export interface WorkTask {
  id: string;
  title: string;
  note: string | null;
  dueAt: string;
  assigneeId: string | null;
  role: string | null;
  subjectType: TaskSubjectType | null;
  subjectId: string | null;
  subjectLabel: string | null;
  doneAt: string | null;
  doneById: string | null;
  createdById: string;
  createdAt: string;
  assignee: { id: string; name: string } | null;
  createdBy: { id: string; name: string };
}

export interface TaskList {
  open: WorkTask[];
  done: WorkTask[];
  dueNow: number;
}

export interface TaskPerson {
  id: string;
  name: string;
  role: string;
}

export interface NewTask {
  title: string;
  note?: string | null;
  when?: TaskWhen;
  dueAt?: string;
  assigneeId?: string | null;
  subjectType?: TaskSubjectType | null;
  subjectId?: string | null;
  subjectLabel?: string | null;
}

export const taskKeys = {
  all: ["tasks"] as const,
  list: (scope: "mine" | "all", subject?: { type: TaskSubjectType; id: string }) =>
    ["tasks", scope, subject?.type ?? null, subject?.id ?? null] as const,
  dueCount: ["tasks", "due-count"] as const,
  people: ["tasks", "people"] as const,
};

export function listTasks(scope: "mine" | "all", subject?: { type: TaskSubjectType; id: string }) {
  const q = new URLSearchParams({ scope });
  if (subject) {
    q.set("subjectType", subject.type);
    q.set("subjectId", subject.id);
  }
  return apiFetch<TaskList>(`/api/tasks?${q.toString()}`);
}

export const getTaskDueCount = () => apiFetch<{ count: number }>("/api/tasks/due-count");
export const getTaskPeople = () => apiFetch<TaskPerson[]>("/api/tasks/people");
export const createTask = (input: NewTask) => apiFetch<WorkTask>("/api/tasks", { method: "POST", body: input });
export const updateTask = (id: string, patch: { title?: string; note?: string | null; when?: TaskWhen; assigneeId?: string | null }) =>
  apiFetch<WorkTask>(`/api/tasks/${id}`, { method: "PATCH", body: patch });
export const completeTask = (id: string) => apiFetch<WorkTask>(`/api/tasks/${id}/done`, { method: "POST" });
export const reopenTask = (id: string) => apiFetch<WorkTask>(`/api/tasks/${id}/reopen`, { method: "POST" });
export const deleteTask = (id: string) => apiFetch<void>(`/api/tasks/${id}`, { method: "DELETE" });

/** Where a task's record lives in the admin. */
export function taskSubjectHref(t: Pick<WorkTask, "subjectType" | "subjectId" | "subjectLabel">): string | null {
  if (!t.subjectType || !t.subjectId) return null;
  if (t.subjectType === "ORDER") return `/admin/orders/${t.subjectId}`;
  if (t.subjectType === "CUSTOMER") return `/admin/customers/${t.subjectId}`;
  // Stock is found by the product's name, as somebody would search it.
  if (t.subjectType === "PRODUCT") return `/admin/stock?q=${encodeURIComponent(t.subjectLabel ?? "")}`;
  if (t.subjectType === "LEAD") return `/admin/orders/incomplete?open=${t.subjectId}`;
  return `/admin/finance/payables/${t.subjectId}`;
}
