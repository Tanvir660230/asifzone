"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckSquare, Plus } from "lucide-react";
import { DetailSection } from "@/components/admin/orders/detail/detail-section";
import { Button } from "@/components/ui/button";
import { listTasks, taskKeys, type TaskSubjectType } from "@/lib/api/tasks";
import { QuickAddTask, TaskRow } from "./task-list";
import { UiText } from "@/components/ui/ui-text";

/**
 * Follow-ups on one record (an order or a customer): its open tasks, and a folded "Add" that remembers the record, so
 * the task links back here from My work. Quiet when there are none — the heading row and an Add button only.
 */
export function RecordTasks({ type, id, label }: { type: TaskSubjectType; id: string; label: string }) {
  const subject = { type, id };
  const query = useQuery({ queryKey: taskKeys.list("all", subject), queryFn: () => listTasks("all", subject) });
  const [adding, setAdding] = useState(false);
  const open = query.data?.open ?? [];

  return (
    <DetailSection
      title={open.length ? `Follow-ups (${open.length})` : "Follow-ups"}
      icon={CheckSquare}
      testId="record-tasks"
      actions={
        !adding && (
          <Button variant="ghost" size="sm" onClick={() => setAdding(true)}>
            <Plus className="h-4 w-4" aria-hidden />
            Add
          </Button>
        )
      }
    >
      {(adding || open.length > 0 || query.isError) && (
        <div className="space-y-2 px-4 py-1 sm:px-5">
          {query.isError && <p className="text-sm text-danger-fg"><UiText>Couldn&rsquo;t load the follow-ups.</UiText></p>}
          {open.length > 0 && (
            <ul className="divide-y divide-line">
              {open.map((t) => (
                <TaskRow key={t.id} task={t} showSubject={false} />
              ))}
            </ul>
          )}
          {adding && (
            <div className={open.length ? "border-t border-line pb-2 pt-3" : "py-2"}>
              <QuickAddTask subject={{ type, id, label }} placeholder="e.g. Call back after 4 pm" autoFocus />
              <Button variant="link" size="sm" className="mt-1 text-fg-muted" onClick={() => setAdding(false)}>
                Cancel
              </Button>
            </div>
          )}
        </div>
      )}
    </DetailSection>
  );
}
