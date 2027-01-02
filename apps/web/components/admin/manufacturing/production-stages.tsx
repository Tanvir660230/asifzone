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
import { Select } from "@/components/ui/select";
import { Table, TableCell, TableContainer, TableHead, TableHeaderCell, TableRow } from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { RecordSection } from "@/components/admin/patterns/record-page";
import { getErrorMessage } from "@/lib/api-client";
import * as mfg from "@/lib/api/manufacturing";
import type { StageProgress } from "@/lib/api/manufacturing";
import { formatBookDate } from "@/lib/format";
import { DISPLAY_LOCALE } from "@clothing-brand/shared";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

const num = (n: number) => n.toLocaleString(DISPLAY_LOCALE);

/**
 * ERP OS W5 P2: where the pieces of a run are — not started, at each stage (Cutting → Sewing → Finishing), delivered.
 * Progress only: stock moves at delivery, with QC there. A wrong count is fixed with a minus, never by editing history.
 */
export function ProductionStages({ orderId, can }: { orderId: string; can: (c: string) => boolean }) {
  const say = useUiWords();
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
      {q.isError && <Alert variant="danger" loadFailed title="Progress couldn't be loaded" action={<Button size="sm" variant="outline" onClick={() => q.refetch()}>Retry</Button>}>{getErrorMessage(q.error, "")}</Alert>}
      {p && (
        <Card className="overflow-hidden p-0">
          {p.stages.length === 0 ? (
            <p className="px-4 py-5 text-sm text-fg-muted">{say(can("manufacturing.approve") ? "No stages yet. Add Cutting, Sewing and Finishing under Stages." : "No stages yet. Ask the owner to add them.")}</p>
          ) : (
            <ul>
              <Row label={say("Not started")} count={p.notStarted} muted />
              {p.stages.map((s) => {
                const i = active.findIndex((a) => a.id === s.id);
                return (
                  <Row
                    key={s.id}
                    label={s.isActive ? s.name : fill(say("{name} (switched off)"), { name: s.name })}
                    count={s.atStage}
                    detail={say(`${num(s.reached)} reached`)}
                    action={p.canMove && i >= 0 && can("manufacturing.manage") ? <Button size="sm" variant="outline" onClick={() => setMoving({ index: i })} data-testid={`stage-move-${i}`}><ArrowRight className="h-4 w-4" aria-hidden="true" /> Move here</Button> : undefined}
                  />
                );
              })}
              <Row label={say("Delivered")} count={p.deliveredUnits} muted />
            </ul>
          )}
          {!p.canMove && p.stages.length > 0 && <p className="border-t border-line-subtle px-4 py-3 text-sm text-fg-muted"><UiText>Approve the plan to record progress.</UiText></p>}
        </Card>
      )}
      {p && p.bySize && p.stages.length > 0 && <SizeGrid progress={p} />}
      {p && p.moves.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer py-1 text-fg-muted hover:text-fg"><UiText>Progress history ({num(p.moves.length)})</UiText></summary>
          <ul className="mt-1 divide-y divide-line-subtle">
            {p.moves.map((m) => (
              <li key={m.id} className="flex flex-wrap justify-between gap-x-3 py-2">
                <span className="text-fg"><span className="tabular-nums">{m.quantity > 0 ? "+" : "−"}{num(Math.abs(m.quantity))}</span>{m.lineLabel && <span className="font-medium"> {m.lineLabel}</span>} {m.stageName}{m.note && <span className="text-fg-muted"> · {m.note}</span>}</span>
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

/** Per size, once any move names one: rows are sizes, columns the stages, each cell the pieces there now. */
function SizeGrid({ progress }: { progress: StageProgress }) {
  const cols = progress.stages;
  return (
    <div className="space-y-2" data-testid="stage-size-grid">
      <h3 className="ui-group-label"><UiText>By size</UiText></h3>
      <TableContainer>
        <Table>
          <TableHead>
            <tr>
              <TableHeaderCell>Size</TableHeaderCell>
              <TableHeaderCell align="right">Not started</TableHeaderCell>
              {cols.map((s) => <TableHeaderCell key={s.id} align="right">{s.name}</TableHeaderCell>)}
              <TableHeaderCell align="right">Delivered</TableHeaderCell>
            </tr>
          </TableHead>
          <tbody>
            {progress.lines.map((l) => (
              <TableRow key={l.id} data-testid="stage-size-row">
                <TableCell className="whitespace-nowrap font-medium text-fg">{l.label} <span className="font-normal text-fg-muted">· {num(l.plannedUnits)}</span></TableCell>
                <TableCell align="right" className="text-fg-muted">{num(l.notStarted)}</TableCell>
                {cols.map((s) => {
                  const at = l.stages.find((x) => x.id === s.id)?.atStage ?? 0;
                  return <TableCell key={s.id} align="right" className={at ? "font-semibold text-fg" : "text-fg-subtle"}>{num(at)}</TableCell>;
                })}
                <TableCell align="right" className="text-fg-muted">{num(l.deliveredUnits)}</TableCell>
              </TableRow>
            ))}
          </tbody>
        </Table>
      </TableContainer>
      {progress.wholeRunMoves > 0 && <p className="text-xs text-fg-muted"><UiText>Some moves were saved for the whole run, without a size; they count in the totals above, not here.</UiText></p>}
    </div>
  );
}

function MoveModal({ orderId, progress, index, onClose, onDone }: { orderId: string; progress: StageProgress; index: number; onClose: () => void; onDone: (p: StageProgress) => void }) {
  const say = useUiWords();
  const active = progress.stages.filter((s) => s.isActive);
  const stage = active[index]!;
  const from = index === 0 ? say("Not started") : active[index - 1]!.name;
  // Per size (optional): a run of several sizes can count each size on its own; "All sizes" counts the run as one.
  const [lineId, setLineId] = useState(progress.bySize && progress.lines.length > 1 ? progress.lines[0]!.id : "");
  const line = progress.lines.find((l) => l.id === lineId) ?? null;
  const reachedIn = (stageId: string) => (line ? (line.stages.find((x) => x.id === stageId)?.reached ?? 0) : (progress.stages.find((x) => x.id === stageId)?.reached ?? 0));
  const available = (index === 0 ? (line ? line.plannedUnits : progress.plannedUnits) : reachedIn(active[index - 1]!.id)) - reachedIn(stage.id);
  const [qty, setQty] = useState(available > 0 ? String(available) : "");
  const [note, setNote] = useState("");
  const n = Number(qty.replace(/[^\d-]/g, ""));
  const valid = qty.trim() !== "" && Number.isInteger(n) && n !== 0;
  const move = useMutation({
    mutationFn: () => mfg.moveToStage(orderId, { stageId: stage.id, quantity: n, note: note.trim() || null, lineId: line?.id ?? null }),
    onSuccess: (p) => { toast.success(n > 0 ? fill(say("{pieces} moved to {stage}"), { pieces: `${num(n)}${line ? ` ${line.label}` : ""}`, stage: stage.name }) : fill(say("{stage} corrected"), { stage: stage.name })); onDone(p); },
    onError: (err) => toast.error(getErrorMessage(err, "Couldn't record it")),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={fill(say("Move to {stage}"), { stage: stage.name })}
      description={line ? fill(say("From {stage}: {count} of size {size} can move."), { stage: from, count: num(Math.max(0, available)), size: line.label }) : fill(say("From {stage}: {count} can move."), { stage: from, count: num(Math.max(0, available)) })}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={move.isPending} disabled={!valid} onClick={() => move.mutate()} data-testid="stage-move-save">Save</Button></>}
    >
      <div className="space-y-4">
        {progress.lines.length > 1 && (
          <Field htmlFor="stage-size" label="Size" hint={line ? undefined : "Or pick a size to count each size on its own."}>
            <Select
              id="stage-size"
              value={lineId}
              onChange={(e) => {
                const id = e.target.value;
                setLineId(id);
                const l = progress.lines.find((x) => x.id === id) ?? null;
                const of = (sid: string) => (l ? (l.stages.find((x) => x.id === sid)?.reached ?? 0) : (progress.stages.find((x) => x.id === sid)?.reached ?? 0));
                const can = (index === 0 ? (l ? l.plannedUnits : progress.plannedUnits) : of(active[index - 1]!.id)) - of(stage.id);
                setQty(can > 0 ? String(can) : "");
              }}
              data-testid="stage-size"
            >
              <option value=""><UiText>All sizes</UiText></option>
              {progress.lines.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
            </Select>
          </Field>
        )}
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
  const say = useUiWords();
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
              <Input aria-label={say(`Stage ${i + 1} name`)} defaultValue={s.name} onBlur={(e) => { const v = e.target.value.trim(); if (v.length >= 2 && v !== s.name) update.mutate({ id: s.id, body: { name: v } }); }} />
              <Button size="sm" variant="ghost" aria-label={fill(say("Move {name} up"), { name: s.name })} disabled={i === 0 || update.isPending} onClick={() => { const prev = stages[i - 1]!; update.mutate({ id: s.id, body: { sortOrder: prev.sortOrder } }); update.mutate({ id: prev.id, body: { sortOrder: s.sortOrder === prev.sortOrder ? s.sortOrder + 1 : s.sortOrder } }); }}>↑</Button>
              <Switch aria-label={fill(say("{name} on"), { name: s.name })} checked={s.isActive} onChange={(on) => update.mutate({ id: s.id, body: { isActive: on } })} />
            </li>
          ))}
        </ul>
        <div className="flex gap-2">
          <Input aria-label={say("New stage")} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Embroidery" />
          <Button variant="outline" disabled={name.trim().length < 2} loading={add.isPending} onClick={() => add.mutate()}>Add</Button>
        </div>
      </div>
    </Modal>
  );
}
