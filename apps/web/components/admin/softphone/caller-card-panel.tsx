"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ChevronDown,
  Info,
  MessageCircle,
  Plus,
  ShoppingCart,
  StickyNote,
  Truck,
  UserRound,
  Wallet,
} from "lucide-react";
import {
  CALLER_REASON_LABELS,
  PHONE_CALL_RESULT_LABELS,
  type CallerCard,
  type CallerOrderSummary,
  type CustomerTag,
} from "@clothing-brand/shared";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/ui/status-badge";
import { Skeleton } from "@/components/ui/skeleton";
import { courierStatusLabel, formatPriceWhole, timeAgo } from "@/lib/format";
import { TAG_META } from "@/lib/customer-tags";
import { cn } from "@/lib/utils";
import { itemsInShort } from "@/lib/admin/call-items";
import { CustomerHistoryButton } from "./customer-timeline";
import { CourierTrustBadge } from "@/components/admin/orders/courier-record";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";
import { courierReason } from "@/lib/admin/sentence-words";

const CONTACT_LABEL = {
  STAFF: "Staff",
  SUPPLIER: "Supplier",
  PARTNER: "Partner",
} as const;
const CHANNEL_LABEL: Record<string, string> = {
  WHATSAPP: "WhatsApp",
  MESSENGER: "Messenger",
  INSTAGRAM: "Instagram",
  FACEBOOK: "Facebook",
};
const channelLabel = (c: string) =>
  CHANNEL_LABEL[c] ?? c.charAt(0) + c.slice(1).toLowerCase();

/** A reason that points at an order shows that order's number; the rest are a plain hint. */
function ReasonLine({ card }: { card: CallerCard }) {
  const t = useUiWords();
  const order = card.reason.orderId
    ? [...card.openOrders, ...card.recentOrders].find(
        (o) => o.id === card.reason.orderId,
      )
    : undefined;
  const tone = card.reason.kind === "RETURNED" ? "text-warning-fg" : "text-fg";
  return (
    <p
      className={cn("flex items-center gap-1.5 text-sm font-medium", tone)}
      data-testid="caller-reason"
    >
      <Info size={14} className="shrink-0 text-fg-subtle" aria-hidden="true" />
      <span className="min-w-0 truncate">
        {fill(t("Likely: {reason}"), { reason: t(CALLER_REASON_LABELS[card.reason.kind]) })}
        {order && (
          <span className="font-normal text-fg-muted">
            {" "}
            · {order.orderNumber}
          </span>
        )}
      </span>
    </p>
  );
}

function OrderRow({ order }: { order: CallerOrderSummary }) {
  const t = useUiWords();
  return (
    <li>
      <Link
        href={`/admin/orders/${order.id}`}
        className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors hover:bg-accent/[0.04] focus-visible:bg-accent/[0.04]"
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium text-fg">
            {order.orderNumber}
            <span className="font-normal text-fg-muted">
              {" "}
              · {formatPriceWhole(order.total)}
            </span>
          </span>
          {order.items.length > 0 && <span className="block truncate text-xs text-fg">{itemsInShort(order.items)}</span>}
          <span className="block truncate text-xs text-fg-muted">
            {t(timeAgo(order.createdAt))}
            {order.courierStatus ? ` · ${fill(t("courier: {status}"), { status: t(courierStatusLabel(order.courierStatus)) })}` : ""}
            {order.viaAltPhone ? ` · ${t("on their other number")}` : ""}
          </span>
        </span>
        <StatusBadge domain="order" value={order.status} short />
      </Link>
    </li>
  );
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: string | number;
  tone?: string;
}) {
  return (
    <div className="min-w-0">
      <dt className="truncate text-caption text-fg-muted"><UiText>{label}</UiText></dt>
      <dd
        className={cn("text-sm font-semibold tabular-nums", tone ?? "text-fg")}
      >
        {value}
      </dd>
    </div>
  );
}

export function CallerCardSkeleton() {
  const t = useUiWords();
  return (
    <div
      className="mt-3 space-y-2"
      aria-busy="true"
      aria-label={t("Looking up the caller")}
    >
      <Skeleton className="h-4 w-2/3" />
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-8 w-full" />
    </div>
  );
}

/**
 * The caller card inside the call dock: who is on the line, how they have bought, what is open and why they most likely
 * call. Read-only hints — every action is a link to the page that does it. On a phone the summary shows and the rest
 * opens with "More"; on a computer it all shows, scrolling inside the dock.
 */
export function CallerCardPanel({
  card,
  number,
  aboutId,
}: {
  card: CallerCard | null;
  number: string;
  /** The order already shown at the top of the call: not repeated below. */
  aboutId?: string;
}) {
  const t = useUiWords();
  const [more, setMore] = useState(false);

  if (card === null) {
    return (
      <p
        className="mt-3 flex items-center gap-1.5 rounded-lg bg-accent/[0.04] px-3 py-2 text-sm text-fg-muted"
        role="status"
      >
        <AlertTriangle size={14} className="shrink-0" aria-hidden="true" />
        <UiText>Couldn&apos;t load this caller&apos;s history.</UiText>
      </p>
    );
  }

  const known = card.orderCount > 0;
  const openOrders = card.openOrders.filter((o) => o.id !== aboutId);
  const earlierOrders = card.recentOrders.filter((o) => o.id !== aboutId);
  const risky = card.tags.some(
    (tag) => tag === "SUSPICIOUS" || tag === "COD_RISK" || tag === "BLOCKED",
  );
  const otherNames = card.names.filter((n) => n !== card.customerName);
  // Anything below the fold on a phone? A brand-new number has nothing more to show.
  const hasMore = Boolean(
    earlierOrders.length ||
    otherNames.length ||
    card.lastPlace ||
    card.courierScore != null ||
    card.storeCredit > 0 ||
    card.lead ||
    card.conversation ||
    card.lastCall ||
    card.note ||
    card.customerId,
  );
  const newOrderHref = `/admin/orders/new?phone=${encodeURIComponent(number)}`;

  return (
    <div className="mt-3 space-y-3 text-sm" data-testid="caller-card">
      {card.contact && (
        <p className="flex items-center gap-1.5 rounded-lg bg-info-soft px-3 py-2 text-info-fg">
          <UserRound size={14} className="shrink-0" aria-hidden="true" />
          <span className="min-w-0 truncate">
            <UiText>{CONTACT_LABEL[card.contact.kind]}</UiText>:{" "}
            <span className="font-medium">{card.contact.name}</span>
          </span>
        </p>
      )}

      <div className="space-y-2">
        <ReasonLine card={card} />
        {(card.tags.length > 0 || card.operator) && (
          <div className="flex flex-wrap items-center gap-1.5">
            {card.tags.map((tag) => {
              const meta = TAG_META[tag as CustomerTag];
              if (!meta) return null;
              const Icon = meta.icon;
              return (
                <span
                  key={tag}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-caption font-medium",
                    meta.className,
                  )}
                >
                  <Icon size={11} aria-hidden="true" /> <UiText>{meta.label}</UiText>
                </span>
              );
            })}
            {card.operator && (
              <Badge variant="outline" className="px-2 text-caption">
                {card.operator}
              </Badge>
            )}
          </div>
        )}
        {risky && card.riskSignals.length > 0 && (
          <p className="text-xs text-danger-fg">
            {card.riskSignals.map((r) => courierReason(t, r)).join(" · ")}
          </p>
        )}
      </div>

      {known ? (
        <dl className="grid grid-cols-4 gap-2 rounded-lg bg-accent/[0.04] px-3 py-2">
          <Stat label="Delivered" value={card.stats.delivered} />
          <Stat
            label="Returned"
            value={card.stats.returned}
            tone={card.stats.returned ? "text-warning-fg" : undefined}
          />
          <Stat
            label="Cancelled"
            value={card.stats.cancelled}
            tone={card.stats.cancelled ? "text-warning-fg" : undefined}
          />
          <Stat label="Spent" value={formatPriceWhole(card.stats.spent)} />
        </dl>
      ) : (
        <div className="flex items-center justify-between gap-2 rounded-lg bg-accent/[0.04] px-3 py-2">
          <span className="text-fg-muted"><UiText>No orders with this number yet</UiText></span>
          <Link
            href={newOrderHref}
            className="inline-flex shrink-0 items-center gap-1 font-medium text-accent underline-offset-2 hover:underline"
          >
            <Plus size={14} aria-hidden="true" /> <UiText>New order</UiText>
          </Link>
        </div>
      )}

      {openOrders.length > 0 && (
        <section aria-label={t("Open orders")}>
          <h3 className="mb-0.5 px-2 text-caption font-medium text-fg-subtle">
            <UiText>{aboutId ? "Also open" : "Open"}</UiText>
          </h3>
          <ul>
            {openOrders.map((o) => (
              <OrderRow key={o.id} order={o} />
            ))}
          </ul>
        </section>
      )}

      {hasMore && (
        <button
          type="button"
          onClick={() => setMore((m) => !m)}
          aria-expanded={more}
          className="flex w-full items-center justify-center gap-1 rounded-md py-1 text-xs font-medium text-fg-muted transition-colors hover:text-fg lg:hidden"
        >
          <UiText>{more ? "Show less" : "More"}</UiText>
          <ChevronDown
            size={14}
            className={cn("transition-transform", more && "rotate-180")}
            aria-hidden="true"
          />
        </button>
      )}

      <div className={cn("space-y-3", !more && "hidden lg:block")}>
        {earlierOrders.length > 0 && (
          <section aria-label={t("Earlier orders")}>
            <h3 className="mb-0.5 px-2 text-caption font-medium text-fg-subtle">
              <UiText>Earlier</UiText>
            </h3>
            <ul>
              {earlierOrders.map((o) => (
                <OrderRow key={o.id} order={o} />
              ))}
            </ul>
          </section>
        )}

        <ul className="space-y-1.5 text-xs text-fg-muted">
          {otherNames.length > 0 && (
            <li className="flex gap-1.5">
              <UserRound
                size={13}
                className="mt-px shrink-0"
                aria-hidden="true"
              />
              <span>
                {fill(t("Also ordered as {names} — ask who is calling."), { names: otherNames.slice(0, 3).join(", ") })}
              </span>
            </li>
          )}
          {card.lastPlace && (
            <li className="flex gap-1.5">
              <Truck size={13} className="mt-px shrink-0" aria-hidden="true" />
              <span>
                {fill(t("Last sent to {place}"), { place: `${card.lastPlace.area}, ${card.lastPlace.district}` })}
              </span>
            </li>
          )}
          {card.courierScore && (
            <li className="flex items-center gap-1.5">
              <Truck size={13} className="shrink-0" aria-hidden="true" />
              <span><UiText>Courier record</UiText></span>
              {/* The same verdict as the order page (courierTrust): Steadfast + this store's own record with the number. */}
              <CourierTrustBadge score={card.courierScore} history={{ delivered: card.stats.delivered, refused: card.stats.returned }} />
            </li>
          )}
          {card.storeCredit > 0 && (
            <li className="flex gap-1.5">
              <Wallet size={13} className="mt-px shrink-0" aria-hidden="true" />
              <span><UiText>Store credit {formatPriceWhole(card.storeCredit)}</UiText></span>
            </li>
          )}
          {card.lead && (
            <li className="flex gap-1.5">
              <ShoppingCart
                size={13}
                className="mt-px shrink-0"
                aria-hidden="true"
              />
              <span>
                <UiText>Stopped at checkout</UiText> ({formatPriceWhole(card.lead.value)}, {t(timeAgo(card.lead.lastActivityAt))}) ·{" "}
                <Link
                  href={`/admin/orders/new?lead=${card.lead.id}`}
                  className="font-medium text-accent underline-offset-2 hover:underline"
                >
                  <UiText>Finish order</UiText>
                </Link>
              </span>
            </li>
          )}
          {card.conversation && (
            <li className="flex gap-1.5">
              <MessageCircle
                size={13}
                className="mt-px shrink-0"
                aria-hidden="true"
              />
              <span>
                {fill(t("Chat on {channel}"), { channel: channelLabel(card.conversation.channel) })}
                {card.conversation.lastMessageAt
                  ? `, ${t(timeAgo(card.conversation.lastMessageAt))}`
                  : ""}{" "}
                ·{" "}
                <Link
                  href={`/admin/feedback?open=${card.conversation.id}`}
                  className="font-medium text-accent underline-offset-2 hover:underline"
                >
                  <UiText>Open chat</UiText>
                </Link>
              </span>
            </li>
          )}
          {card.lastCall && (
            <li className="flex gap-1.5" data-testid="caller-last-call">
              <Info size={13} className="mt-px shrink-0" aria-hidden="true" />
              <span>
                {fill(card.lastCall.direction === "IN" ? t("They last called {when}: {result}") : t("We last called {when}: {result}"), {
                  when: t(timeAgo(card.lastCall.startedAt)),
                  result: t(PHONE_CALL_RESULT_LABELS[card.lastCall.result]).toLowerCase(),
                })}
                {card.lastCall.adminName ? ` (${card.lastCall.adminName})` : ""}
                {card.callsToday > 1 ? ` · ${t(`${card.callsToday} calls today`)}` : ""}
              </span>
            </li>
          )}
        </ul>

        {card.note && (
          <p className="flex gap-1.5 rounded-lg bg-warning-soft px-3 py-2 text-xs text-warning-fg">
            <StickyNote
              size={13}
              className="mt-px shrink-0"
              aria-hidden="true"
            />
            <span className="whitespace-pre-line">{card.note}</span>
          </p>
        )}

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {(card.orderCount > 0 ||
            card.lastCall ||
            card.conversation ||
            card.lead) && (
            <CustomerHistoryButton
              phone={card.phone}
              name={card.customerName}
            />
          )}
          {card.customerId && (
            <Link
              href={`/admin/customers/${card.customerId}`}
              className="inline-block text-xs font-medium text-accent underline-offset-2 hover:underline"
            >
              <UiText>Customer profile</UiText>
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
