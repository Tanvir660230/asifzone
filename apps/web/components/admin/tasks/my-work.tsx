"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2 } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { Card } from "@/components/ui/card";
import { EmptyState, ErrorState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { SegmentedControl } from "@/components/ui/tabs";
import { getCurrentAdmin } from "@/lib/auth";
import { listTasks, taskKeys, type WorkTask } from "@/lib/api/tasks";
import { QuickAddTask, TaskRow } from "./task-list";
import { dueBucket, type DueBucket } from "@/lib/task-due";
import { UiText, useUiWords } from "@/components/ui/ui-text";

/**
 * My work (/admin/tasks): every follow-up with your name — or your role — on it. Late first, then today, then what's
 * coming; done ones fold away at the bottom. The owner and managers can switch to everyone's.
 */
const GROUPS: Array<{ id: DueBucket; title: string }> = [
  { id: "late", title: "Late" },
  { id: "today", title: "Today" },
  { id: "soon", title: "Coming up" },
];

export function MyWork() {
  const t = useUiWords();
  const me = useQuery({ queryKey: ["current-admin"], queryFn: getCurrentAdmin, staleTime: 5 * 60_000 });
  const admin = me.data?.admin;
  // Whoever decides on escalated calls (owner, manager) oversees the team's work too — the API enforces the same.
  const canSeeAll = Boolean(admin?.permissions.includes("orders.escalations"));
  const [scope, setScope] = useState<"mine" | "all">("mine");
  const effective = canSeeAll ? scope : "mine";
  const list = useQuery({ queryKey: taskKeys.list(effective), queryFn: () => listTasks(effective), enabled: Boolean(admin) });

  const grouped = useMemo(() => {
    const by: Record<DueBucket, WorkTask[]> = { late: [], today: [], soon: [] };
    for (const t of list.data?.open ?? []) by[dueBucket(t.dueAt)].push(t);
    return by;
  }, [list.data]);

  const openCount = list.data?.open.length ?? 0;
  const lateCount = grouped.late.length;
  const summary = list.data
    ? openCount === 0
      ? "Nothing waiting"
      : [lateCount > 0 ? `${lateCount} late` : null, `${grouped.today.length} today`, `${grouped.soon.length} coming up`].filter(Boolean).join(" · ")
    : undefined;

  return (
    <div className="space-y-5">
      <PageHeader
        title="My work"
        description={summary ?? "Follow-ups with your name on them"}
        descriptionOnPhone
        action={
          canSeeAll ? (
            <SegmentedControl
              options={[
                { value: "mine" as const, label: "Mine" },
                { value: "all" as const, label: "Everyone" },
              ]}
              value={scope}
              onChange={setScope}
              aria-label={t("Whose tasks")}
            />
          ) : undefined
        }
      />

      <Card className="p-4 sm:p-5">
        <QuickAddTask />
      </Card>

      {list.isError ? (
        <ErrorState onRetry={() => void list.refetch()} />
      ) : !list.data ? (
        <div className="space-y-3" aria-busy="true" aria-label={t("Loading tasks")}>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-16 w-full rounded-xl" />
          ))}
        </div>
      ) : openCount === 0 ? (
        <EmptyState
          icon={CheckCircle2}
          variant="bordered"
          title="All clear"
          description="Nothing is waiting on you. Add a follow-up above, or from an order or a customer, and it shows here on its day."
          testId="tasks-empty"
        />
      ) : (
        <div className="space-y-4">
          {GROUPS.filter((g) => grouped[g.id].length > 0).map((g) => (
            <section key={g.id} aria-labelledby={`tasks-${g.id}`}>
              <h2 id={`tasks-${g.id}`} className="ui-subheading mb-1 flex items-baseline gap-2 px-1">
                <span className={g.id === "late" ? "text-danger-fg" : undefined}><UiText>{g.title}</UiText></span>
                <span className="text-xs font-normal tabular-nums text-fg-muted">{grouped[g.id].length}</span>
              </h2>
              <Card className="px-4 sm:px-5">
                <ul className="divide-y divide-line">
                  {grouped[g.id].map((t) => (
                    <TaskRow key={t.id} task={t} />
                  ))}
                </ul>
              </Card>
            </section>
          ))}
        </div>
      )}

      {list.data && list.data.done.length > 0 && (
        <details className="group">
          <summary className="ui-tap-min flex cursor-pointer items-center gap-2 px-1 text-sm font-medium text-fg-muted hover:text-fg">
            <UiText>Done recently</UiText> <span className="text-xs tabular-nums">{list.data.done.length}</span>
          </summary>
          <Card className="mt-1 px-4 sm:px-5">
            <ul className="divide-y divide-line">
              {list.data.done.map((t) => (
                <TaskRow key={t.id} task={t} />
              ))}
            </ul>
          </Card>
        </details>
      )}
    </div>
  );
}
