"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useQuery } from "@tanstack/react-query";
import { CalendarClock, ChevronDown, MessageCircle, Phone, PhoneOff, ShoppingBag, UserX } from "lucide-react";
import {
  CHECKOUT_LEAD_OUTCOME_LABELS,
  ORDER_SOURCE_CHANNEL_LABELS,
  CHECKOUT_LEAD_REASON_LABELS,
  checkoutLeadWhatsAppText,
  leadDeliveryRisk,
  orderSourceLabel,
  toBdInternationalDigits,
  type CheckoutLeadDto,
  type CheckoutLeadSummary,
  type RecordCheckoutLeadActionInput,
  phoneSearchDigits,
  searchTextForms,
} from "@clothing-brand/shared";
import { SearchInput } from "@/components/ui/search-input";
import { Table, TableCell, TableHead, TableHeaderCell, TableRow } from "@/components/ui/table";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { EmptyState, ErrorState } from "@/components/ui/empty-state";
import { Modal } from "@/components/ui/modal";
import { Skeleton } from "@/components/ui/skeleton";
import { SavedViews } from "@/components/admin/filters";
import { ListPage } from "@/components/admin/patterns/list-page";
import { useOrderPermissions } from "@/components/admin/orders/order-domain";
import { useSearchInUrl } from "@/hooks/use-search-in-url";
import { useUrlState } from "@/hooks/use-url-state";
import { urlParam } from "@/lib/url-state";
import * as leadsApi from "@/lib/api/checkout-leads";
import * as settingsApi from "@/lib/api/settings";
import { formatCount, formatPrice, formatStoreDateTime, timeAgo } from "@/lib/format";
import { resolveImageUrl } from "@/lib/image-url";
import { cn } from "@/lib/utils";
import { CallLink } from "@/components/admin/softphone/call-link";
import { StartCallingButton } from "@/components/admin/softphone/start-calling-button";
import { SourceLogo, prettyTag } from "@/components/admin/orders/order-source";
import { LeadDeliveryCheck, LeadOrderHistory, callLaterPicks, leadKeys, useLeadAction, useNotInterested } from "@/components/admin/leads/lead-bits";

/**
 * Incomplete orders (docs/INCOMPLETE_ORDERS.md): shoppers who typed their number at checkout or on a landing page and left
 * without ordering. Start calling opens calling mode — one shopper at a time, best first. The list below is the same
 * queue in the same order (leadCallPriority), for a quick look or a single call; the 30-day report folds into one line.
 */
export default function IncompleteOrdersPage() {
  const [url, setUrl] = useUrlState(LEADS_URL);
  const { view, "f.show": show, open: only } = url;
  const [search, setSearch] = useSearchInUrl(url.q, (q) => setUrl({ q }));
  const perms = useOrderPermissions();
  const list = useQuery({ queryKey: leadKeys.list(view), queryFn: () => leadsApi.listCheckoutLeads(view), refetchInterval: 60_000 });
  const summary = useQuery({ queryKey: leadKeys.summary, queryFn: () => leadsApi.getCheckoutLeadSummary(30) });
  const settings = useQuery({ queryKey: ["settings"], queryFn: settingsApi.getSettings, staleTime: 5 * 60 * 1000 });
  const storeName = settings.data?.settings.storeName ?? "";
  const all = list.data?.leads ?? [];
  const now = Date.now();
  const due = all.filter((l) => new Date(l.nextCallAt).getTime() <= now);
  // A task or a bell from a rule names one of them (docs/RULES.md).
  const leads = only ? all.filter((l) => l.id === only) : all.filter((l) => matchesFilter(l, show, now) && matchesSearch(l, search));
  const counts = Object.fromEntries(LEAD_FILTERS.map((f) => [f.id, all.filter((l) => matchesFilter(l, f.id, now)).length])) as Record<LeadFilter, number>;
  // The server lists due leads best first, so the first due one on screen is who calling mode starts with.
  const nextUpId = view === "open" ? leads.find((l) => new Date(l.nextCallAt).getTime() <= now)?.id : undefined;

  return (
    <ListPage
      title="Incomplete orders"
      description="People who typed their number and left without ordering. Call between 10:00 and 21:00 — three tries at most."
      action={perms.manage && view === "open" && due.length > 0 ? <StartCallingButton queue="leads" count={due.length} /> : undefined}
      filters={
        <div role="tablist" aria-label="Show" className="inline-flex rounded-full bg-accent/[0.05] p-1">
          {(["open", "closed"] as const).map((v) => (
            <button
              key={v}
              role="tab"
              type="button"
              aria-selected={view === v}
              onClick={() => setUrl({ view: v })}
              className={cn("min-h-[36px] rounded-full px-4 text-sm font-medium", view === v ? "bg-surface text-fg shadow-sm" : "text-fg-muted hover:text-fg")}
            >
              {v === "open" ? `To call${list.data && view === "open" ? ` · ${formatCount(due.length)} now` : ""}` : "Closed"}
            </button>
          ))}
        </div>
      }
    >
      {summary.data && <SummaryStrip summary={summary.data} />}

      {all.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Phone or name"
            data-page-search=""
            wrapperClassName="min-w-0 flex-1 basis-48 sm:w-64 sm:flex-none sm:basis-auto"
          />
          <div data-phone-row="" role="group" aria-label="Show" className="flex items-center gap-1.5">
            {LEAD_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={show === f.id}
                onClick={() => setUrl({ "f.show": f.id })}
                className={cn(
                  "min-h-[36px] shrink-0 rounded-full border px-3.5 text-sm",
                  show === f.id ? "border-accent bg-accent text-accent-fg" : "border-line bg-surface text-fg hover:bg-accent/[0.04]",
                )}
              >
                {f.label}
                <span className={cn("ml-1.5 tabular-nums", show === f.id ? "opacity-80" : "text-fg-muted")}>{formatCount(counts[f.id])}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="mb-4 flex items-center gap-1.5 overflow-x-auto py-0.5 empty:hidden [scrollbar-width:none]">
        <SavedViews listKey="leads" keepView />
      </div>

      {only && leads.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-fg-muted">The one from your task.</p>
          <Button variant="outline" size="sm" onClick={() => setUrl({ open: "" })}>
            Show everyone
          </Button>
        </div>
      )}

      {list.isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-36 rounded-2xl" />
          ))}
        </div>
      ) : list.error ? (
        <ErrorState onRetry={() => list.refetch()} />
      ) : only && leads.length === 0 ? (
        <EmptyState
          icon={ShoppingBag}
          variant="bordered"
          title="No longer waiting for a call"
          description="They ordered, or somebody closed it. Closed ones are kept for 30 days."
          action={
            <Button variant="outline" size="sm" onClick={() => setUrl({ open: "" })}>
              Show everyone
            </Button>
          }
        />
      ) : all.length > 0 && leads.length === 0 ? (
        <EmptyState
          icon={ShoppingBag}
          variant="bordered"
          title="No one matches"
          description="Try another phone or name, or show everyone."
          action={
            <Button variant="outline" size="sm" onClick={() => (setSearch(""), setUrl({ q: "", "f.show": "all" }))}>
              Show everyone
            </Button>
          }
        />
      ) : leads.length === 0 ? (
        <EmptyState
          icon={ShoppingBag}
          variant="bordered"
          title={view === "open" ? "Nobody to call right now" : "Nothing closed yet"}
          description={
            view === "open"
              ? "When someone types their number at checkout and leaves, they show up here after 15 minutes."
              : "Leads you close, and the ones that ordered, are listed here."
          }
        />
      ) : (
        <ul className="space-y-3">
          {leads.map((lead) => (
            <LeadCard key={lead.id} lead={lead} storeName={storeName} canAct={perms.manage && view === "open"} nextUp={lead.id === nextUpId} />
          ))}
        </ul>
      )}
    </ListPage>
  );
}

/** The 30-day report as one line; open it for the reasons and where the shoppers came from. */
function SummaryStrip({ summary }: { summary: CheckoutLeadSummary }) {
  const rate = summary.captured ? Math.round((summary.ordered / summary.captured) * 100) : 0;
  return (
    <details className="ui-card group mb-4">
      <summary className="flex min-h-[48px] cursor-pointer list-none items-center gap-3 px-3.5 py-2 text-sm [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1 text-fg-muted">
          <span className="font-medium text-fg">Last 30 days:</span> <span className="tabular-nums">{formatCount(summary.captured)}</span> left ·{" "}
          <span className="tabular-nums font-medium text-fg">{formatCount(summary.ordered)}</span> ordered after all <span className="tabular-nums">({rate}%)</span> ·{" "}
          <span className="tabular-nums font-medium text-fg">{formatPrice(summary.orderedValue)}</span> brought in
        </span>
        <ChevronDown size={16} className="shrink-0 text-fg-muted transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="space-y-4 overflow-x-auto border-t border-line-subtle px-3.5 pb-3 pt-3">
        {summary.reasons.length > 0 && (
          <div>
            <p className="text-xs font-semibold text-fg-muted">Why they said no</p>
            <ul className="mt-1.5 flex flex-wrap gap-1.5">
              {summary.reasons.map((r) => (
                <li key={r.reason} className="rounded-full bg-accent/[0.05] px-2.5 py-1 text-xs text-fg">
                  {CHECKOUT_LEAD_REASON_LABELS[r.reason]} <span className="tabular-nums text-fg-muted">{formatCount(r.count)}</span>
                  {r.own?.length ? <span className="text-fg-muted"> ({r.own.map((o) => `${o.label} ${formatCount(o.count)}`).join(", ")})</span> : null}
                </li>
              ))}
            </ul>
          </div>
        )}
        {summary.byChannel && summary.byChannel.length > 0 && (
          <LeadSourceTable
            caption="Came from"
            rows={summary.byChannel.map((c) => ({
              key: c.channel,
              label:
                c.channel === "unknown" ? (
                  <span className="text-fg-muted">Not known</span>
                ) : (
                  <span className="inline-flex items-center gap-2">
                    <SourceLogo channel={c.channel} size={20} />
                    {ORDER_SOURCE_CHANNEL_LABELS[c.channel]}
                  </span>
                ),
              ...c,
            }))}
          />
        )}
        {summary.bySource.length > 0 && (
          <LeadSourceTable
            caption="Left from"
            rows={summary.bySource.map((s) => ({
              key: `${s.source}:${s.landingSlug ?? ""}`,
              label: s.source === "LANDING" ? `Landing page · ${s.landingSlug ?? "unnamed"}` : "Checkout",
              ...s,
            }))}
          />
        )}
        <p className="text-xs text-fg-muted">“Ordered after all” counts orders placed online or entered here.</p>
      </div>
    </details>
  );
}

function LeadCard({ lead, storeName, canAct, nextUp }: { lead: CheckoutLeadDto; storeName: string; canAct: boolean; nextUp: boolean }) {
  const [asking, setAsking] = useState(false);
  const [laterOpen, setLaterOpen] = useState(false);
  const laterRef = useRef<HTMLButtonElement>(null);
  const act = useLeadAction(lead.id);
  const due = new Date(lead.nextCallAt).getTime() <= Date.now();
  const unavailable = lead.items.filter((i) => !i.available).length;
  const address = [lead.shippingAddressLine, lead.shippingArea, lead.shippingDistrict].filter(Boolean).join(", ");
  const waText = checkoutLeadWhatsAppText(lead, storeName || "আমাদের দোকান", lead.resumeUrl);

  return (
    <li>
      <Card className={cn("p-4 sm:p-5", nextUp && "ring-2 ring-accent/40")} data-testid="lead-card">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            {lead.trafficSource && (
              <span className="mt-0.5" title={lead.trafficSource ? `Came from ${orderSourceLabel(lead.trafficSource)}` : "Source not known"}>
                <SourceLogo channel={lead.trafficSource?.channel ?? "other"} size={36} />
              </span>
            )}
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-2 text-base font-semibold text-fg">
                {lead.name || "No name given"}
                {nextUp && <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-medium text-accent-fg">Next up</span>}
                {lead.complete && <span className="rounded-full bg-success-100 px-2 py-0.5 text-xs font-medium text-success-fg">Gave address</span>}
              </p>
              <p className="mt-0.5 text-sm tabular-nums text-fg-muted">
                {lead.phone} · left {timeAgo(lead.lastActivityAt)}
              </p>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-sm text-fg-muted">
                {lead.trafficSource && <span className="font-medium text-fg">{orderSourceLabel(lead.trafficSource)}</span>}
                {lead.trafficSource && <span aria-hidden="true">·</span>}
                <span>{lead.source === "LANDING" ? `Landing page${lead.landingSlug ? ` (${lead.landingSlug})` : ""}` : "Checkout"}</span>
                {lead.trafficSource?.campaign && (
                  <span className="truncate" title={lead.trafficSource.campaign}>
                    · {prettyTag(lead.trafficSource.campaign)}
                  </span>
                )}
              </p>
              {address && <p className="mt-0.5 text-sm text-fg-muted">{address}</p>}
            </div>
          </div>
          <div className="shrink-0 text-right">
            <p className="text-lg font-semibold tabular-nums text-fg">{formatPrice(lead.value)}</p>
            {lead.status === "OPEN" ? (
              <p className={cn("text-xs", due ? "font-medium text-warning-fg" : "text-fg-muted")}>
                {due ? "Call now" : `Call from ${formatStoreDateTime(lead.nextCallAt)}`}
                {lead.attempts > 0 && ` · ${lead.attempts} unanswered`}
              </p>
            ) : (
              <p className="text-xs text-fg-muted">
                {lead.outcome ? CHECKOUT_LEAD_OUTCOME_LABELS[lead.outcome] : "Closed"}
                {lead.reason ? ` · ${lead.reasonLabel ?? CHECKOUT_LEAD_REASON_LABELS[lead.reason]}` : ""}
              </p>
            )}
          </div>
        </div>

        <ul className="mt-3 flex flex-wrap gap-2">
          {lead.items.map((item) => (
            <li key={item.variantId} className={cn("ui-inset flex items-center gap-2 py-1.5 pl-1.5 pr-3", !item.available && "opacity-60")}>
              <span className="relative h-9 w-9 shrink-0 overflow-hidden rounded-lg bg-surface-muted">
                {item.imageUrl && <Image src={resolveImageUrl(item.imageUrl)} alt="" fill sizes="36px" className="object-cover" />}
              </span>
              <span className="text-sm">
                <span className="font-medium text-fg">{item.productName}</span>
                <span className="text-fg-muted">
                  {[item.size, item.color].filter(Boolean).length ? ` · ${[item.size, item.color].filter(Boolean).join(" / ")}` : ""} × {item.quantity}
                </span>
                {!item.available && <span className="ml-1 text-xs text-danger-fg">sold out</span>}
              </span>
            </li>
          ))}
        </ul>
        {unavailable > 0 && lead.status === "OPEN" && <p className="mt-1.5 text-xs text-fg-muted">Offer another size or colour for the sold-out item.</p>}
        {lead.note && <p className="mt-2 whitespace-pre-line text-xs text-fg-subtle">{lead.note}</p>}

        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <LeadDeliveryCheck lead={lead} canCheck={canAct} />
          <LeadOrderHistory lead={lead} />
        </div>

        {canAct && (
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line-subtle pt-3">
            <CallLink phone={lead.phone} name={lead.name || undefined} className={cn(buttonVariants({ size: "sm" }), "min-h-[40px]")}>
              <Phone size={14} aria-hidden="true" /> Call
            </CallLink>
            <a
              href={`https://wa.me/${toBdInternationalDigits(lead.phone)}?text=${encodeURIComponent(waText)}`}
              target="_blank"
              rel="noreferrer"
              onClick={() => act.mutate({ action: "WHATSAPP_SENT" })}
              className={cn(buttonVariants({ variant: "outline", size: "sm" }), "min-h-[40px]")}
            >
              <MessageCircle size={14} aria-hidden="true" /> WhatsApp
            </a>
            <Link href={`/admin/orders/new?lead=${lead.id}`} className={cn(buttonVariants({ variant: "outline", size: "sm" }), "min-h-[40px]")}>
              <ShoppingBag size={14} aria-hidden="true" /> Create order
            </Link>
            <span className="flex flex-wrap items-center gap-1 sm:ml-auto">
              <Button variant="ghost" size="sm" disabled={act.isPending} onClick={() => act.mutate({ action: "NO_ANSWER" })}>
                <PhoneOff size={14} aria-hidden="true" /> No answer
              </Button>
              <Button ref={laterRef} variant="ghost" size="sm" disabled={act.isPending} aria-haspopup="menu" aria-expanded={laterOpen} onClick={() => setLaterOpen(true)}>
                <CalendarClock size={14} aria-hidden="true" /> Call later
              </Button>
              <Button variant="ghost" size="sm" disabled={act.isPending} onClick={() => setAsking(true)}>
                <UserX size={14} aria-hidden="true" /> Not interested
              </Button>
            </span>
            <DropdownMenu
              open={laterOpen}
              onClose={() => setLaterOpen(false)}
              anchorRef={laterRef}
              label="Call again"
              items={callLaterPicks().map((p) => ({ label: p.label, onClick: () => act.mutate({ action: "CALL_LATER", callAt: p.at }) }))}
            />
          </div>
        )}
      </Card>
      {asking && <NotInterestedDialog busy={act.isPending} onClose={() => setAsking(false)} onSave={(input) => act.mutate(input, { onSuccess: () => setAsking(false) })} />}
    </li>
  );
}

type LeadFilter = "all" | "due" | "address" | "risky";
/** What the page shows lives in the address, so it can be saved as a view (docs/SAVED_VIEWS.md). */
const LEADS_URL = {
  q: urlParam.string(),
  open: urlParam.string(),
  view: urlParam.enum(["open", "closed"], "open"),
  "f.show": urlParam.enum(["all", "due", "address", "risky"], "all"),
};
const LEAD_FILTERS: Array<{ id: LeadFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "due", label: "Call now" },
  { id: "address", label: "Gave address" },
  { id: "risky", label: "Risky" },
];

function matchesFilter(lead: CheckoutLeadDto, filter: LeadFilter, now: number): boolean {
  if (filter === "due") return lead.status === "OPEN" && new Date(lead.nextCallAt).getTime() <= now;
  if (filter === "address") return lead.complete;
  if (filter === "risky") return leadDeliveryRisk(lead.deliveryScore) === "risky" || lead.history.returned + lead.history.cancelled > lead.history.delivered;
  return true;
}

function matchesSearch(lead: CheckoutLeadDto, search: string): boolean {
  const q = search.trim().toLowerCase();
  if (!q) return true;
  const name = (lead.name ?? "").toLowerCase();
  return searchTextForms(q).some((form) => name.includes(form)) || phoneSearchDigits(q).some((digits) => digits.length >= 3 && lead.phone.includes(digits));
}

function NotInterestedDialog({ busy, onClose, onSave }: { busy: boolean; onClose: () => void; onSave: (input: RecordCheckoutLeadActionInput) => void }) {
  const no = useNotInterested();
  return (
    <Modal
      open
      onClose={onClose}
      title="Not interested"
      description="Why didn't they order? It shows in the report, so we can fix the reason."
      widthClassName="max-w-md"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!no.ready} loading={busy} onClick={() => onSave(no.input())}>
            Close lead
          </Button>
        </div>
      }
    >
      {no.fields}
    </Modal>
  );
}

/** One breakdown of the 30-day leads: how many left, how many ordered after all, and what that brought in. */
function LeadSourceTable({
  caption,
  rows,
}: {
  caption: string;
  rows: Array<{ key: string; label: React.ReactNode; captured: number; ordered: number; orderedValue: number }>;
}) {
  return (
    <Table className="min-w-[420px] tabular-nums">
      <TableHead>
        <tr>
          <TableHeaderCell>{caption}</TableHeaderCell>
          <TableHeaderCell align="right">Left</TableHeaderCell>
          <TableHeaderCell align="right">Ordered after all</TableHeaderCell>
          <TableHeaderCell align="right">Brought in</TableHeaderCell>
        </tr>
      </TableHead>
      <tbody>
        {rows.map((s) => (
          <TableRow key={s.key}>
            <TableCell>{s.label}</TableCell>
            <TableCell align="right">{formatCount(s.captured)}</TableCell>
            <TableCell align="right">
              {formatCount(s.ordered)}
              <span className="ml-1 text-xs text-fg-muted">({s.captured ? Math.round((s.ordered / s.captured) * 100) : 0}%)</span>
            </TableCell>
            <TableCell align="right">{formatPrice(s.orderedValue)}</TableCell>
          </TableRow>
        ))}
      </tbody>
    </Table>
  );
}
