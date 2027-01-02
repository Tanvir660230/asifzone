"use client";

import { useState } from "react";
import { PARCEL_MONEY_REASONS, PARCEL_MONEY_REASON_LABELS, type ParcelMoneyReason, type ParcelView } from "@clothing-brand/shared";
import { AlertTriangle, Link2, Minus, Plus, XCircle } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { getErrorMessage } from "@/lib/api-client";
import * as scansApi from "@/lib/api/parcel-scans";
import { formatPrice, storeCurrencySymbol } from "@/lib/format";
import { useStaffReasons } from "@/hooks/use-staff-reasons";
import { cn } from "@/lib/utils";
import { FormState } from "./receive-model";
import { type ScannerTone } from "./scanner-sound";
import { UiText } from "@/components/ui/ui-text";

export function Stepper({ label, hint, value, max, onChange, testId }: { label: string; hint: string; value: number; max: number; onChange: (v: number) => void; testId: string }) {
  return (
    <div className={cn("rounded-xl border px-2.5 py-2", value > 0 ? "border-line-strong bg-surface" : "border-line-subtle bg-surface-muted/60")} data-testid={`stepper-${testId}`}>
      <p className="text-xs font-medium text-fg"><UiText>{label}</UiText></p>
      <p className="text-xs text-fg-subtle">{hint}</p>
      <div className="mt-1.5 flex items-center justify-between gap-1">
        <button type="button" aria-label={`One less ${label.toLowerCase()}`} disabled={value <= 0} onClick={() => onChange(Math.max(0, value - 1))} className="flex h-9 w-9 items-center justify-center rounded-full text-fg ring-1 ring-line hover:bg-accent/[0.05] disabled:opacity-40">
          <Minus size={14} />
        </button>
        <input
          type="number"
          inputMode="numeric"
          min={0}
          max={max}
          value={value}
          onChange={(e) => onChange(Math.max(0, Math.min(max, Math.floor(Number(e.target.value) || 0))))}
          aria-label={label}
          className="h-9 w-12 rounded-lg bg-transparent text-center text-base font-semibold tabular-nums text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
        />
        <button type="button" aria-label={`One more ${label.toLowerCase()}`} onClick={() => onChange(Math.min(max, value + 1))} className="flex h-9 w-9 items-center justify-center rounded-full text-fg ring-1 ring-line hover:bg-accent/[0.05]">
          <Plus size={14} />
        </button>
      </div>
    </div>
  );
}

/**
 * A parcel the courier marked delivered, physically back. Saying "not delivered" reverses the sale (the order becomes
 * Returned), keeps what the rider collected as the return charge, and the items below are received like any return.
 * Only the owner or a manager may do it; anyone else sees who to ask.
 */
export function NotDeliveredPanel({ parcel, form, setForm }: { parcel: ParcelView; form: FormState; setForm: React.Dispatch<React.SetStateAction<FormState>> }) {
  const info = parcel.receive.notDelivered;
  // Why it is back — one tap; a few words more are optional.
  const reasons = useStaffReasons("not_delivered").map((r) => r.label);
  const set = (patch: Partial<FormState["notDelivered"]>) => setForm((f) => ({ ...f, notDelivered: { ...f.notDelivered, ...patch } }));
  if (!info?.canConfirm) {
    return (
      <Alert variant="warning" title="Courier says delivered — ask the owner or a manager" data-testid="not-delivered-locked">
        <UiText>The courier marked this parcel delivered. Marking it not delivered reverses the sale, so only the owner or a manager can do it. Keep the parcel aside until then.</UiText>
      </Alert>
    );
  }
  return (
    <fieldset className="space-y-3 rounded-xl border border-danger-line bg-danger-soft/40 p-3.5 [&>legend+*]:!mt-0" data-testid="not-delivered">
      <legend className="sr-only"><UiText>Not delivered</UiText></legend>
      <div>
        <p className="text-sm font-semibold text-fg" data-testid="receive-mode" data-mode="NOT_DELIVERED">
          <UiText>The courier says delivered — but the parcel is here</UiText>
        </p>
        <p className="mt-0.5 text-xs text-fg-muted">
          <UiText>If the customer never took it, confirm below: the sale is reversed, what the rider collected stays as the return charge, and the items you count go back into stock.</UiText>
        </p>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Why it came back">
        {reasons.map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => set({ reason: form.notDelivered.reason === r ? "" : r })}
            aria-pressed={form.notDelivered.reason === r}
            className={cn(
              "min-h-[40px] rounded-full px-3.5 text-sm transition-colors",
              form.notDelivered.reason === r ? "bg-accent text-accent-fg" : "bg-surface text-fg ring-1 ring-line hover:ring-line-strong",
            )}
          >
            {r}
          </button>
        ))}
      </div>
      <div className="grid gap-2 sm:grid-cols-[minmax(0,9rem)_minmax(0,1fr)]">
        <label className="block">
          <span className="text-xs font-medium text-fg"><UiText>Rider collected</UiText></span>
          <Input
            type="number"
            inputMode="decimal"
            min={0}
            value={form.notDelivered.collected}
            onChange={(e) => set({ collected: e.target.value })}
            className="mt-1 h-11 tabular-nums"
            aria-describedby="not-delivered-collected-hint"
            data-testid="not-delivered-collected"
          />
        </label>
        <label className="block">
          <span className="text-xs font-medium text-fg"><UiText>More detail (optional)</UiText></span>
          <Input value={form.notDelivered.note} maxLength={200} onChange={(e) => set({ note: e.target.value })} className="mt-1 h-11" placeholder="e.g. COD changed to 0 by the rider" />
        </label>
      </div>
      <p id="not-delivered-collected-hint" className="text-xs text-fg-subtle">
        {info.collected > 0 ? `Steadfast says the rider collected ${formatPrice(info.collected)}.` : "Steadfast shows nothing collected — leave 0 unless the rider handed over money."}
      </p>
    </fieldset>
  );
}

export function MoneyPanel({ parcel, form, setForm, plan }: { parcel: ParcelView; form: FormState; setForm: React.Dispatch<React.SetStateAction<FormState>>; plan: { expected: number } }) {
  const m = parcel.money!;
  const symbol = storeCurrencySymbol();
  const actual = form.money.actual.trim() === "" ? null : Number(form.money.actual);
  const diff = actual === null || !Number.isFinite(actual) ? null : actual - plan.expected;
  // The payout is the rider’s real collection; the webhook figure is only a claim until a payout arrives.
  const suggested = m.paidOut ?? m.courierReported;
  const set = (patch: Partial<FormState["money"]>) => setForm((f) => ({ ...f, money: { ...f.money, ...patch } }));
  return (
    <section className="ui-inset p-3.5" aria-label="Money from the courier" data-testid="money-panel">
      <h3 className="ui-subheading"><UiText>Money from the courier</UiText></h3>
      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-xs text-fg-muted"><UiText>Expected COD</UiText></dt>
          <dd className="font-semibold tabular-nums text-fg" data-testid="expected-cod">{formatPrice(m.expectedCod)}</dd>
        </div>
        {m.paidOut !== null ? (
          <div>
            <dt className="text-xs text-fg-muted"><UiText>Steadfast paid out</UiText></dt>
            <dd className="font-semibold tabular-nums text-fg" data-testid="paid-out">{formatPrice(m.paidOut)}</dd>
          </div>
        ) : m.courierReported !== null ? (
          <div>
            <dt className="text-xs text-fg-muted"><UiText>Steadfast says collected</UiText></dt>
            <dd className="font-semibold tabular-nums text-fg">{formatPrice(m.courierReported)}</dd>
          </div>
        ) : null}
        {diff !== null && (
          <div>
            <dt className="text-xs text-fg-muted"><UiText>Difference</UiText></dt>
            <dd className={cn("font-semibold tabular-nums", diff === 0 ? "text-success-fg" : "text-warning-fg")} data-testid="money-diff">
              {diff > 0 ? "+" : ""}
              {formatPrice(diff)}
            </dd>
          </div>
        )}
      </dl>
      {m.recorded.length > 0 ? (
        <p className="mt-2 text-sm text-fg-muted" data-testid="money-recorded">
          Already recorded: {m.recorded.map((p) => `${formatPrice(p.amount)} ${p.purpose === "RETURN_CHARGE" ? "return charge" : "COD"}`).join(", ")}. Change it on the order&apos;s Payments.
        </p>
      ) : !m.canRecord ? (
        <p className="mt-2 text-sm text-fg-muted"><UiText>Recording the courier&apos;s money needs the Payments permission — the parcel can still be received.</UiText></p>
      ) : (
        <>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="block text-xs font-medium text-fg">
              Actually received ({symbol})
              <Input className="mt-1" inputMode="decimal" placeholder="Leave empty if none" value={form.money.actual} onChange={(e) => set({ actual: e.target.value.replace(/[^\d.]/g, "") })} data-testid="money-actual" />
              {suggested !== null && form.money.actual === "" && (
                <button type="button" className="mt-1 text-xs font-medium text-fg underline-offset-2 hover:underline" onClick={() => set({ actual: String(suggested) })} data-testid="money-use-suggested">
                  Use {m.paidOut !== null ? "the payout’s" : "Steadfast’s"} {formatPrice(suggested)}
                </button>
              )}
            </label>
            {m.canRecordCharge && (
              <label className="block text-xs font-medium text-fg">
                Courier charge ({symbol})
                <Input className="mt-1" inputMode="decimal" placeholder="Optional" value={form.money.charge} onChange={(e) => set({ charge: e.target.value.replace(/[^\d.]/g, "") })} data-testid="money-charge" />
              </label>
            )}
            <label className="block text-xs font-medium text-fg">
              Reason{diff !== null && diff !== 0 ? " (required)" : ""}
              <Select className="mt-1" value={form.money.reason} onChange={(e) => set({ reason: e.target.value as ParcelMoneyReason | "" })} data-testid="money-reason">
                <option value=""><UiText>Choose…</UiText></option>
                {PARCEL_MONEY_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {PARCEL_MONEY_REASON_LABELS[r]}
                  </option>
                ))}
              </Select>
            </label>
          </div>
          {diff !== null && diff !== 0 && (
            <p className="mt-2 flex items-start gap-1.5 text-xs text-warning-fg">
              <AlertTriangle size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
              <UiText>Differs from the expected COD. What the customer kept is paid first; the rest is recorded as a return charge (courier cost recovered) — never as a sale.</UiText>
            </p>
          )}
        </>
      )}
    </section>
  );
}

export function UnknownCode({ code, onOpened, onSay }: { code: string; onOpened: (orderId: string) => void; onSay: (tone: ScannerTone, text: string) => void }) {
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  async function link() {
    setBusy(true);
    try {
      const found = await scansApi.resolveCode(q.trim(), "RETURN");
      if (found.kind !== "ORDER" || !found.orderId) {
        onSay("unknown", found.kind === "CANDIDATES" ? "That matches several parcels — type the order number" : `No order ${q.trim()}`);
        return;
      }
      await scansApi.linkCode(code, found.orderId);
      onSay("success", `${code} now opens ${found.message}`);
      onOpened(found.orderId);
    } catch (err) {
      onSay("failed", getErrorMessage(err, "Couldn't link the code"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="rounded-2xl border border-danger-line bg-surface p-4 sm:p-5" data-testid="unknown-code">
      <h2 className="ui-subheading flex items-center gap-2">
        <XCircle size={16} className="text-danger-fg" aria-hidden="true" /> <UiText>Unknown code — nothing was changed</UiText>
      </h2>
      <p className="mt-1 break-all font-mono text-xs text-fg-muted">{code}</p>
      <p className="mt-2 text-sm text-fg-muted"><UiText>If this parcel is ours, find its order (the number on our label, or the customer&apos;s phone) and link the code — next time it opens straight away.</UiText></p>
      <form
        className="mt-3 flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (q.trim()) void link();
        }}
      >
        <Input className="min-w-0 flex-1" placeholder="Order number, e.g. ORD-20261025-8HSXRG" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Order number to link" />
        <Button type="submit" variant="outline" loading={busy} disabled={!q.trim()}>
          <Link2 size={15} aria-hidden="true" /> Link and open
        </Button>
      </form>
    </section>
  );
}

export function CorrectionDialog({ parcel, receiptId, onClose, onDone, onError }: { parcel: ParcelView; receiptId: string; onClose: () => void; onDone: (p: ParcelView) => void; onError: (m: string) => void }) {
  const receipt = parcel.receipts.find((r) => r.id === receiptId);
  const items = parcel.lines.filter((l) => receipt?.lines.some((x) => x.orderItemId === l.orderItemId && ((x.good ?? 0) > 0 || (x.damaged ?? 0) > 0)));
  const [orderItemId, setOrderItemId] = useState(items[0]?.orderItemId ?? "");
  const [from, setFrom] = useState<"GOOD" | "DAMAGED">("GOOD");
  const [to, setTo] = useState<"GOOD" | "DAMAGED" | "UNRESOLVED">("DAMAGED");
  const [quantity, setQuantity] = useState(1);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit() {
    setBusy(true);
    try {
      const res = await scansApi.correctReceipt(receiptId, { reason: reason.trim(), lines: [{ orderItemId, from, to, quantity }] });
      onDone(res.parcel);
    } catch (err) {
      onError(getErrorMessage(err, "Couldn't correct the receipt"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      open
      onClose={onClose}
      title="Correct this receipt"
      description="Fixed with new entries that undo the mistake — the original receipt and stock entries stay in the history."
      widthClassName="max-w-lg"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} disabled={!orderItemId || from === to || reason.trim().length < 3 || quantity < 1} onClick={() => void submit()} data-testid="correction-submit">
            Save correction
          </Button>
        </div>
      }
    >
      {items.length === 0 ? (
        <p className="text-sm text-fg-muted"><UiText>Nothing on this receipt was counted good or damaged — receive the waiting units instead.</UiText></p>
      ) : (
        <div className="space-y-3">
          <label className="block text-xs font-medium text-fg">
            <UiText>Item</UiText>
            <Select className="mt-1" value={orderItemId} onChange={(e) => setOrderItemId(e.target.value)}>
              {items.map((l) => (
                <option key={l.orderItemId} value={l.orderItemId}>
                  {l.name} ({l.sku})
                </option>
              ))}
            </Select>
          </label>
          <div className="grid grid-cols-3 gap-2">
            <label className="block text-xs font-medium text-fg">
              <UiText>Counted as</UiText>
              <Select className="mt-1" value={from} onChange={(e) => setFrom(e.target.value as "GOOD" | "DAMAGED")}>
                <option value="GOOD"><UiText>Good</UiText></option>
                <option value="DAMAGED"><UiText>Damaged</UiText></option>
              </Select>
            </label>
            <label className="block text-xs font-medium text-fg">
              <UiText>Actually</UiText>
              <Select className="mt-1" value={to} onChange={(e) => setTo(e.target.value as "GOOD" | "DAMAGED" | "UNRESOLVED")}>
                <option value="GOOD"><UiText>Good</UiText></option>
                <option value="DAMAGED"><UiText>Damaged</UiText></option>
                <option value="UNRESOLVED"><UiText>Never in the parcel</UiText></option>
              </Select>
            </label>
            <label className="block text-xs font-medium text-fg">
              <UiText>How many</UiText>
              <Input className="mt-1" type="number" min={1} value={quantity} onChange={(e) => setQuantity(Math.max(1, Math.floor(Number(e.target.value) || 1)))} />
            </label>
          </div>
          <label className="block text-xs font-medium text-fg">
            <UiText>What was wrong (required)</UiText>
            <Textarea className="mt-1" rows={2} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
          </label>
        </div>
      )}
    </Modal>
  );
}
