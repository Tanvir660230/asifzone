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
import { formatPriceWhole, timeAgo } from "@/lib/format";
import { TAG_META } from "@/lib/customer-tags";
import { cn } from "@/lib/utils";
import { itemsInShort } from "@/lib/admin/call-items";
import { CustomerHistoryButton } from "./customer-timeline";
import { courierTrust } from "@clothing-brand/shared";
import { CourierBreakdown, CourierTrustBadge } from "@/components/admin/orders/courier-record";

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
        Likely: {CALLER_REASON_LABELS[card.reason.kind]}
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
            {timeAgo(order.createdAt)}
            {order.courierStatus
              ? ` · courier: ${order.courierStatus.replace(/_/g, " ")}`
              : ""}
            {order.viaAltPhone ? " · on their other number" : ""}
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
      <dt className="truncate text-caption text-fg-muted">{label}</dt>
      <dd
        className={cn("text-sm font-semibold tabular-nums", tone ?? "text-fg")}
      >
        {value}
      </dd>
    </div>
  );
}

/** The number's courier record on the call: the verdict, and every courier's parcels laid out — where the number took
 * parcels and where it sent them back — the same record the order list and the Incomplete list show. */
function CourierOnCall({ card }: { card: CallerCard }) {
  const history = { delivered: card.stats.delivered, refused: card.stats.returned };
  if (!card.courierScore) {
    return (
      <p className="flex items-center gap-1.5 rounded-lg bg-accent/[0.04] px-3 py-2 text-xs text-fg-muted" data-testid="caller-courier">
        <Truck size={13} className="shrink-0" aria-hidden="true" /> Courier record not checked yet
      </p>
    );
  }
  const t = courierTrust({ score: card.courierScore, history });
  return (
    <section className="rounded-lg bg-accent/[0.04] px-3 py-2" aria-label="Courier record" data-testid="caller-courier">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-caption font-medium text-fg-muted">
          <Truck size={13} className="shrink-0" aria-hidden="true" /> Courier record
        </h3>
        <CourierTrustBadge score={card.courierScore} history={history} />
      </div>
      {t.courier || t.others ? (
        <CourierBreakdown t={t} compact className="mt-1" />
      ) : (
        <p className="mt-1 text-xs text-fg-muted">No parcels with any courier yet — a new buyer.</p>
      )}
    </section>
  );
}

export function CallerCardSkeleton() {
  return (
    <div
      className="mt-3 space-y-2"
      aria-busy="true"
      aria-label="Looking up the caller"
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
  leadShown = false,
}: {
  card: CallerCard | null;
  number: string;
  /** The order already shown at the top of the call: not repeated below. */
  aboutId?: string;
  /** The unfinished checkout is already shown at the top of the call. */
  leadShown?: boolean;
}) {
  const [more, setMore] = useState(false);

  if (card === null) {
    return (
      <p
        className="mt-3 flex items-center gap-1.5 rounded-lg bg-accent/[0.04] px-3 py-2 text-sm text-fg-muted"
        role="status"
      >
        <AlertTriangle size={14} className="shrink-0" aria-hidden="true" />{" "}
        Couldn&apos;t load this caller&apos;s history.
      </p>
    );
  }

  const known = card.orderCount > 0;
  const openOrders = card.openOrders.filter((o) => o.id !== aboutId);
  const earlierOrders = card.recentOrders.filter((o) => o.id !== aboutId);
  const risky = card.tags.some(
    (t) => t === "SUSPICIOUS" || t === "COD_RISK" || t === "BLOCKED",
  );
  const otherNames = card.names.filter((n) => n !== card.customerName);
  // Anything below the fold on a phone? A brand-new number has nothing more to show.
  const hasMore = Boolean(
    earlierOrders.length ||
    otherNames.length ||
    card.lastPlace ||
    card.storeCredit > 0 ||
    (card.lead && !leadShown) ||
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
            {CONTACT_LABEL[card.contact.kind]}:{" "}
            <span className="font-medium">{card.contact.name}</span>
          </span>
        </p>
      )}

      <div className="space-y-2">
        <ReasonLine card={card} />
        {(card.tags.length > 0 || card.operator) && (
          <div className="flex flex-wrap items-center gap-1.5">
            {card.tags.map((t) => {
              const meta = TAG_META[t as CustomerTag];
              if (!meta) return null;
              const Icon = meta.icon;
              return (
                <span
                  key={t}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-caption font-medium",
                    meta.className,
                  )}
                >
                  <Icon size={11} aria-hidden="true" /> {meta.label}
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
            {card.riskSignals.join(" · ")}
          </p>
        )}
      </div>

      <CourierOnCall card={card} />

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
          <span className="text-fg-muted">No orders with this number yet</span>
          <Link
            href={newOrderHref}
            className="inline-flex shrink-0 items-center gap-1 font-medium text-accent underline-offset-2 hover:underline"
          >
            <Plus size={14} aria-hidden="true" /> New order
          </Link>
        </div>
      )}

      {openOrders.length > 0 && (
        <section aria-label="Open orders">
          <h3 className="mb-0.5 px-2 text-caption font-medium text-fg-subtle">
            {aboutId ? "Also open" : "Open"}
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
          className="flex min-h-8 w-full items-center justify-center gap-1 rounded-md py-1 text-xs font-medium text-fg-muted transition-colors hover:text-fg"
          data-testid="caller-more"
        >
          {more ? "Less about this customer" : "More about this customer"}{" "}
          <ChevronDown
            size={14}
            className={cn("transition-transform", more && "rotate-180")}
            aria-hidden="true"
          />
        </button>
      )}

      <div className={cn("space-y-3", !more && "hidden")}>
        {earlierOrders.length > 0 && (
          <section aria-label="Earlier orders">
            <h3 className="mb-0.5 px-2 text-caption font-medium text-fg-subtle">
              Earlier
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
                Also ordered as {otherNames.slice(0, 3).join(", ")} — ask who is
                calling.
              </span>
            </li>
          )}
          {card.lastPlace && (
            <li className="flex gap-1.5">
              <Truck size={13} className="mt-px shrink-0" aria-hidden="true" />
              <span>
                Last sent to {card.lastPlace.area}, {card.lastPlace.district}
              </span>
            </li>
          )}
          {card.storeCredit > 0 && (
            <li className="flex gap-1.5">
              <Wallet size={13} className="mt-px shrink-0" aria-hidden="true" />
              <span>Store credit {formatPriceWhole(card.storeCredit)}</span>
            </li>
          )}
          {card.lead && !leadShown && (
            <li className="flex gap-1.5">
              <ShoppingCart
                size={13}
                className="mt-px shrink-0"
                aria-hidden="true"
              />
              <span>
                Stopped at checkout ({formatPriceWhole(card.lead.value)},{" "}
                {timeAgo(card.lead.lastActivityAt)}) ·{" "}
                <Link
                  href={`/admin/orders/new?lead=${card.lead.id}`}
                  className="font-medium text-accent underline-offset-2 hover:underline"
                >
                  Finish order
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
                Chat on {channelLabel(card.conversation.channel)}
                {card.conversation.lastMessageAt
                  ? `, ${timeAgo(card.conversation.lastMessageAt)}`
                  : ""}{" "}
                ·{" "}
                <Link
                  href={`/admin/feedback?open=${card.conversation.id}`}
                  className="font-medium text-accent underline-offset-2 hover:underline"
                >
                  Open chat
                </Link>
              </span>
            </li>
          )}
          {card.lastCall && (
            <li className="flex gap-1.5" data-testid="caller-last-call">
              <Info size={13} className="mt-px shrink-0" aria-hidden="true" />
              <span>
                Last call {timeAgo(card.lastCall.startedAt)}:{" "}
                {card.lastCall.direction === "IN" ? "they called" : "we called"}
                , {PHONE_CALL_RESULT_LABELS[card.lastCall.result].toLowerCase()}
                {card.lastCall.adminName ? ` (${card.lastCall.adminName})` : ""}
                {card.callsToday > 1 ? ` · ${card.callsToday} calls today` : ""}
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
              Customer profile
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
