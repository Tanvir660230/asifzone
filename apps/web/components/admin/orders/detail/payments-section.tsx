"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { PiggyBank, Receipt, Truck, Undo2, Wallet } from "lucide-react";
import { doorCollectionLooksRefused, manualPaymentBlocker, manualPaymentKindFor, RETURN_CHARGE_ORDER_STATUSES, type Order, type OrderPaymentSummary } from "@clothing-brand/shared";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { UiText } from "@/components/ui/ui-text";
import { formatPrice, formatStoreDateTime, PAYMENT_PROVIDER_LABEL } from "@/lib/format";
import type { useConfirmDialog } from "@/components/ui/confirm-dialog";
import type { OrderPermissions } from "../order-domain";
import { DoorShortfallCard } from "../door-shortfall-card";
import { invalidateOrderQueries } from "../order-domain";
import { BlockedHint, DetailSection, Fact } from "./detail-section";
import { payoutCovers, type OrderDetailCommands } from "./use-order-detail-commands";
import { PaymentLinksPanel } from "./payment-links-panel";
import { useOrderModifications } from "./changes-section";

const PROVIDER_LABEL: Record<OrderPaymentSummary["payments"][number]["provider"], string> = PAYMENT_PROVIDER_LABEL;

type Confirm = ReturnType<typeof useConfirmDialog>["confirm"];

/** 4 — the order's money, exactly as the payment ledger states it (docs/PAYMENT_LEDGER.md): every figure here is a field
 * of `order.payment`; this section renders them and sends commands. No gateway refund API exists, so a refund records
 * what staff already sent back. */
export function PaymentsSection({ order, detail, perms, confirm }: { order: Order; detail: OrderDetailCommands; perms: OrderPermissions; confirm: Confirm }) {
  const [form, setForm] = useState<"refund" | "payment" | "credit" | "returnCharge" | null>(null);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("");
  const [text, setText] = useState("");
  const [via, setVia] = useState<"COURIER" | "DIRECT">("COURIER");
  const [voiding, setVoiding] = useState<{ id: string; reason: string; payoutWarning: string | null } | null>(null);
  useEffect(() => {
    setForm(null);
    setVoiding(null);
  }, [order.id]);

  const queryClient = useQueryClient();
  const { data: modsData } = useOrderModifications(order.id);
  const waitingChange = modsData?.modifications.find((m) => m.status === "AWAITING_PAYMENT") ?? null;
  const ledger = order.payment;
  if (!ledger) return null;
  const succeeded = ledger.payments.filter((p) => p.status === "SUCCEEDED");
  const failed = ledger.payments.filter((p) => p.status === "FAILED");
  const voided = ledger.payments.filter((p) => p.status === "VOIDED");
  const canVoid = (p: OrderPaymentSummary["payments"][number]) => perms.refunds && !order.deletedAt && (p.provider === "COD" || p.provider === "MANUAL");
  const kind = manualPaymentKindFor(order);
  const paymentBlocker = manualPaymentBlocker(order, kind);
  const canRefund = perms.refunds && !order.deletedAt && ledger.refundable > 0;
  const canRecordPayment = perms.recordPayment && ledger.amountDue > 0 && !paymentBlocker;
  // Store credit (docs/ORDER_ADJUSTMENTS.md §4): money owed back can go to the customer's store balance instead of a refund.
  const canCredit = perms.refunds && !order.deletedAt && ledger.refundDue > 0 && Boolean(order.customerId);
  // A refused parcel's return charge (docs/PAYMENT_LEDGER.md §5a): what the customer paid toward the courier's charge —
  // courier cost recovered, never owed back. The server re-checks all of this.
  const refusedParcel = !order.deletedAt && RETURN_CHARGE_ORDER_STATUSES.includes(order.status);
  const canRecordReturnCharge = perms.recordPayment && refusedParcel;
  const canMarkReturnCharge = (p: OrderPaymentSummary["payments"][number]) =>
    perms.refunds && refusedParcel && p.purpose === "ORDER" && (p.provider === "COD" || p.provider === "MANUAL") && p.amount <= ledger.refundable;
  const markable = ledger.refundDue > 0 && succeeded.some(canMarkReturnCharge);
  // What Steadfast reported the rider collected on a partial delivery (§5b). It settles itself as the return charge once
  // the customer kept nothing; otherwise it is what staff record as courier-collected cash.
  const courierCollected = order.courierCollectedAmount ? Number(order.courierCollectedAmount) : null;
  const courierCashRecorded = succeeded.some((p) => p.provider === "COD");
  // What was paid other than through the courier: the courier was to collect the rest (§5d).
  const otherPaid = succeeded.filter((p) => p.provider !== "COD" && p.purpose === "ORDER").reduce((s, p) => s + p.amount, 0);
  const collectedHint =
    courierCollected === null || courierCashRecorded
      ? null
      : order.status === "PARTIALLY_DELIVERED" && !order.partialDeliveryReconciledAt
        ? "Reconcile which items came back: if the customer kept nothing, it is recorded as the return charge automatically."
        : "The customer kept something, so this pays for it — record it as courier-collected cash.";

  function open(which: "refund" | "payment" | "credit" | "returnCharge") {
    setForm(which);
    const prefill =
      which === "returnCharge"
        ? (courierCollected ?? "")
        : which === "payment" && kind === "COD_COLLECTED" && courierCollected !== null
          ? Math.min(courierCollected, ledger!.amountDue)
          : which === "refund" ? ledger!.refundable : which === "credit" ? ledger!.refundDue : ledger!.amountDue;
    setAmount(String(prefill));
    setMethod("");
    setText("");
    setVia("COURIER");
  }

  async function markReturnCharge(p: OrderPaymentSummary["payments"][number]) {
    const ok = await confirm(
      `Mark the ${formatPrice(p.amount)} as the return charge? Use this when the customer refused the parcel and paid toward the delivery charge. It is then courier cost recovered — not owed back, and not counted as sales.`,
      { confirmLabel: "Mark as return charge", tone: "default", title: "Return charge" },
    );
    if (ok) detail.remark.mutate({ paymentId: p.id, purpose: "RETURN_CHARGE" });
  }

  async function unmarkReturnCharge(p: OrderPaymentSummary["payments"][number]) {
    const ok = await confirm(`Count the ${formatPrice(p.amount)} as order money again? On a returned or cancelled order it is then owed back to the customer.`, {
      confirmLabel: "Count as order money",
      tone: "default",
      title: "Undo return charge",
    });
    if (ok) detail.remark.mutate({ paymentId: p.id, purpose: "ORDER" });
  }

  async function submitVoid(confirmPayout = false) {
    if (!voiding || voiding.reason.trim().length < 3) return;
    try {
      await detail.voidPayment.mutateAsync({ paymentId: voiding.id, reason: voiding.reason.trim(), confirmPayout });
      setVoiding(null);
    } catch (err) {
      if (payoutCovers(err)) setVoiding((v) => (v ? { ...v, payoutWarning: (err as Error).message } : v));
    }
  }

  async function submit() {
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) return;
    if (form === "refund") {
      const ok = await confirm(
        `Record a ${formatPrice(value)} refund on ${order.orderNumber}? Do this after you've sent the money back — nothing is refunded automatically.`,
        { confirmLabel: "Record refund", tone: "default", title: "Record refund" },
      );
      if (ok) detail.refund.mutate({ amount: value, method: method || undefined, reason: text || undefined }, { onSuccess: () => setForm(null) });
    } else if (form === "payment") {
      detail.payment.mutate({ amount: value, kind, method: method || undefined, note: text || undefined }, { onSuccess: () => setForm(null) });
    } else if (form === "returnCharge") {
      detail.payment.mutate(
        { amount: value, kind: "RETURN_CHARGE", via, method: (via === "DIRECT" && method) || undefined, note: text || undefined },
        { onSuccess: () => setForm(null) },
      );
    } else if (form === "credit") {
      const ok = await confirm(
        `Add ${formatPrice(value)} to the customer's store balance? It can then be used on future orders but can no longer be refunded.`,
        { confirmLabel: "Add to store balance", tone: "default", title: "Store credit" },
      );
      if (ok) detail.storeCredit.mutate({ amount: value, reason: text || "Refund due moved to store balance" }, { onSuccess: () => setForm(null) });
    }
  }

  return (
    <DetailSection title="Payments & refunds" icon={Wallet} testId="order-payments">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Fact label="Order total">{formatPrice(ledger.total)}</Fact>
        <Fact label="Received">{formatPrice(ledger.paid)}</Fact>
        <Fact label="Refunded">{formatPrice(ledger.refunded)}</Fact>
        <Fact label="Still due">
          <span className={ledger.amountDue > 0 ? "font-semibold text-fg" : undefined}>{formatPrice(ledger.amountDue)}</span>
        </Fact>
        {(ledger.credited ?? 0) > 0 && <Fact label="Credited to store balance">{formatPrice(ledger.credited)}</Fact>}
        {(ledger.paidFromStoreCredit ?? 0) > 0 && <Fact label="Paid from store balance">{formatPrice(ledger.paidFromStoreCredit)}</Fact>}
        {(ledger.returnCharge ?? 0) > 0 && <Fact label="Return charge received">{formatPrice(ledger.returnCharge)}</Fact>}
      </dl>

      <div className="mt-3 space-y-2">
        {courierCollected !== null && (
          <p className="text-sm text-fg-muted">
            Steadfast: the rider collected <span className="font-semibold text-fg">{formatPrice(courierCollected)}</span>
            {order.courierCollectedAt ? ` (${formatStoreDateTime(order.courierCollectedAt)})` : ""}.{collectedHint && ` ${collectedHint}`}
          </p>
        )}
        {order.doorShortfallAt && order.courierCodNow != null && (
          <Alert variant="warning" title="The courier collected less than this order says">
            <div className="mt-2">
              <DoorShortfallCard
                orderId={order.id}
                expected={ledger.total - otherPaid}
                collected={Number(order.courierCodNow)}
                paidOut={null}
                looksRefused={doorCollectionLooksRefused(Number(order.courierCodNow), ledger.total - otherPaid, Number(order.shippingFee))}
                canDecide={perms.adjustPrice && perms.recordPayment}
                onDone={() => void invalidateOrderQueries(queryClient, order.id)}
              />
            </div>
          </Alert>
        )}
        {order.courierCodNow != null && !order.doorShortfallAt && order.status === "SHIPPED" && Number(order.courierCodNow) !== Number(order.courierCodBooked ?? order.courierCodNow) && (
          <p className="text-sm text-fg-muted">
            Steadfast now says the cash on delivery is <span className="font-semibold text-fg">{formatPrice(Number(order.courierCodNow))}</span> (booked {formatPrice(Number(order.courierCodBooked))}).
          </p>
        )}
        {ledger.codToCollect > 0 && (
          <p className="text-sm text-fg-muted">
            The courier collects <span className="font-semibold text-fg">{formatPrice(ledger.codToCollect)}</span> on delivery.
          </p>
        )}
        {ledger.refundDue > 0 && (
          <Alert variant="warning" title={`${formatPrice(ledger.refundDue)} is owed back to the customer`}>
            Up to {formatPrice(ledger.refundable)} can be recorded as refunded.
            {markable && " If the customer refused the parcel and this money was the delivery charge they paid, mark that payment below as the return charge — it is then not owed back."}
          </Alert>
        )}
      </div>

      {(succeeded.length > 0 || voided.length > 0 || ledger.refunds.length > 0 || (ledger.credits ?? []).length > 0) && (
        <ul className="ui-inset mt-4 divide-y divide-line-subtle" aria-label="Payments and refunds">
          {succeeded.map((p) => (
            <li key={p.id} className="flex items-start justify-between gap-3 px-3 py-2.5 text-sm">
              <div className="min-w-0">
                <p className="font-medium text-fg">
                  <span className="text-success-fg">+{formatPrice(p.amount)}</span> · {PROVIDER_LABEL[p.provider] ?? p.provider}
                  {p.purpose === "RETURN_CHARGE" && (
                    <Badge variant="neutral" className="ml-2 align-middle">
                      Return charge
                    </Badge>
                  )}
                </p>
                {p.purpose === "RETURN_CHARGE" && <p className="text-xs text-fg-muted">Courier cost recovered — not owed back, not sales</p>}
                {p.note && <p className="text-xs text-fg-muted">{p.note}</p>}
                <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                  {p.amount > 0 && (
                    <Link href={`/admin/orders/${order.id}/receipt/${p.id}`} target="_blank" className="text-xs font-medium text-info-fg underline-offset-2 hover:underline" data-testid="payment-receipt">
                      <UiText>Receipt</UiText>
                    </Link>
                  )}
                  {canMarkReturnCharge(p) && (
                    <button type="button" className="text-xs font-medium text-info-fg underline-offset-2 hover:underline disabled:opacity-50" disabled={detail.remark.isPending} onClick={() => markReturnCharge(p)}>
                      This was the return charge
                    </button>
                  )}
                  {p.purpose === "RETURN_CHARGE" && perms.refunds && !order.deletedAt && (
                    <button type="button" className="text-xs font-medium text-fg-muted underline-offset-2 hover:text-fg hover:underline disabled:opacity-50" disabled={detail.remark.isPending} onClick={() => unmarkReturnCharge(p)}>
                      Count as order money
                    </button>
                  )}
                  {canVoid(p) && voiding?.id !== p.id && (
                    <button
                      type="button"
                      className="text-xs font-medium text-fg-muted underline-offset-2 hover:text-danger-fg hover:underline"
                      onClick={() => setVoiding({ id: p.id, reason: "", payoutWarning: null })}
                      data-testid="void-payment"
                    >
                      Entered by mistake
                    </button>
                  )}
                </div>
                {voiding?.id === p.id && (
                  <div className="mt-2 space-y-2" data-testid="void-payment-form">
                    <Field label="Why is it cancelled?" htmlFor={`void-reason-${p.id}`}>
                      <Input
                        id={`void-reason-${p.id}`}
                        value={voiding.reason}
                        onChange={(e) => setVoiding({ ...voiding, reason: e.target.value, payoutWarning: null })}
                        placeholder="e.g. entered twice"
                        maxLength={500}
                        autoFocus
                      />
                    </Field>
                    {voiding.payoutWarning && (
                      <Alert variant="warning" title="The courier paid this">
                        {voiding.payoutWarning}
                      </Alert>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={voiding.reason.trim().length < 3 || detail.voidPayment.isPending}
                        onClick={() => submitVoid(Boolean(voiding.payoutWarning))}
                      >
                        {voiding.payoutWarning ? "Cancel it anyway" : "Cancel this payment"}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setVoiding(null)}>
                        Keep it
                      </Button>
                    </div>
                    <p className="text-xs text-fg-muted">It stays on the order, crossed out, and counts nowhere: not in the books, the balance or reports.</p>
                  </div>
                )}
              </div>
              <p className="shrink-0 text-right text-xs text-fg-subtle">
                {p.recordedBy ?? (p.backfilled ? "Backfilled" : "System")}
                <br />
                {formatStoreDateTime(p.settledAt)}
              </p>
            </li>
          ))}
          {voided.map((p) => (
            <li key={p.id} className="flex items-start justify-between gap-3 px-3 py-2.5 text-sm" data-testid="voided-payment">
              <div className="min-w-0">
                <p className="font-medium text-fg-muted">
                  <span className="line-through">{formatPrice(p.amount)}</span> · {PROVIDER_LABEL[p.provider] ?? p.provider}
                  <Badge variant="neutral" className="ml-2 align-middle">
                    Cancelled
                  </Badge>
                </p>
                {p.voidReason && <p className="text-xs text-fg-muted">{p.voidReason}</p>}
              </div>
              <p className="shrink-0 text-right text-xs text-fg-subtle">{formatStoreDateTime(p.settledAt)}</p>
            </li>
          ))}
          {(ledger.credits ?? []).map((c) => (
            <li key={c.id} className="flex items-start justify-between gap-3 px-3 py-2.5 text-sm">
              <div className="min-w-0">
                <p className="font-medium text-fg">
                  <span className="text-info-fg">→ {formatPrice(c.amount)}</span> to store balance
                </p>
                <p className="text-xs text-fg-muted">{c.reason}</p>
              </div>
              <p className="shrink-0 text-right text-xs text-fg-subtle">
                {c.createdBy ?? "System"}
                <br />
                {formatStoreDateTime(c.createdAt)}
              </p>
            </li>
          ))}
          {ledger.refunds.map((r) => (
            <li key={r.id} className="flex items-start justify-between gap-3 px-3 py-2.5 text-sm">
              <div className="min-w-0">
                <p className="font-medium text-fg">
                  <span className="text-danger-fg">−{formatPrice(r.amount)}</span> refund{r.method ? ` · ${r.method}` : ""}
                  {r.status === "REQUESTED" && <span className="ml-2 text-xs font-semibold text-warning-fg">Owed — not paid out</span>}
                </p>
                {r.reason && <p className="text-xs text-fg-muted">{r.reason}</p>}
              </div>
              {r.status === "REQUESTED" && perms.refunds ? (
                <Button
                  variant="outline"
                  size="sm"
                  loading={detail.completeRefund.isPending}
                  onClick={async () => {
                    if (await confirm(`Mark the ${formatPrice(r.amount)} refund as paid out? Only after the money has been sent.`, { confirmLabel: "Mark paid out", tone: "default", title: "Complete refund" })) {
                      detail.completeRefund.mutate(r.id);
                    }
                  }}
                >
                  Mark paid out
                </Button>
              ) : (
                <p className="shrink-0 text-right text-xs text-fg-subtle">
                  {r.completedBy ?? r.requestedBy ?? "System"}
                  <br />
                  {formatStoreDateTime(r.completedAt ?? r.createdAt)}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}

      {failed.length > 0 && (
        <details className="ui-inset mt-3 px-3 py-2 text-sm">
          <summary className="cursor-pointer select-none font-medium text-fg">
            {failed.length} failed payment attempt{failed.length > 1 ? "s" : ""}
          </summary>
          <ul className="mt-2 space-y-1 text-xs text-fg-muted">
            {failed.map((p) => (
              <li key={p.id}>
                {formatStoreDateTime(p.settledAt)} · {PROVIDER_LABEL[p.provider] ?? p.provider} · {formatPrice(p.amount)}
                {p.note ? ` — ${p.note}` : ""}
              </li>
            ))}
          </ul>
        </details>
      )}

      {form === "returnCharge" ? (
        <div className="ui-inset mt-4 space-y-3 p-3.5" role="group" aria-label="Record a return charge">
          <div>
            <p className="text-sm font-medium text-fg">Record a return charge</p>
            <p className="mt-0.5 text-xs text-fg-muted">
              What the customer paid toward the delivery charge after refusing the parcel. It offsets the courier cost — it is not sales and is
              never owed back. Leave it if they paid nothing.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field htmlFor="rc-amount" label="Amount">
              <Input id="rc-amount" type="number" step="0.01" inputMode="decimal" placeholder="e.g. 120" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </Field>
            <Field htmlFor="rc-via" label="Received">
              <Select id="rc-via" value={via} onChange={(e) => setVia(e.target.value as "COURIER" | "DIRECT")}>
                <option value="COURIER">Rider collected it</option>
                <option value="DIRECT">Paid us directly (bKash, cash…)</option>
              </Select>
            </Field>
            {via === "DIRECT" && (
              <Field htmlFor="rc-method" label="Method">
                <Input id="rc-method" placeholder="bKash, Nagad, cash…" value={method} onChange={(e) => setMethod(e.target.value)} />
              </Field>
            )}
          </div>
          <Field htmlFor="rc-note" label="Note (optional)">
            <Textarea id="rc-note" rows={2} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => setForm(null)}>
              Cancel
            </Button>
            <Button size="sm" loading={detail.payment.isPending} disabled={!(Number(amount) > 0)} onClick={submit}>
              Record return charge
            </Button>
          </div>
        </div>
      ) : form ? (
        <div className="ui-inset mt-4 space-y-3 p-3.5" role="group" aria-label={form === "refund" ? "Record a refund" : form === "credit" ? "Move to store balance" : "Record a payment"}>
          <p className="text-sm font-medium text-fg">
            {form === "refund"
              ? "Record a refund"
              : form === "credit"
                ? "Move what's owed back to the customer's store balance"
                : kind === "COD_COLLECTED"
                  ? "Record cash the courier collected"
                  : "Record a payment received"}
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field htmlFor="money-amount" label={`Amount (up to ${formatPrice(form === "refund" ? ledger.refundable : form === "credit" ? ledger.refundDue : ledger.amountDue)})`}>
              <Input id="money-amount" type="number" step="0.01" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </Field>
            {form !== "credit" && (
              <Field htmlFor="money-method" label="Method">
                <Input id="money-method" placeholder="bKash, bank transfer, cash…" value={method} onChange={(e) => setMethod(e.target.value)} />
              </Field>
            )}
          </div>
          <Field htmlFor="money-note" label={form === "payment" ? "Note (optional)" : "Reason"}>
            <Textarea id="money-note" rows={2} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => setForm(null)}>
              Cancel
            </Button>
            <Button size="sm" loading={detail.refund.isPending || detail.payment.isPending || detail.storeCredit.isPending} disabled={!(Number(amount) > 0)} onClick={submit}>
              {form === "refund" ? "Record refund" : form === "credit" ? "Add to store balance" : "Record payment"}
            </Button>
          </div>
        </div>
      ) : (
        (canRefund || canRecordPayment || canCredit || canRecordReturnCharge) && (
          <div className="mt-4 flex flex-wrap gap-2">
            {canRecordPayment && (
              <Button variant="outline" size="sm" onClick={() => open("payment")}>
                <Receipt size={14} /> {kind === "COD_COLLECTED" ? "Record courier-collected cash" : "Record a payment"}
              </Button>
            )}
            {canRecordReturnCharge && (
              <Button variant="outline" size="sm" onClick={() => open("returnCharge")}>
                <Truck size={14} /> Record return charge
              </Button>
            )}
            {canRefund && (
              <Button variant="outline" size="sm" onClick={() => open("refund")}>
                <Undo2 size={14} /> Record a refund
              </Button>
            )}
            {canCredit && (
              <Button variant="outline" size="sm" onClick={() => open("credit")}>
                <PiggyBank size={14} /> Move to store balance
              </Button>
            )}
          </div>
        )
      )}
      {!form && perms.recordPayment && ledger.amountDue > 0 && paymentBlocker && !order.deletedAt && (
        <div className="mt-2">
          <BlockedHint>Payments can&apos;t be recorded here: {paymentBlocker.charAt(0).toLowerCase() + paymentBlocker.slice(1)}.</BlockedHint>
        </div>
      )}
      <PaymentLinksPanel order={order} amountDue={ledger.amountDue} canManage={perms.recordPayment} waitingChange={waitingChange} />
    </DetailSection>
  );
}
