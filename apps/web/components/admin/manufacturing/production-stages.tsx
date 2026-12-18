"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Settings2 } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { RecordSection } from "@/components/admin/patterns/record-page";
import { getErrorMessage } from "@/lib/api-client";
import * as mfg from "@/lib/api/manufacturing";
import type { StageProgress } from "@/lib/api/manufacturing";
import { formatBookDate } from "@/lib/format";
import { DISPLAY_LOCALE } from "@clothing-brand/shared";

const num = (n: number) => n.toLocaleString(DISPLAY_LOCALE);

/**
 * ERP OS W5 P2: where the pieces of a run are — not started, at each stage (Cutting → Sewing → Finishing), delivered.
 * Progress only: stock moves at delivery, with QC there. A wrong count is fixed with a minus, never by editing history.
 */
export function ProductionStages({ orderId, can }: { orderId: string; can: (c: string) => boolean }) {
  const queryClient = useQueryClient();
  const q = useQuery({ queryKey: mfg.stageKeys.progress(orderId), queryFn: () => mfg.getStageProgress(orderId) });
  const [moving, setMoving] = useState<{ index: number } | null>(null);
  const [editing, setEditing] = useState(false);
  const p = q.data;
  const active = p?.stages.filter((s) => s.isActive) ?? [];

  return (
    <RecordSection
      title="Progress"
      description="Where the pieces are before delivery. Stock changes only when pieces are delivered."
      action={can("manufacturing.approve") && <Button size="sm" variant="ghost" onClick={() => setEditing(true)} data-testid="edit-stages"><Settings2 className="h-4 w-4" aria-hidden="true" /> Stages</Button>}
      data-testid="production-stages"
    >
      {q.isLoading && <Skeleton className="h-40 w-full" />}
      {q.isError && <Alert variant="danger" title="Progress couldn't be loaded" action={<Button size="sm" variant="outline" onClick={() => q.refetch()}>Retry</Button>}>{getErrorMessage(q.error, "")}</Alert>}
      {p && (
        <Card className="overflow-hidden p-0">
          {p.stages.length === 0 ? (
            <p className="px-4 py-5 text-sm text-fg-muted">No stages yet. {can("manufacturing.approve") ? "Add Cutting, Sewing and Finishing under Stages." : "Ask the owner to add them."}</p>
          ) : (
            <ul>
              <Row label="Not started" count={p.notStarted} muted />
              {p.stages.map((s) => {
                const i = active.findIndex((a) => a.id === s.id);
                return (
                  <Row
                    key={s.id}
                    label={s.isActive ? s.name : `${s.name} (switched off)`}
                    count={s.atStage}
                    detail={`${num(s.reached)} reached`}
                    action={p.canMove && i >= 0 && can("manufacturing.manage") ? <Button size="sm" variant="outline" onClick={() => setMoving({ index: i })} data-testid={`stage-move-${i}`}><ArrowRight className="h-4 w-4" aria-hidden="true" /> Move here</Button> : undefined}
                  />
                );
              })}
              <Row label="Delivered" count={p.deliveredUnits} muted />
            </ul>
          )}
          {!p.canMove && p.stages.length > 0 && <p className="border-t border-line-subtle px-4 py-3 text-sm text-fg-muted">Approve the plan to record progress.</p>}
        </Card>
      )}
      {p && p.moves.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer py-1 text-fg-muted hover:text-fg">Progress history ({num(p.moves.length)})</summary>
          <ul className="mt-1 divide-y divide-line-subtle">
            {p.moves.map((m) => (
              <li key={m.id} className="flex flex-wrap justify-between gap-x-3 py-2">
                <span className="text-fg"><span className="tabular-nums">{m.quantity > 0 ? "+" : "−"}{num(Math.abs(m.quantity))}</span> {m.stageName}{m.note && <span className="text-fg-muted"> · {m.note}</span>}</span>
                <span className="text-fg-muted">{m.actorLabel ?? "—"} · {formatBookDate(m.createdAt.slice(0, 10))}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {moving && p && (
        <MoveModal
          orderId={orderId}
          progress={p}
          index={moving.index}
          onClose={() => setMoving(null)}
          onDone={(next) => { queryClient.setQueryData(mfg.stageKeys.progress(orderId), next); setMoving(null); }}
        />
      )}
      {editing && <StagesModal onClose={() => { setEditing(false); void queryClient.invalidateQueries({ queryKey: mfg.stageKeys.progress(orderId) }); }} />}
    </RecordSection>
  );
}

function Row({ label, count, detail, action, muted }: { label: string; count: number; detail?: string; action?: React.ReactNode; muted?: boolean }) {
  return (
    <li className="flex items-center gap-3 border-t border-line-subtle px-4 py-3 first:border-t-0" data-testid="stage-row">
      <span className="min-w-0 flex-1">
        <span className={muted ? "block text-sm text-fg-muted" : "block text-base font-medium text-fg"}>{label}</span>
        {detail && <span className="block text-xs text-fg-muted">{detail}</span>}
      </span>
      <span className="text-lg font-semibold tabular-nums text-fg" data-testid="stage-count">{num(count)}</span>
      {action && <span className="shrink-0">{action}</span>}
    </li>
  );
}

function MoveModal({ orderId, progress, index, onClose, onDone }: { orderId: string; progress: StageProgress; index: number; onClose: () => void; onDone: (p: StageProgress) => void }) {
  const active = progress.stages.filter((s) => s.isActive);
  const stage = active[index]!;
  const from = index === 0 ? "Not started" : active[index - 1]!.name;
  const available = (index === 0 ? progress.plannedUnits : active[index - 1]!.reached) - stage.reached;
  const [qty, setQty] = useState(available > 0 ? String(available) : "");
  const [note, setNote] = useState("");
  const n = Number(qty.replace(/[^\d-]/g, ""));
  const valid = qty.trim() !== "" && Number.isInteger(n) && n !== 0;
  const move = useMutation({
    mutationFn: () => mfg.moveToStage(orderId, { stageId: stage.id, quantity: n, note: note.trim() || null }),
    onSuccess: (p) => { toast.success(n > 0 ? `${num(n)} moved to ${stage.name}` : `${stage.name} corrected`); onDone(p); },
    onError: (err) => toast.error(getErrorMessage(err, "Couldn't record it")),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={`Move to ${stage.name}`}
      description={`From ${from}: ${num(Math.max(0, available))} can move.`}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={move.isPending} disabled={!valid} onClick={() => move.mutate()} data-testid="stage-move-save">Save</Button></>}
    >
      <div className="space-y-4">
        <Field htmlFor="stage-qty" label="Pieces" hint="A wrong count? Type a minus to take it back, e.g. -2.">
          <Input id="stage-qty" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} data-testid="stage-qty" />
        </Field>
        <Field htmlFor="stage-note" label="Note"><Input id="stage-note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="Optional" /></Field>
      </div>
    </Modal>
  );
}

/** The owner's list of stages: rename, add, switch off (never delete — their history stays). */
function StagesModal({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient();
  const q = useQuery({ queryKey: mfg.stageKeys.list(), queryFn: mfg.listStages });
  const [name, setName] = useState("");
  const refresh = () => void queryClient.invalidateQueries({ queryKey: mfg.stageKeys.list() });
  const add = useMutation({ mutationFn: () => mfg.createStage(name.trim()), onSuccess: () => { setName(""); refresh(); }, onError: (e) => toast.error(getErrorMessage(e, "Couldn't add it")) });
  const update = useMutation({ mutationFn: (v: { id: string; body: Parameters<typeof mfg.updateStage>[1] }) => mfg.updateStage(v.id, v.body), onSuccess: refresh, onError: (e) => toast.error(getErrorMessage(e, "Couldn't save it")) });
  const stages = q.data?.stages ?? [];
  return (
    <Modal open onClose={onClose} title="Stages" description="The steps every piece goes through, in order. Switching one off keeps its history." footer={<Button onClick={onClose}>Done</Button>}>
      <div className="space-y-4">
        {q.isLoading && <Skeleton className="h-24 w-full" />}
        {q.isError && <Alert variant="danger" title="Stages couldn't be loaded" />}
        <ul className="divide-y divide-line-subtle">
          {stages.map((s, i) => (
            <li key={s.id} className="flex items-center gap-2 py-2">
              <Input aria-label={`Stage ${i + 1} name`} defaultValue={s.name} onBlur={(e) => { const v = e.target.value.trim(); if (v.length >= 2 && v !== s.name) update.mutate({ id: s.id, body: { name: v } }); }} />
              <Button size="sm" variant="ghost" aria-label={`Move ${s.name} up`} disabled={i === 0 || update.isPending} onClick={() => { const prev = stages[i - 1]!; update.mutate({ id: s.id, body: { sortOrder: prev.sortOrder } }); update.mutate({ id: prev.id, body: { sortOrder: s.sortOrder === prev.sortOrder ? s.sortOrder + 1 : s.sortOrder } }); }}>↑</Button>
              <Switch aria-label={`${s.name} on`} checked={s.isActive} onChange={(on) => update.mutate({ id: s.id, body: { isActive: on } })} />
            </li>
          ))}
        </ul>
        <div className="flex gap-2">
          <Input aria-label="New stage" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Embroidery" />
          <Button variant="outline" disabled={name.trim().length < 2} loading={add.isPending} onClick={() => add.mutate()}>Add</Button>
        </div>
      </div>
    </Modal>
  );
}
