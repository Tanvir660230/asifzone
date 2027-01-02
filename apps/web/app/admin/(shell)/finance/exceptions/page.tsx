"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { HScrollShadow } from "@/components/ui/h-scroll-shadow";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { Table, TableCell, TableHead, TableHeaderCell, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import { EmptyState } from "@/components/admin/empty-state";
import { ModuleTabs } from "@/components/admin/module-tabs";
import { ListPage } from "@/components/admin/patterns/list-page";
import { useCapabilities } from "@/hooks/use-capability";
import { getErrorMessage } from "@/lib/api-client";
import * as financeApi from "@/lib/api/finance";
import type { FinanceException } from "@/lib/api/finance";
import { formatPrice, formatStoreDate } from "@/lib/format";
import { groupStockExceptions, type ExceptionGroup } from "@/lib/finance/exception-groups";
import { PermissionState } from "@/components/admin/permission-state";
import { UiText, useUiWords } from "@/components/ui/ui-text";

const KIND_LABEL: Record<string, string> = {
  MISSING_COST: "Missing cost",
  ORDER_TOTAL_MISMATCH: "Order totals don't add up",
  UNVALUED_STOCK_RECEIPT: "Stock received, no value",
  UNVALUED_STOCK_WRITE_OFF: "Stock removed, no value",
  UNSUPPORTED_CREDIT_ENTRY: "Store credit with no meaning",
  UNMATCHED_SETTLEMENT_LINE: "Settlement line, no order",
  ENGINE_MISMATCH: "Differs from the dashboard engine",
};
const ESTIMABLE = new Set(["MISSING_COST", "UNVALUED_STOCK_WRITE_OFF"]);

/** Finance exceptions (docs/FINANCE_PHASE_3.md §6): what the books won't guess about. A missing cost is acknowledged (it
 * stays missing) or — only under the APPROVED_ESTIMATES policy — resolved with an approved estimate, labelled ESTIMATED. */
/** The three cost policies (owner decisions Q3 = A, Q-D) — what each means for a sale with no recorded cost. */
const POLICY: Record<financeApi.CostPolicy, { label: string; detail: string; reason: string }> = {
  KNOWN_ONLY: { label: "Known costs only", detail: "A sale without a cost books no cost and stays here until someone resolves it.", reason: "Owner books known costs only" },
  APPROVED_ESTIMATES: { label: "Approved estimates", detail: "A person may approve an estimate for each missing cost; it is booked labelled ESTIMATED.", reason: "Owner allows approved estimates" },
  AUTO_ESTIMATE: { label: "Automatic estimates", detail: "A missing cost is booked at the book average, recipe, last purchase or catalog cost — labelled ESTIMATED and listed for you to confirm.", reason: "Owner allows automatic labelled estimates" },
};

export default function FinanceExceptionsPage() {
  const say = useUiWords();
  const { can, ready } = useCapabilities();
  const queryClient = useQueryClient();
  const allowed = can("finance.view");
  const [status, setStatus] = useState("OPEN");
  const [kind, setKind] = useState("");
  const list = useQuery({ queryKey: [...financeApi.financeKeys.all, "exceptions", status, kind], queryFn: () => financeApi.listExceptions({ status: status || undefined, kind: kind || undefined, pageSize: 200 }), enabled: allowed });
  const business = useQuery({ queryKey: [...financeApi.financeKeys.all, "business"], queryFn: financeApi.getBusiness, enabled: allowed });
  const [acting, setActing] = useState<{ e: FinanceException; mode: "ack" | "estimate" } | null>(null);
  // A whole supplier lot or count day, acknowledged together (each still gets its own audit row).
  const [batch, setBatch] = useState<ExceptionGroup | null>(null);
  const [note, setNote] = useState("");
  const [unitCost, setUnitCost] = useState("");
  const refresh = () => void queryClient.invalidateQueries({ queryKey: financeApi.financeKeys.all });

  const act = useMutation({
    mutationFn: async () => {
      if (!acting) return;
      if (acting.mode === "ack") await financeApi.acknowledgeException(acting.e.id, note.trim());
      else await financeApi.approveEstimate(acting.e.id, Number(unitCost), note.trim());
    },
    onSuccess: () => {
      refresh();
      toast.success(acting?.mode === "ack" ? "Acknowledged — it stays missing; no cost is booked" : "Estimate approved and posted (labelled ESTIMATED)");
      setActing(null);
    },
    onError: (err) => toast.error(getErrorMessage(err, "Couldn't resolve the exception")),
  });
  const ackBatch = useMutation({
    mutationFn: () => financeApi.acknowledgeExceptions(batch!.ids, note.trim()),
    onSuccess: (r) => {
      refresh();
      toast.success(say(r.skipped.length ? `${r.acknowledged} acknowledged — no value is booked (${r.skipped.length} were already handled)` : `${r.acknowledged} acknowledged — no value is booked`));
      setBatch(null);
    },
    onError: (err) => toast.error(getErrorMessage(err, "Couldn't acknowledge these")),
  });
  const groups = groupStockExceptions(list.data?.exceptions ?? []);
  const policy = useMutation({
    mutationFn: (next: financeApi.CostPolicy) => financeApi.setCostPolicy(next, POLICY[next].reason),
    onSuccess: () => { refresh(); toast.success("Cost policy changed"); },
    onError: (err) => toast.error(getErrorMessage(err, "Couldn't change the policy")),
  });
  // Owner alert for stock gains booked as income (5210) at or above this value (inventory recovery F-e).
  const [gainLimit, setGainLimit] = useState<string | null>(null);
  const currentLimit = business.data ? String(Number(business.data.inventoryGainAlertThreshold)) : "";
  const gainLimitValue = gainLimit ?? currentLimit;
  const gainLimitOk = /^\d+(\.\d{1,2})?$/.test(gainLimitValue.trim());
  const saveGainLimit = useMutation({
    mutationFn: () => financeApi.updateBusiness({ inventoryGainAlertThreshold: Number(gainLimitValue), reason: "Owner set the stock gain alert threshold" }),
    onSuccess: () => { refresh(); setGainLimit(null); toast.success("Alert threshold saved"); },
    onError: (err) => toast.error(getErrorMessage(err, "Couldn't save the threshold")),
  });

  if (ready && !allowed) {
    return (
      <div>
        <ModuleTabs />
        <PermissionState icon={AlertTriangle} page="this finance page" />
      </div>
    );
  }
  const current = business.data?.costPolicy ?? "KNOWN_ONLY";
  // a person may approve an estimate under either estimate policy (an automatic one only fills the ones it can)
  const estimates = current !== "KNOWN_ONLY";
  return (
    <ListPage title="Missing costs & exceptions" description="Accounting problems the books won't guess about — each names its source record. Missing costs are never invented." className="space-y-6 max-sm:space-y-4">
      <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="min-w-0 text-sm text-fg">
          <p><UiText>Cost policy:</UiText> <span className="font-semibold"><UiText>{POLICY[current].label}</UiText></span></p>
          <p className="text-xs text-fg-muted"><UiText>{POLICY[current].detail}</UiText></p>
        </div>
        {can("finance.configure") && (
          <Select aria-label={say("Cost policy")} className="w-full sm:w-64" value={current} disabled={policy.isPending} onChange={(e) => policy.mutate(e.target.value as financeApi.CostPolicy)} data-testid="cost-policy">
            {(Object.keys(POLICY) as financeApi.CostPolicy[]).map((p) => <option key={p} value={p}>{say(POLICY[p].label)}</option>)}
          </Select>
        )}
      </Card>
      {can("finance.configure") && business.data && (
        <Card className="p-4">
          <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); if (gainLimitOk) saveGainLimit.mutate(); }}>
            <Field
              htmlFor="gain-alert-threshold"
              label="Alert me when a stock gain is worth"
              hint="Stock booked as income (5210) with no purchase or fill behind it — such as manual restocks made before 24 Oct 2026 — raises an owner alert when one entry is worth this much or more. New counts never book income."
              error={!gainLimitOk ? "Enter an amount, e.g. 1000" : undefined}
              className="min-w-0 flex-1"
            >
              <Input id="gain-alert-threshold" inputMode="decimal" className="tabular-nums sm:max-w-40" value={gainLimitValue} onChange={(e) => setGainLimit(e.target.value)} data-testid="gain-alert-threshold" />
            </Field>
            <Button type="submit" size="sm" variant="outline" loading={saveGainLimit.isPending} disabled={!gainLimitOk || gainLimitValue === currentLimit}>Save</Button>
          </form>
        </Card>
      )}
      <div className="flex flex-wrap gap-3">
        <Select aria-label={say("Status")} value={status} onChange={(e) => setStatus(e.target.value)} className="w-44">
          <option value="OPEN"><UiText>To decide</UiText></option>
          <option value="ACKNOWLEDGED"><UiText>Acknowledged</UiText></option>
          <option value="RESOLVED"><UiText>Resolved</UiText></option>
          <option value=""><UiText>All</UiText></option>
        </Select>
        <Select aria-label={say("Kind")} value={kind} onChange={(e) => setKind(e.target.value)} className="w-64">
          <option value=""><UiText>Every kind</UiText></option>
          {Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{say(l)}</option>)}
        </Select>
      </div>
      {can("finance.reconcile") && groups.length > 0 && (
        <Card className="p-0" data-testid="exception-groups">
          <div className="border-b border-line-subtle px-4 py-3">
            <h2 className="text-sm font-semibold text-fg"><UiText>Same lot or same count day</UiText></h2>
            <p className="text-xs text-fg-muted">
              <UiText>Stock that came in or went out together. Where a supplier bill already carries the cost, or a count day was checked, acknowledge the whole group at once. Nothing is booked.</UiText>
            </p>
          </div>
          <ul className="divide-y divide-line-subtle">
            {groups.map((g) => (
              <li key={g.key} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3" data-testid="exception-group">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-fg" title={g.label}>{g.label}</p>
                  <p className="text-xs tabular-nums text-fg-muted">
                    <UiText>{KIND_LABEL[g.kind] ?? g.kind} · {g.ids.length} items · {g.units > 0 ? "+" : ""}{g.units} pcs · {formatStoreDate(g.first)}{g.first.slice(0, 10) !== g.last.slice(0, 10) ? ` – ${formatStoreDate(g.last)}` : ""}</UiText>
                  </p>
                </div>
                <Button size="sm" variant="outline" onClick={() => { setNote(""); setBatch(g); }}>Acknowledge {g.ids.length}</Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {list.data && list.data.total > list.data.exceptions.length && (
        <p className="text-xs text-fg-muted tabular-nums"><UiText>Showing {list.data.exceptions.length} of {list.data.total}. Acknowledge a group and the rest appear.</UiText></p>
      )}
      <Card className="overflow-hidden p-0">
        <HScrollShadow>
          <Table>
            <TableHead>
              <tr>
                <TableHeaderCell>Kind</TableHeaderCell>
                <TableHeaderCell>What</TableHeaderCell>
                <TableHeaderCell>Order</TableHeaderCell>
                <TableHeaderCell align="right">Amount</TableHeaderCell>
                <TableHeaderCell>Status</TableHeaderCell>
                <TableHeaderCell />
              </tr>
            </TableHead>
            <tbody>
              {list.data?.exceptions.map((e) => (
                <TableRow key={e.id} data-testid="exception-row">
                  <TableCell><Badge variant={e.kind === "MISSING_COST" ? "warning" : "neutral"}><UiText>{KIND_LABEL[e.kind] ?? e.kind}</UiText></Badge></TableCell>
                  <TableCell className="max-w-md">{e.title}{e.resolutionNote && <span className="block text-xs text-fg-muted">{e.resolutionNote}</span>}</TableCell>
                  <TableCell>{e.orderNumber ?? "—"}</TableCell>
                  <TableCell align="right" className="tabular-nums">{e.amount === null ? "—" : formatPrice(e.amount)}</TableCell>
                  <TableCell><Badge variant={e.status === "OPEN" ? "warning" : "success"}><UiText>{e.status === "OPEN" ? "to decide" : e.status === "ACKNOWLEDGED" ? "acknowledged" : "resolved"}</UiText></Badge></TableCell>
                  <TableCell align="right">
                    {e.status !== "RESOLVED" && (
                      <span className="flex flex-wrap justify-end gap-1">
                        {e.status === "OPEN" && can("finance.reconcile") && <Button size="sm" variant="ghost" onClick={() => { setNote(""); setActing({ e, mode: "ack" }); }}>Acknowledge</Button>}
                        {ESTIMABLE.has(e.kind) && can("finance.post") && (
                          <Button size="sm" variant="outline" disabled={!estimates} title={estimates ? undefined : "The cost policy books known costs only"} onClick={() => { setNote(""); setUnitCost(String((e.details as { suggestedUnitCost?: number }).suggestedUnitCost ? ((e.details as { suggestedUnitCost: number }).suggestedUnitCost / 100) : "")); setActing({ e, mode: "estimate" }); }}>
                            Approve estimate
                          </Button>
                        )}
                      </span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </tbody>
          </Table>
        </HScrollShadow>
        {list.data?.exceptions.length === 0 && <EmptyState icon={AlertTriangle} title="No exceptions here" />}
      </Card>

      {batch && (
        <Modal
          open
          onClose={() => setBatch(null)}
          title={say(`Acknowledge ${batch.ids.length} together`)}
          description={batch.label}
          widthClassName="max-w-lg"
          footer={
            <>
              <Button variant="outline" onClick={() => setBatch(null)}>Cancel</Button>
              <Button loading={ackBatch.isPending} disabled={note.trim().length < 3} onClick={() => ackBatch.mutate()} data-testid="confirm-exception-group">
                Acknowledge {batch.ids.length}
              </Button>
            </>
          }
        >
          <div className="space-y-4">
            <p className="text-sm text-fg-muted">
              <UiText>Each one is marked acknowledged with your note and stays in the record. No cost or value is booked, and the stock itself does not change.</UiText>
            </p>
            <Field htmlFor="ex-batch-note" label="Why these stay as they are" hint="For example: covered by the YG bill for this lot." required>
              <Textarea id="ex-batch-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
            </Field>
          </div>
        </Modal>
      )}

      {acting && (
        <Modal
          open
          onClose={() => setActing(null)}
          title={acting.mode === "ack" ? "Acknowledge" : "Approve an estimated cost"}
          description={acting.e.title}
          widthClassName="max-w-lg"
          footer={
            <>
              <Button variant="outline" onClick={() => setActing(null)}>Cancel</Button>
              <Button loading={act.isPending} disabled={note.trim().length < 3 || (acting.mode === "estimate" && !(Number(unitCost) > 0))} onClick={() => act.mutate()} data-testid="confirm-exception">
                {acting.mode === "ack" ? "Acknowledge" : "Approve and post"}
              </Button>
            </>
          }
        >
          <div className="space-y-4">
            {acting.mode === "estimate" && (
              <>
                <Alert variant="warning" title="An estimate, not a recorded cost"><UiText>It is booked labelled ESTIMATED and reported apart from the dashboard&apos;s cost. The suggestion is the catalog&apos;s current cost price.</UiText></Alert>
                <Field htmlFor="ex-unit" label="Estimated cost per unit" required>
                  <Input id="ex-unit" inputMode="decimal" value={unitCost} onChange={(e) => setUnitCost(e.target.value)} />
                </Field>
              </>
            )}
            <Field htmlFor="ex-note" label={acting.mode === "ack" ? "Why it stays as it is" : "Where the estimate comes from"} required>
              <Textarea id="ex-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
            </Field>
          </div>
        </Modal>
      )}
    </ListPage>
  );
}
