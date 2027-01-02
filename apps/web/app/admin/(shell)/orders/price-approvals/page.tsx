"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgePercent, Check, X } from "lucide-react";
import { approvalPolicySchema, priceCutPolicyOn } from "@clothing-brand/shared";
import { ChangeHistory } from "@/components/admin/settings/change-history";
import { FormSection } from "@/components/admin/form-section";
import { ListPage } from "@/components/admin/patterns/list-page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, ErrorState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SegmentedControl } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { useCapability } from "@/hooks/use-capability";
import { describeApiError } from "@/lib/api-client";
import * as api from "@/lib/api/price-approvals";
import { formatPrice, formatStoreDateTime, storeCurrencySymbol } from "@/lib/format";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

const STATUS_LABEL: Record<api.PriceApproval["status"], string> = { PENDING: "Waiting", APPROVED: "Approved", REJECTED: "Not approved", WITHDRAWN: "Replaced" };
const STATUS_BADGE = { PENDING: "warning", APPROVED: "success", REJECTED: "danger", WITHDRAWN: "neutral" } as const;

/**
 * Orders › Price approvals (ERP OS W4): staff price cuts over the owner's limit wait here, oldest first. Approving puts the
 * new price on the order through the normal Adjust price (so a booked or paid order still refuses); not approving leaves
 * the price. The owner sets the limit below; with no limit set, nothing ever waits.
 */
export default function PriceApprovalsPage() {
  const say = useUiWords();
  const canDecide = useCapability("orders.approvePriceCut");
  const canSetRule = useCapability("settings.manage");
  const [tab, setTab] = useState<"pending" | "decided">("pending");
  const list = useQuery({ queryKey: api.priceApprovalKeys.list(tab), queryFn: () => api.listPriceApprovals(tab), enabled: canDecide });

  if (!canDecide) {
    return (
      <ListPage title="Price approvals">
        <EmptyState icon={BadgePercent} title="Only the owner or a manager decides price cuts" description="Ask them to open this page." />
      </ListPage>
    );
  }

  return (
    <ListPage
      title="Price approvals"
      description="Price cuts bigger than your limit wait here. The order keeps its price until you approve."
      className="max-w-2xl"
    >
      <div className="space-y-6 max-sm:space-y-4">
        <SegmentedControl
          aria-label={say("Which requests")}
          value={tab}
          onChange={setTab}
          options={[
            { value: "pending", label: list.data && tab === "pending" ? `Waiting · ${list.data.pending}` : "Waiting" },
            { value: "decided", label: "Decided" },
          ]}
        />
        {list.isError ? (
          <ErrorState description="The requests didn't load." onRetry={() => void list.refetch()} />
        ) : list.isLoading ? (
          <div className="h-40 animate-pulse rounded-2xl bg-accent/[0.04]" aria-busy="true" aria-label={say("Loading")} />
        ) : !list.data?.items.length ? (
          <EmptyState
            icon={BadgePercent}
            variant="bordered"
            title={tab === "pending" ? "Nothing waiting" : "No decisions yet"}
            description={tab === "pending" ? "When staff cut a price past your limit, it waits here for your OK." : "Approved and not-approved price cuts show here."}
          />
        ) : (
          <ul className="space-y-3" data-testid="price-approval-list">
            {list.data.items.map((a) => <ApprovalCard key={a.id} a={a} />)}
          </ul>
        )}

        {canSetRule && <PolicyCard />}
      </div>
    </ListPage>
  );
}

function ApprovalCard({ a }: { a: api.PriceApproval }) {
  const say = useUiWords();
  const queryClient = useQueryClient();
  const [note, setNote] = useState("");
  const decide = useMutation({
    mutationFn: (decision: "approve" | "reject") => api.decidePriceApproval(a.id, decision, note.trim() || null),
    onSuccess: (_r, decision) => {
      void queryClient.invalidateQueries({ queryKey: api.priceApprovalKeys.all });
      void queryClient.invalidateQueries({ queryKey: ["orders"] });
      toast.success(decision === "approve" ? fill(say("{order}: new price on the order"), { order: a.orderNumber }) : fill(say("{order}: price stays"), { order: a.orderNumber }));
    },
    onError: (err) => toast.error(describeApiError(err, "Couldn't save the decision")),
  });
  const pending = a.status === "PENDING";
  return (
    <li>
      <Card className="space-y-3 p-4" data-testid="price-approval-item">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <Link href={`/admin/orders/${a.orderId}`} className="font-medium text-fg underline-offset-4 hover:underline">
              {a.customerName ?? say("Order")} <span className="font-mono text-xs font-normal text-fg-muted">{a.orderNumber}</span>
            </Link>
            <p className="text-xs text-fg-muted">
              {a.requestedBy ? `${fill(say("Asked by {name}"), { name: a.requestedBy })} · ` : ""}{formatStoreDateTime(a.createdAt)}
            </p>
          </div>
          <Badge variant={STATUS_BADGE[a.status]} className="shrink-0"><UiText>{STATUS_LABEL[a.status]}</UiText></Badge>
        </div>
        <div>
          <p className="text-xl font-semibold tabular-nums text-fg">
            <UiText>{formatPrice(Math.abs(a.requestedAdjustment))} off</UiText>
            {a.cutPercent !== null && <span className="ml-1.5 text-sm font-normal text-fg-muted"><UiText>{a.cutPercent}% of the items</UiText></span>}
          </p>
          <p className="text-sm tabular-nums text-fg-muted">
            <UiText>Total</UiText> {formatPrice(a.totalBefore)} → <span className="font-medium text-fg">{formatPrice(a.totalAfter)}</span>
          </p>
          {a.note && <p className="mt-1 text-sm text-fg">&ldquo;{a.note}&rdquo;</p>}
          {!pending && (a.decidedBy || a.decisionNote) && (
            <p className="mt-1 text-xs text-fg-muted">{[a.decidedBy, a.decisionNote].filter(Boolean).join(" — ")}</p>
          )}
        </div>
        {pending && (
          <div className="space-y-2">
            <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" maxLength={500} aria-label={fill(say("Note for {order}"), { order: a.orderNumber })} />
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="primary" onClick={() => decide.mutate("approve")} disabled={decide.isPending} loading={decide.isPending && decide.variables === "approve"} data-testid="price-approval-approve">
                <Check size={14} aria-hidden="true" /> Approve
              </Button>
              <Button size="sm" variant="outline" onClick={() => decide.mutate("reject")} disabled={decide.isPending} loading={decide.isPending && decide.variables === "reject"} data-testid="price-approval-reject">
                <X size={14} aria-hidden="true" /> Don&apos;t approve
              </Button>
            </div>
          </div>
        )}
      </Card>
    </li>
  );
}

/** The owner's limit. Empty fields = off. Changes are kept in the history below and can be put back. */
function PolicyCard() {
  const queryClient = useQueryClient();
  const q = useQuery({ queryKey: api.priceApprovalKeys.policy, queryFn: api.getApprovalPolicy });
  const [percent, setPercent] = useState("");
  const [amount, setAmount] = useState("");
  useEffect(() => {
    if (!q.data) return;
    setPercent(q.data.policy.priceCutPercent?.toString() ?? "");
    setAmount(q.data.policy.priceCutAmount?.toString() ?? "");
  }, [q.data]);
  const parsed = approvalPolicySchema.safeParse({ priceCutPercent: percent.trim() === "" ? null : percent, priceCutAmount: amount.trim() === "" ? null : amount });
  const dirty = q.data && (percent !== (q.data.policy.priceCutPercent?.toString() ?? "") || amount !== (q.data.policy.priceCutAmount?.toString() ?? ""));
  const save = useMutation({
    mutationFn: () => api.updateApprovalPolicy(parsed.data!),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: api.priceApprovalKeys.policy });
      toast.success("Rule saved");
    },
    onError: (err) => toast.error(describeApiError(err, "Couldn't save the rule")),
  });
  const on = q.data ? priceCutPolicyOn(q.data.policy) : false;

  return (
    <>
      <FormSection
        title="The rule"
        description={on ? "Staff price cuts past either limit wait for you. Your own cuts, and a manager's, never wait." : "Off — staff can cut any price. Set a limit to have bigger cuts wait for you."}
      >
        {q.isError ? (
          <ErrorState description="The rule didn't load." onRetry={() => void q.refetch()} />
        ) : (
          <div className="space-y-3" data-testid="price-approval-rule">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="cut-percent">More than (% of items)</Label>
                <Input id="cut-percent" inputMode="numeric" value={percent} onChange={(e) => setPercent(e.target.value.replace(/[^\d]/g, ""))} placeholder="No limit" disabled={q.isLoading} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cut-amount">More than ({storeCurrencySymbol()})</Label>
                <Input id="cut-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} placeholder="No limit" disabled={q.isLoading} />
              </div>
            </div>
            {!parsed.success && <p className="ui-field-error">{parsed.error.issues[0]?.message}</p>}
            <Button variant="brass" disabled={!dirty || !parsed.success || save.isPending} onClick={() => save.mutate()} loading={save.isPending}>
              Save rule
            </Button>
          </div>
        )}
      </FormSection>
      <ChangeHistory
        queryKey={["price-approvals", "policy", "history"]}
        invalidate={api.priceApprovalKeys.policy}
        load={api.listApprovalPolicyHistory}
        restore={api.restoreApprovalPolicyRevision}
        label={(f) => (f === "priceCutPercent" ? "Limit (% of items)" : f === "priceCutAmount" ? `Limit (${storeCurrencySymbol()})` : f)}
        format={(f, v) => (v === null || v === undefined ? "No limit" : f === "priceCutPercent" ? `${v}%` : formatPrice(Number(v)))}
        heading="Rule changes"
        empty="No changes yet. When the rule is changed, it shows here and can be put back."
        testId="price-rule-history"
      />
    </>
  );
}
