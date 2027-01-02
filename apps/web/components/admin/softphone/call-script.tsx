"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronDown } from "lucide-react";
import { readBdAddress } from "@clothing-brand/shared";
import { formatPriceWhole } from "@/lib/format";
import * as adminOrdersApi from "@/lib/api/admin-orders";
import { cn } from "@/lib/utils";
import { UiText, useUiWords } from "@/components/ui/ui-text";

/** The order query the order page already uses — a call from that page costs no extra request. */
const orderKey = (id: string) => ["admin-order", id] as const;

interface Step {
  key: string;
  /** What to cover (English, like the rest of the admin: One Language Rule; staff say it in their own words). */
  say: string;
  /** What to check on screen while saying it. */
  detail: string;
  warn?: string;
}

/**
 * On the call card while confirming an order: what to cover, in order, with the facts to read out and a tick for each —
 * product and size, the amount to pay at the door, and an address the rider can find. Ticks are only an aid; nothing is
 * saved from them.
 */
export function CallScript({ orderId }: { orderId: string }) {
  const t = useUiWords();
  const { data } = useQuery({ queryKey: orderKey(orderId), queryFn: () => adminOrdersApi.getOrder(orderId), staleTime: 30_000 });
  const order = data?.order;
  const [open, setOpen] = useState(true);
  const [done, setDone] = useState<Set<string>>(new Set());
  useEffect(() => setDone(new Set()), [orderId]);
  if (!order || order.status !== "PENDING") return null;

  const lines = order.items.map((i) => `${i.productNameSnapshot}${i.sizeSnapshot ? ` · ${i.sizeSnapshot}` : ""}${i.colorSnapshot ? ` · ${i.colorSnapshot}` : ""}${i.quantity > 1 ? ` × ${i.quantity}` : ""}`);
  const address = [order.shippingAddressLine, order.shippingArea, order.shippingDistrict].filter(Boolean).join(", ");
  const reading = readBdAddress({ addressLine: order.shippingAddressLine, district: order.shippingDistrict, area: order.shippingArea });
  const steps: Step[] = [
    { key: "hello", say: "Greet them and say you are calling to confirm their order", detail: order.customerName },
    { key: "items", say: "Read the items and check the size", detail: lines.join(" — ") },
    { key: "total", say: "Tell them the amount to pay at the door", detail: `${formatPriceWhole(order.total)} ${order.paymentMethod === "COD" ? t("cash on delivery") : t("paid online")}` },
    {
      key: "address",
      say: "Check the address and ask for a landmark",
      detail: address,
      warn: reading.issues.length > 0 ? "Address looks short — ask for house, road and a landmark." : undefined,
    },
  ];
  const all = done.size === steps.length;

  return (
    <div className="mt-3 rounded-xl bg-accent/[0.035]">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs font-medium text-fg-muted"
      >
        <span>
          <UiText>Checklist</UiText> · {done.size}/{steps.length}
          {all && <span className="ml-1.5 text-success-fg"><UiText>ready to confirm</UiText></span>}
        </span>
        <ChevronDown size={14} aria-hidden="true" className={cn("transition-transform duration-base", open && "rotate-180")} />
      </button>
      {open && (
        <ol className="max-h-[26vh] space-y-1 sm:max-h-[38vh] overflow-y-auto px-1.5 pb-1.5">
          {steps.map((s) => {
            const ticked = done.has(s.key);
            return (
              <li key={s.key}>
                <button
                  type="button"
                  aria-pressed={ticked}
                  onClick={() =>
                    setDone((d) => {
                      const next = new Set(d);
                      if (next.has(s.key)) next.delete(s.key);
                      else next.add(s.key);
                      return next;
                    })
                  }
                  className={cn(
                    "flex w-full gap-2.5 rounded-lg px-1.5 py-2 text-left transition-colors duration-fast hover:bg-surface/70",
                    ticked && "opacity-60",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-colors duration-fast",
                      ticked ? "border-success-600 bg-success-600 text-white" : "border-line-strong bg-surface",
                    )}
                  >
                    {ticked && <Check size={11} strokeWidth={3} />}
                  </span>
                  <span className="min-w-0 space-y-0.5">
                    <span className="block text-sm font-medium text-fg">
                      <UiText>{s.say}</UiText>
                    </span>
                    <span className="block text-xs text-fg-muted">{s.detail}</span>
                    {s.warn && !ticked && <span className="block text-xs text-warning-fg"><UiText>{s.warn}</UiText></span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
