"use client";

import { useEffect, useRef, useState } from "react";
import { Check, History, MapPin } from "lucide-react";
import { PHONE_REGEX } from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import * as adminOrdersApi from "@/lib/api/admin-orders";
import * as adminCustomersApi from "@/lib/api/admin-customers";
import { formatStoreDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { phoneKey, summarizePhoneHistory, withSavedAddresses, type PastAddress, type PhoneHistory } from "@/lib/admin/phone-history";
import { UiText, useUiWords } from "@/components/ui/ui-text";

export type { PastAddress, PhoneHistory };

interface Props {
  phone: string;
  /** A customer linked from the search: their saved account addresses are offered too. */
  customerId?: string | null;
  /** True while staff have typed no name and no address yet — then the latest address goes in by itself. */
  isFormEmpty: () => boolean;
  onUse: (address: PastAddress) => void;
  /** Told the number's history at this store whenever it is looked up (null while there is none). */
  onHistory?: (history: PhoneHistory | null) => void;
  /** Put the last order's items in the new one; left out once the order has items. */
  onRepeat?: (orderId: string) => Promise<void>;
}

/**
 * Typing a full phone number on a new order (or linking a customer from the search) looks the number up: a repeat
 * customer is recognised at once, with how their earlier parcels went. When the form is still blank their name and
 * latest address go in by themselves; every other address they have used is one tap away. Anything staff already typed
 * is never overwritten without a tap.
 */
export function PhoneHistoryCard({ phone, customerId, isFormEmpty, onUse, onHistory, onRepeat }: Props) {
  const say = useUiWords();
  const [history, setHistory] = useState<PhoneHistory | null>(null);
  const [addresses, setAddresses] = useState<PastAddress[]>([]);
  const [chosen, setChosen] = useState<number | null>(null);
  const [autoFilled, setAutoFilled] = useState(false);
  const [repeating, setRepeating] = useState(false);
  const lastItem = history?.last.itemsSummary?.firstItem;
  const moreItems = (history?.last.itemsSummary?.totalItems ?? 1) - 1;
  const key = phoneKey(phone ?? "");
  const complete = PHONE_REGEX.test(key);
  // Read the latest callbacks inside the lookup without re-running it on every render.
  const latest = useRef({ isFormEmpty, onUse, onHistory });
  latest.current = { isFormEmpty, onUse, onHistory };

  useEffect(() => {
    setHistory(null);
    setAddresses([]);
    setChosen(null);
    setAutoFilled(false);
    latest.current.onHistory?.(null);
    if (!complete && !customerId) return;
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      const [ordersRes, customerRes] = await Promise.all([
        complete ? adminOrdersApi.listOrders({ search: key, pageSize: 30 }, { signal: ctrl.signal }).catch(() => null) : null,
        customerId ? adminCustomersApi.getCustomer(customerId).catch(() => null) : null,
      ]);
      if (ctrl.signal.aborted) return;
      const h = ordersRes ? summarizePhoneHistory(ordersRes.items, key) : null;
      const list = withSavedAddresses(h, customerRes?.customer.addresses ?? []);
      setHistory(h);
      latest.current.onHistory?.(h);
      setAddresses(list);
      if (list.length && latest.current.isFormEmpty()) {
        latest.current.onUse(list[0]!);
        setChosen(0);
        setAutoFilled(true);
      }
    }, 300);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [key, complete, customerId]);

  if (!history && !addresses.length) return null;

  return (
    <div
      className={cn("mt-2 rounded-xl border p-3 text-sm", history?.refused ? "border-warning-line bg-warning-soft" : "border-line-subtle bg-surface-muted")}
      data-testid="phone-history"
    >
      <p className="flex items-start gap-1.5 font-medium text-fg">
        <History className="mt-0.5 h-4 w-4 shrink-0 text-fg-muted" aria-hidden="true" />
        {history ? (
          <span>
            <UiText>{`Ordered before: ${history.orders} ${history.orders === 1 ? "order" : "orders"}`}</UiText>
            <span className="font-normal text-fg-muted">
              <UiText>{" "}· {history.delivered} delivered{history.refused ? ` · ${history.refused} refused` : ""}
              {" "}· last {formatStoreDate(history.last.createdAt)}</UiText>
            </span>
          </span>
        ) : (
          <span><UiText>Saved addresses</UiText></span>
        )}
      </p>

      {onRepeat && history && lastItem && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 ui-inset bg-surface py-1.5 pl-2.5 pr-1.5">
          <p className="min-w-0 flex-1 basis-40 break-words text-fg">
            {lastItem.name}
            <span className="text-fg-muted">
              <UiText>{[lastItem.size, lastItem.color].filter(Boolean).map((w) => ` · ${w}`).join("")}
              {lastItem.quantity > 1 ? ` × ${lastItem.quantity}` : ""}
              {moreItems > 0 ? ` · and ${moreItems} more` : ""}</UiText>
            </span>
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            loading={repeating}
            onClick={async () => {
              setRepeating(true);
              await onRepeat(history.last.id);
              setRepeating(false);
            }}
            data-testid="repeat-last-order"
          >
            Same items again
          </Button>
        </div>
      )}

      {addresses.length > 0 && (
        <ul className="mt-2 space-y-1.5" aria-label={say("Previous addresses")}>
          {addresses.map((a, i) => {
            const selected = chosen === i;
            return (
              <li key={i}>
                <button
                  type="button"
                  onClick={() => {
                    onUse(a);
                    setChosen(i);
                    setAutoFilled(false);
                  }}
                  aria-pressed={selected}
                  className={cn(
                    "flex w-full items-start gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors",
                    selected ? "border-success-line bg-success-soft" : "border-line-subtle bg-surface hover:border-line-strong",
                  )}
                  data-testid="phone-history-address"
                >
                  {selected ? (
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-success-fg" aria-hidden="true" />
                  ) : (
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-fg-muted" aria-hidden="true" />
                  )}
                  <span className="min-w-0">
                    <span className="block text-fg">
                      {[a.shippingAddressLine, a.shippingArea, a.shippingDistrict].filter(Boolean).join(", ")}
                    </span>
                    <span className="block text-xs text-fg-muted">
                      {a.customerName}
                      <UiText>{a.times > 0
                        ? ` · ${a.times} ${a.times === 1 ? "order" : "orders"}${a.delivered ? ` · ${a.delivered} delivered` : ""}`
                        : " · saved in account"}</UiText>
                    </span>
                  </span>
                  {!selected && <span className="ml-auto shrink-0 text-xs font-medium text-fg-muted"><UiText>Use</UiText></span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {chosen !== null && (
        <p className="mt-2 text-xs font-medium text-success-fg" data-testid="phone-history-filled">
          <UiText>{autoFilled ? "Filled from the last order — check them with the customer." : "Name and address filled in — check them with the customer."}</UiText>
        </p>
      )}
    </div>
  );
}
