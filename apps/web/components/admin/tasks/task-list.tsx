"use client";

import Link from "next/link";
import { dueBucket, dueLabel } from "@/lib/task-due";
import { useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Check, MoreHorizontal, Plus, RotateCcw, Trash2, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { SegmentedControl } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { ApiError } from "@/lib/api-client";
import { getCurrentAdmin } from "@/lib/auth";
import {
  completeTask,
  createTask,
  deleteTask,
  getTaskPeople,
  reopenTask,
  taskKeys,
  taskSubjectHref,
  updateTask,
  type NewTask,
  type TaskList,
  type TaskWhen,
  type WorkTask,
} from "@/lib/api/tasks";
import { cn } from "@/lib/utils";
import { useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

/**
 * My work's building blocks (ERP redesign 2026-12-17): a task row with a one-tap Done, a quick-add line, and the
 * grouping (Late / Today / Coming up). Used by /admin/tasks and the "Follow-ups" card on an order or a customer.
 */

const errorText = (e: unknown) => (e instanceof ApiError ? e.message : "Couldn't save — check your connection and try again.");

/** Everything that changes a task refreshes every task list and the menu badge. */
export function useTaskActions() {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: taskKeys.all });
  const onError = (e: unknown) => toast.error(errorText(e));
  // Done and Undo show at once (the row moves before the server answers); a failure puts every list back as it was.
  const flip = async (id: string, toDone: boolean) => {
    await qc.cancelQueries({ queryKey: taskKeys.all });
    const before = qc.getQueriesData<unknown>({ queryKey: taskKeys.all });
    qc.setQueriesData<unknown>({ queryKey: taskKeys.all }, (data: unknown) => {
      const list = data as TaskList | undefined;
      if (!list || !Array.isArray(list.open) || !Array.isArray(list.done)) return data;
      const from = toDone ? list.open : list.done;
      const task = from.find((t) => t.id === id);
      if (!task) return data;
      const moved = { ...task, doneAt: toDone ? new Date().toISOString() : null };
      return toDone
        ? { ...list, open: list.open.filter((t) => t.id !== id), done: [moved, ...list.done] }
        : { ...list, done: list.done.filter((t) => t.id !== id), open: [...list.open, moved] };
    });
    return { before };
  };
  const rollback = (e: unknown, _id: string, context: { before: [readonly unknown[], unknown][] } | undefined) => {
    context?.before.forEach(([key, data]) => qc.setQueryData(key, data));
    onError(e);
  };
  const done = useMutation({
    mutationFn: completeTask,
    onMutate: (id: string) => flip(id, true),
    onSuccess: (t) => toast.success("Done", { action: { label: "Undo", onClick: () => reopen.mutate(t.id) } }),
    onError: rollback,
    onSettled: refresh,
  });
  const reopen = useMutation({ mutationFn: reopenTask, onMutate: (id: string) => flip(id, false), onError: rollback, onSettled: refresh });
  const move = useMutation({
    mutationFn: ({ id, when }: { id: string; when: TaskWhen }) => updateTask(id, { when }),
    onSuccess: refresh,
    onError,
  });
  const remove = useMutation({
    mutationFn: deleteTask,
    onSuccess: () => {
      void refresh();
      toast.success("Task deleted");
    },
    onError,
  });
  const create = useMutation({ mutationFn: (input: NewTask) => createTask(input), onSuccess: refresh, onError });
  return { done, reopen, move, remove, create };
}

export function TaskRow({ task, showSubject = true }: { task: WorkTask; showSubject?: boolean }) {
  const t = useUiWords();
  const { done, reopen, move, remove } = useTaskActions();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLButtonElement>(null);
  const isDone = Boolean(task.doneAt);
  const bucket = dueBucket(task.dueAt);
  const href = showSubject ? taskSubjectHref(task) : null;

  return (
    <li className="flex items-start gap-3 py-3" data-testid="task-row">
      <button
        type="button"
        onClick={() => (isDone ? reopen.mutate(task.id) : done.mutate(task.id))}
        aria-label={fill(isDone ? t('Mark "{task}" not done') : t('Mark "{task}" done'), { task: task.title })}
        className="ui-tap-min -m-2 flex shrink-0 items-center justify-center p-2"
      >
        <span
          className={cn(
            "flex h-6 w-6 items-center justify-center rounded-full border-2 transition-colors duration-fast",
            isDone ? "border-success-600 bg-success-600 text-white" : "border-line-strong hover:border-accent",
          )}
        >
          {isDone && <Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden />}
        </span>
      </button>
      <div className="min-w-0 flex-1">
        <p className={cn("text-sm font-medium text-fg", isDone && "text-fg-muted line-through")}>{task.title}</p>
        {task.note && <p className="mt-0.5 text-sm text-fg-muted">{task.note}</p>}
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-muted">
          {!isDone && (
            <span className={cn("inline-flex items-center gap-1", bucket === "late" && "font-medium text-danger-fg")}>
              <CalendarClock className="h-3.5 w-3.5" aria-hidden />
              {dueLabel(task.dueAt)}
            </span>
          )}
          {href && task.subjectLabel && (
            <Link href={href} className="font-medium text-fg underline-offset-4 hover:underline">
              {task.subjectLabel}
            </Link>
          )}
          <span className="inline-flex items-center gap-1">
            <UserRound className="h-3.5 w-3.5" aria-hidden />
            {task.assignee?.name ?? (task.role ? fill(t("Any {role}"), { role: t(task.role.charAt(0) + task.role.slice(1).toLowerCase().replace(/_/g, " ")).toLowerCase() }) : t("Anyone"))}
          </span>
        </p>
      </div>
      <Button ref={menuRef} variant="ghost" size="icon-sm" aria-label={fill(t('More for "{task}"'), { task: task.title })} onClick={() => setMenuOpen((v) => !v)}>
        <MoreHorizontal className="h-4 w-4" aria-hidden />
      </Button>
      <DropdownMenu
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        anchorRef={menuRef}
        label="Task actions"
        items={[
          ...(isDone
            ? [{ label: "Not done yet", icon: RotateCcw, onClick: () => reopen.mutate(task.id) }]
            : [
                ...(bucket !== "today" ? [{ label: "Move to today", icon: CalendarClock, onClick: () => move.mutate({ id: task.id, when: "today" }) }] : []),
                { label: "Move to tomorrow", icon: CalendarClock, onClick: () => move.mutate({ id: task.id, when: "tomorrow" }) },
                { label: "Move to next week", icon: CalendarClock, onClick: () => move.mutate({ id: task.id, when: "next_week" }) },
              ]),
          { label: "Delete", icon: Trash2, destructive: true, onClick: () => remove.mutate(task.id) },
        ]}
      />
    </li>
  );
}

const WHEN_OPTIONS = [
  { value: "today" as const, label: "Today" },
  { value: "tomorrow" as const, label: "Tomorrow" },
  { value: "next_week" as const, label: "Next week" },
];

/** One line to add a follow-up: what, when, who. On a record it carries the record along. */
export function QuickAddTask({
  subject,
  placeholder = "Add a task — e.g. Call Rahim about the size",
  autoFocus,
}: {
  subject?: { type: NewTask["subjectType"]; id: string; label: string };
  placeholder?: string;
  autoFocus?: boolean;
}) {
  const t = useUiWords();
  const { create } = useTaskActions();
  const people = useQuery({ queryKey: taskKeys.people, queryFn: getTaskPeople, staleTime: 5 * 60_000 });
  const [title, setTitle] = useState("");
  const [when, setWhen] = useState<TaskWhen>("today");
  const me = useQuery({ queryKey: ["current-admin"], queryFn: getCurrentAdmin, staleTime: 5 * 60_000 });
  // "me" until changed: a task you add is yours unless you give it to someone (or to anyone on the team).
  const [assigneeId, setAssigneeId] = useState<string>("me");

  function submit(e: FormEvent) {
    e.preventDefault();
    const text = title.trim();
    if (!text) return;
    create.mutate(
      {
        title: text,
        when,
        assigneeId: assigneeId === "me" ? (me.data?.admin.id ?? null) : assigneeId || null,
        ...(subject ? { subjectType: subject.type, subjectId: subject.id, subjectLabel: subject.label } : {}),
      },
      {
        onSuccess: () => {
          setTitle("");
          toast.success(when === "today" ? "Added for today" : when === "tomorrow" ? "Added for tomorrow" : "Added for next week");
        },
      },
    );
  }

  return (
    <form onSubmit={submit} className="space-y-2" aria-label={t("Add a task")}>
      <Input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder={placeholder}
        aria-label={t("What needs doing")}
        maxLength={200}
        autoFocus={autoFocus}
        leading={<Plus className="h-4 w-4" aria-hidden />}
      />
      <div className="flex flex-wrap items-center gap-2">
        <SegmentedControl options={WHEN_OPTIONS} value={when} onChange={setWhen} aria-label={t("When")} />
        <Select value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)} aria-label={t("Whose task")} className="h-8 w-auto min-w-[9rem] text-sm">
          <option value="me">{t("Me")}</option>
          <option value="">{t("Anyone on the team")}</option>
          {people.data?.filter((p) => p.id !== me.data?.admin.id).map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
        <Button type="submit" size="sm" loading={create.isPending} disabled={!title.trim()} className="ml-auto">
          Add
        </Button>
      </div>
    </form>
  );
}
