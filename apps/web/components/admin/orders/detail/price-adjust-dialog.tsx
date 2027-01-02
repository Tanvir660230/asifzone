"use client";

import { useState } from "react";
import { adjustOrderPriceSchema, type Order } from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { useStaffReasons } from "@/hooks/use-staff-reasons";
import { formatPrice, storeCurrencySymbol } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { OrderDetailCommands } from "./use-order-detail-commands";
import { UiText } from "@/components/ui/ui-text";

/** Discounts staff give most often on a confirmation call — one tap fills the amount. */
const QUICK_DISCOUNTS = [50, 100, 150, 200];

/**
 * The order's negotiated price adjustment (one number, replaces any earlier one; the server recomputes the total and
 * refuses it when priceAdjustmentBlocker says so). Opened from Items or straight from the confirmation call, so a
 * discount agreed on the phone is saved without leaving the call. Never touches the product's selling price.
 */
export function PriceAdjustDialog({ order, detail, open, onClose }: { order: Order; detail: OrderDetailCommands; open: boolean; onClose: () => void }) {
  if (!open) return null;
  return <PriceAdjustBody order={order} detail={detail} onClose={onClose} />;
}

function PriceAdjustBody({ order, detail, onClose }: { order: Order; detail: OrderDetailCommands; onClose: () => void }) {
  const current = Number(order.priceAdjustment);
  const [amount, setAmount] = useState(current === 0 ? "" : String(current));
  const [note, setNote] = useState("");
  const quickReasons = useStaffReasons("price").map((r) => r.label);
  const [error, setError] = useState<string | null>(null);

  // The total without any adjustment — what a new adjustment is added to.
  const base = Number(order.total) - current;
  const value = amount.trim() === "" ? 0 : Number(amount);
  const valid = Number.isFinite(value);
  const nextTotal = valid ? base + value : null;

  function save() {
    const parsed = adjustOrderPriceSchema.safeParse({ priceAdjustment: value, note: note.trim() || null });
    if (!valid || !parsed.success) {
      setError(parsed.success ? "Enter a valid amount" : (parsed.error.issues[0]?.message ?? "Enter a valid amount"));
      return;
    }
    if (nextTotal !== null && nextTotal < 0) {
      setError("The discount is bigger than the order");
      return;
    }
    setError(null);
    detail.price.mutate(parsed.data, { onSuccess: onClose });
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Adjust price"
      description={`${order.orderNumber} · replaces any earlier adjustment. The product's own price doesn't change.`}
      widthClassName="max-w-md"
      footer={
        <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} loading={detail.price.isPending} disabled={!valid} data-testid="price-adjust-save">
            {value === 0 && current !== 0 ? "Remove adjustment" : "Save new total"}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 rounded-xl bg-surface-muted p-3 text-sm">
          <div>
            <p className="text-xs font-medium text-fg-muted">Before adjustment</p>
            <p className="mt-0.5 tabular-nums text-fg">{formatPrice(base)}</p>
          </div>
          <div>
            <p className="text-xs font-medium text-fg-muted"><UiText>New total</UiText></p>
            <p className="mt-0.5 text-lg font-semibold tabular-nums text-fg" data-testid="price-adjust-total" aria-live="polite">
              {nextTotal === null ? "—" : formatPrice(nextTotal)}
            </p>
          </div>
        </div>

        <div>
          <p className="mb-1.5 text-xs font-medium text-fg-muted"><UiText>Discount</UiText></p>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Quick discount">
            {QUICK_DISCOUNTS.map((d) => (
              <Button
                key={d}
                type="button"
                variant="outline"
                size="sm"
                aria-pressed={value === -d}
                className={cn("min-h-[40px] tabular-nums", value === -d && "border-accent bg-accent text-accent-fg hover:bg-accent")}
                onClick={() => setAmount(String(-d))}
              >
                −{formatPrice(d)}
              </Button>
            ))}
            {current !== 0 && (
              <Button type="button" variant="ghost" size="sm" className="min-h-[40px]" onClick={() => setAmount("")}>
                No adjustment
              </Button>
            )}
          </div>
        </div>

        <Field htmlFor="price-adjustment" label={`Or type the amount (${storeCurrencySymbol()}, minus = discount)`} error={error ?? undefined}>
          <Input id="price-adjustment" type="number" step="1" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="e.g. -100" />
        </Field>

        <div>
          <Field htmlFor="price-adjustment-note" label="Reason (optional)">
            <Input id="price-adjustment-note" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="e.g. regular customer" />
          </Field>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {quickReasons.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setNote(r)}
                className="min-h-[32px] rounded-full border border-line px-3 text-xs text-fg-muted transition-colors hover:border-line-strong hover:text-fg"
              >
                {r}
              </button>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
}
