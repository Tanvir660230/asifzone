"use client";

import { Table, TableContainer, TableHead, TableHeaderCell } from "@/components/ui/table";
import { useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  XCircle,
  SlidersHorizontal,
  Users,
  UserPlus,
  Phone,
  MessageCircle,
  Send,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  UserX,
} from "lucide-react";
import { BD_ALL_DISTRICTS, LIST_PAGE_SIZES, customerTagEnum, offeredOwnTags, type CustomerTag, toBdInternationalDigits, DISPLAY_LOCALE } from "@clothing-brand/shared";
import { Input } from "@/components/ui/input";
import { SearchInput } from "@/components/ui/search-input";
import { Textarea } from "@/components/ui/textarea";
import { Select } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { ListDetail } from "@/components/ui/list-detail";
import { toast } from "@/components/ui/toast";
import { ListPage } from "@/components/admin/patterns/list-page";
import { TableSkeleton } from "@/components/admin/table-skeleton";
import { PageSizeSelect } from "@/components/admin/page-size-select";
import { Pagination } from "@/components/admin/pagination";
import { SummaryStrip } from "@/components/admin/summary-strip";
import { EmptyState } from "@/components/admin/empty-state";
import { CustomerDetailPanel } from "@/components/admin/customer-detail-panel";
import { SmsComposer } from "@/components/admin/sms-composer";
import { useStickyToolbarHeight } from "@/components/admin/orders/use-sticky-toolbar";
import { SavedViews } from "@/components/admin/filters";
import { useSearchInUrl } from "@/hooks/use-search-in-url";
import { useUrlState } from "@/hooks/use-url-state";
import { urlParam } from "@/lib/url-state";
import * as adminCustomersApi from "@/lib/api/admin-customers";
import type { AdminCustomerListParams } from "@/lib/api/admin-customers";
import { formatPrice, formatPriceWhole, formatStoreDate, countLabel } from "@/lib/format";
import { ApiError } from "@/lib/api-client";
import { cn, ICON_BUTTON_HIT } from "@/lib/utils";
import { OwnFieldFilter } from "@/components/admin/own-fields/own-field-filter";
import { OwnFieldLines } from "@/components/admin/own-fields/own-field-lines";
import { OwnTagChips } from "@/components/admin/own-tags/own-tag-chips";
import { OwnTagPicker, type TaggedRow } from "@/components/admin/own-tags/own-tag-picker";
import { useCapability } from "@/hooks/use-capability";
import { useOwnTags } from "@/hooks/use-own-tags";
import { TAG_META, primaryTag } from "@/lib/customer-tags";
import { useProviderCapabilities } from "@/hooks/use-provider-capabilities";
import { CallLink } from "@/components/admin/softphone/call-link";
import { chipBase, chipOff, chipOn } from "@/components/admin/filters/chip-styles";

/** Segment tabs: the console's one filter chip (components/admin/filters/chip-styles.ts), as on Orders. */
const SEGMENT_BASE = chipBase;
const SEGMENT_ON = chipOn;
const SEGMENT_OFF = chipOff;

const TAG_OPTIONS: CustomerTag[] = [
  "NEW",
  "REPEAT",
  "VIP",
  "HIGH_SPENDER",
  "INACTIVE",
  "SUSPICIOUS",
  "COD_RISK",
  "BLOCKED",
];

type QuickFilter = "noOrders" | "dhaka" | "gazipur" | "last30" | "last90" | null;

const QUICK_FILTERS: Array<{ id: Exclude<QuickFilter, null>; label: string }> = [
  { id: "noOrders", label: "No orders" },
  { id: "dhaka", label: "Dhaka" },
  { id: "gazipur", label: "Gazipur" },
  { id: "last30", label: "Ordered in 30 days" },
  { id: "last90", label: "Ordered in 90 days" },
];

const CUSTOMERS_URL = {
  q: urlParam.string(),
  sort: urlParam.sort(["name", "createdAt", "totalSpent", "totalOrders", "lastOrderAt"]),
  page: urlParam.page(),
  size: urlParam.size(LIST_PAGE_SIZES, 25),
  "f.tag": urlParam.optionalEnum(customerTagEnum.options),
  "f.quick": urlParam.optionalEnum(["noOrders", "dhaka", "gazipur", "last30", "last90"]),
  "f.district": urlParam.string(),
  "f.own": urlParam.string(),
  "f.field": urlParam.string(),
  "f.spend": urlParam.string(),
  "f.orders": urlParam.string(),
};
/** The filters behind "More filters", cleared. */
const NO_MORE_FILTERS = { "f.district": "", "f.own": "", "f.field": "", "f.spend": "", "f.orders": "" };

function quickFilterParams(filter: QuickFilter): Partial<AdminCustomerListParams> {
  switch (filter) {
    case "noOrders":
      return { noOrders: "true" };
    case "dhaka":
      return { district: "Dhaka" };
    case "gazipur":
      return { district: "Gazipur" };
    case "last30":
      return { lastOrderDays: 30 };
    case "last90":
      return { lastOrderDays: 90 };
    default:
      return {};
  }
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "")).toUpperCase();
}

function waLink(phone: string): string {
  return `https://wa.me/${toBdInternationalDigits(phone)}`;
}

/** What the customer's delivered orders came to. Orders still on their way count nothing yet, so a customer with orders but
 * none delivered shows a dash, not a misleading ৳0. */
function SpentValue({ customer }: { customer: { totalSpent: number; totalOrders: number } }) {
  if (customer.totalSpent === 0 && customer.totalOrders > 0) {
    return <span className="font-normal text-fg-subtle" title="No delivered order yet">—</span>;
  }
  return <>{formatPrice(customer.totalSpent)}</>;
}

function CustomerCardSkeleton({ first = false }: { first?: boolean }) {
  return (
    <div className={cn("animate-pulse border-t border-line-subtle p-3.5", first && "border-t-0")}>
      <div className="h-4 w-32 rounded bg-surface-hover" />
      <div className="mt-3 h-3 w-40 rounded bg-surface-muted" />
      <div className="mt-3 h-4 w-full rounded bg-surface-muted" />
    </div>
  );
}

type SortColumn = NonNullable<AdminCustomerListParams["sortBy"]>;

function SortableHeader({
  column,
  sortBy,
  sortDir,
  onSort,
  children,
}: {
  column: SortColumn;
  sortBy: AdminCustomerListParams["sortBy"];
  sortDir: "asc" | "desc";
  onSort: (column: SortColumn) => void;
  children: ReactNode;
}) {
  const active = sortBy === column;
  const Icon = active ? (sortDir === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
  return (
    <button
      type="button"
      onClick={() => onSort(column)}
      className={cn(
        "flex items-center gap-1 whitespace-nowrap font-medium transition-colors",
        active ? "text-fg" : "text-fg-muted hover:text-fg",
      )}
    >
      {children}
      <Icon size={12} className={active ? "text-fg" : "text-line-strong"} />
    </button>
  );
}

export default function CustomersPage() {
  const barRef = useStickyToolbarHeight<HTMLDivElement>();
  const { sms: smsAvailable } = useProviderCapabilities(); // Phase 12 D-4: SMS actions only when SMS is configured
  // Filters, sort and paging live in the address, so a filtered list can be saved, shared and reopened.
  const [url, setUrl] = useUrlState(CUSTOMERS_URL);
  const [search, setSearch] = useSearchInUrl(url.q, (q) => setUrl({ q }));
  const { page, size: pageSize, "f.tag": tag, "f.district": district, "f.own": ownTag, "f.field": ownField, "f.spend": minSpend, "f.orders": minOrders } = url;
  const quickFilter: QuickFilter = url["f.quick"] || null;
  const [drawer, setDrawer] = useState<{ id: string; focusSms?: boolean } | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkSmsOpen, setBulkSmsOpen] = useState(false);
  const [bulkSmsBody, setBulkSmsBody] = useState("");

  const [addCustomerOpen, setAddCustomerOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newNotes, setNewNotes] = useState("");

  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const ownTagOptions = offeredOwnTags(useOwnTags(), "customers");
  const canTag = useCapability("customers.manage");

  const sortBy = url.sort?.column;
  const sortDir = url.sort?.dir ?? "desc";
  const ariaSortFor = (column: SortColumn) => (sortBy === column ? (sortDir === "asc" ? "ascending" : "descending") : "none");

  function toggleSort(column: SortColumn) {
    setUrl({ sort: { column, dir: sortBy === column && sortDir === "asc" ? "desc" : "asc" } });
  }

  const filterParams: AdminCustomerListParams = {
    tag: tag || undefined,
    ownTag: ownTag || undefined,
    ownField: ownField || undefined,
    ...quickFilterParams(quickFilter),
    district: district || undefined,
    minSpend: Number(minSpend) > 0 ? Number(minSpend) : undefined,
    minOrders: Number(minOrders) >= 1 ? Math.floor(Number(minOrders)) : undefined,
    sortBy,
    sortDir: sortBy ? sortDir : undefined,
  };
  const activeMoreFiltersCount = [district, ownTag, ownField, minSpend, minOrders].filter(Boolean).length;
  const hasActiveFilters = Boolean(url.q || tag || quickFilter || activeMoreFiltersCount > 0);

  function clearAllFilters() {
    setSearch("");
    setUrl({ q: "", "f.tag": "", "f.quick": "", ...NO_MORE_FILTERS });
  }

  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ["admin-customers", { page, pageSize, search: url.q, filterParams }],
    queryFn: ({ signal }) =>
      adminCustomersApi.listCustomers({ page, pageSize, search: url.q || undefined, ...filterParams }, { signal }),
    placeholderData: (prev) => prev,
  });

  const { data: stats } = useQuery({
    queryKey: ["admin-customer-stats"],
    queryFn: adminCustomersApi.getCustomerStats,
  });

  const items = data?.items ?? [];
  // A selection can span pages: rows seen earlier are remembered, so tagging knows what they carry.
  const seen = useRef(new Map<string, TaggedRow>());
  for (const c of items) seen.current.set(c.id, { id: c.id, ownTags: c.ownTags });
  const selectedRows = Array.from(selected, (id) => seen.current.get(id) ?? { id });
  const totalPages = data ? Math.max(1, Math.ceil(data.total / pageSize)) : 1;
  const allSelected = items.length > 0 && items.every((c) => selected.has(c.id));

  function selectQuickFilter(filter: Exclude<QuickFilter, null>) {
    setUrl({ "f.quick": quickFilter === filter ? "" : filter });
  }

  function toggleAll() {
    setSelected(allSelected ? new Set() : new Set(items.map((c) => c.id)));
  }

  function toggleOne(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const bulkSmsMutation = useMutation({
    mutationFn: () => adminCustomersApi.sendBulkSms(Array.from(selected), bulkSmsBody),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["admin-customers"] });
      queryClient.invalidateQueries({ queryKey: ["admin-customer-stats"] });
      if (result.failed === 0) {
        toast.success(`Sent to ${countLabel(result.sent, "customer")}${result.skipped ? `, ${result.skipped} skipped (no phone)` : ""}`);
      } else {
        toast.error(`${result.sent} sent, ${result.failed} failed${result.skipped ? `, ${result.skipped} skipped` : ""}`);
      }
      setBulkSmsOpen(false);
      setBulkSmsBody("");
      setSelected(new Set());
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : "Bulk SMS failed"),
  });

  function resetAddCustomerForm() {
    setNewName("");
    setNewPhone("");
    setNewEmail("");
    setNewNotes("");
  }

  const addCustomerMutation = useMutation({
    mutationFn: () =>
      adminCustomersApi.createCustomer({
        name: newName.trim(),
        phone: newPhone.trim(),
        email: newEmail.trim() || null,
        adminNotes: newNotes.trim() || null,
      }),
    onSuccess: ({ customer }) => {
      queryClient.invalidateQueries({ queryKey: ["admin-customers"] });
      queryClient.invalidateQueries({ queryKey: ["admin-customer-stats"] });
      toast.success(`Added ${customer.name}`);
      setAddCustomerOpen(false);
      resetAddCustomerForm();
      setDrawer({ id: customer.id });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : "Couldn't add customer"),
  });

  // Shared between the desktop table row and the mobile card (below) so the two views can't drift —
  // same reasoning as the Orders admin page's renderStatusCell/renderRowActions split.
  function renderTagBadge(customer: (typeof items)[number]) {
    const tone = primaryTag(customer.tags);
    const toneMeta = tone ? TAG_META[tone] : null;
    // A chip only where it helps decide (ChatGPT consultation 5): "New" is nearly every row, so it is plain quiet text.
    if (tone === "NEW") return <span className="text-xs text-fg-muted">New</span>;
    return toneMeta ? (
      <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium", toneMeta.className)}>
        <toneMeta.icon size={11} /> {toneMeta.label}
      </span>
    ) : (
      <span className="text-xs text-fg-subtle">—</span>
    );
  }

  /** Message and call. Tapping the name opens the customer, so there is no separate "view" button. */
  function renderRowActions(customer: (typeof items)[number]) {
    return (
      <>
        {customer.phone && (
          <>
            <button
              hidden={!smsAvailable}
              onClick={() => setDrawer({ id: customer.id, focusSms: true })}
              className={cn(ICON_BUTTON_HIT, "text-fg-muted hover:text-info-fg")}
              aria-label="Send SMS"
              title="Send SMS"
            >
              <Send size={16} />
            </button>
            <a
              href={waLink(customer.phone)}
              target="_blank"
              rel="noreferrer"
              className={cn(ICON_BUTTON_HIT, "text-fg-muted hover:text-success-fg")}
              aria-label="WhatsApp"
              title="WhatsApp"
            >
              <MessageCircle size={16} />
            </a>
            <CallLink
              phone={customer.phone}
              name={customer.name}
              className={cn(ICON_BUTTON_HIT, "text-fg-muted hover:text-fg")}
              aria-label="Call"
              title="Call"
            >
              <Phone size={16} />
            </CallLink>
          </>
        )}
      </>
    );
  }

  return (
    <ListPage
      title="Customers"
      titleInBar
      description="Everyone who ordered or signed up: their orders, delivery record and messages."
      action={
        <Button size="sm" onClick={() => setAddCustomerOpen(true)}>
          <UserPlus size={14} /> Add customer
        </Button>
      }
      tabs={false}
    >
      {/* Phones: the figures are one quiet line, so the list starts on the first screen. */}
      <p className="-mt-1 min-h-5 text-sm tabular-nums text-fg-muted sm:hidden">
        {stats && `${countLabel(stats.totalCustomers, "customer")} · ${stats.newThisMonth.toLocaleString(DISPLAY_LOCALE)} new this month · ${stats.repeatCustomers.toLocaleString(DISPLAY_LOCALE)} repeat`}
      </p>
      <div className="max-sm:hidden">
      <SummaryStrip
        loading={!stats}
        figures={[
          { label: "Total customers", value: stats?.totalCustomers.toLocaleString(DISPLAY_LOCALE) },
          { label: "New this month", value: stats?.newThisMonth.toLocaleString(DISPLAY_LOCALE) },
          { label: "Repeat customers", value: stats?.repeatCustomers.toLocaleString(DISPLAY_LOCALE) },
          // VIP and Inactive are the filter chips right below; six figures made the strip a wall (design programme 2026-12-24)
          { label: "Delivered sales, all time", value: stats ? formatPriceWhole(stats.lifetimeRevenue) : null, tone: "accent" },
        ]}
      />
      </div>

      {/* Fully opaque, not `.glass` — same reasoning as notification-bell.tsx and the Orders page's
          equivalent bar: this floats over the scrolling customer rows, and translucency there let
          row text visibly bleed/cut through the bar's bottom edge as it scrolled underneath. */}
      <div ref={barRef} className="sticky top-chrome z-10 -mx-4 space-y-3 border-b border-line bg-canvas px-4 pb-3 pt-3 sm:-mx-page sm:px-page">
        {/* Search, more filters, page size — the same toolbar row as the Orders list. */}
        <div className="flex flex-wrap items-center gap-2.5">
          <SearchInput
            wrapperClassName="min-w-0 flex-1 basis-40 sm:w-72 sm:flex-none sm:basis-auto"
            placeholder="Name, phone, email or order"
            aria-label="Search customers"
            value={search}
            onChange={setSearch}
          />
          <Button variant="outline" size="sm" onClick={() => setShowMoreFilters((v) => !v)} aria-expanded={showMoreFilters} aria-label="More filters" className="max-sm:h-11 max-sm:px-3.5">
            <SlidersHorizontal size={16} aria-hidden="true" />
            <span className="max-sm:hidden">More filters</span>
            {activeMoreFiltersCount > 0 && (
              <span className="rounded-full bg-accent px-1.5 text-xs font-semibold text-accent-fg">{activeMoreFiltersCount}</span>
            )}
          </Button>
          {/* Phones: the title is in the top bar, so adding a customer sits here, beside the search. */}
          <Button className="h-11 w-11 px-0 md:hidden" onClick={() => setAddCustomerOpen(true)} aria-label="Add customer">
            <UserPlus size={18} aria-hidden="true" />
          </Button>
          {/* Phones keep the default page size; the row stays search + Filters. */}
          <div className="ml-auto max-sm:hidden">
            <PageSizeSelect
              value={pageSize}
              onChange={(size) => setUrl({ size })}
            />
          </div>
        </div>

        {/* Phones: tags and views share one row that swipes. */}
        <div className="space-y-3 max-sm:flex max-sm:items-center max-sm:gap-1.5 max-sm:space-y-0 max-sm:overflow-x-auto max-sm:[scrollbar-width:none]">
        {/* Segments: the customer tags as quiet tabs (the colour stays on each row's tag). */}
        <div role="group" aria-label="Filter by tag" className="flex flex-nowrap items-center gap-1 overflow-x-auto py-0.5 max-sm:shrink-0 max-sm:overflow-visible">
          <button
            type="button"
            aria-pressed={!tag}
            onClick={() => setUrl({ "f.tag": "" })}
            className={cn(SEGMENT_BASE, !tag ? SEGMENT_ON : SEGMENT_OFF)}
          >
            All
          </button>
          {TAG_OPTIONS.map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={tag === t}
              onClick={() => setUrl({ "f.tag": tag === t ? "" : t })}
              className={cn(SEGMENT_BASE, tag === t ? SEGMENT_ON : SEGMENT_OFF)}
            >
              {TAG_META[t].label}
            </button>
          ))}
        </div>

        {/* Views: one-click slices of the list. */}
        <div role="group" aria-label="Quick filters" className="flex flex-nowrap items-center gap-1.5 overflow-x-auto py-0.5 max-sm:shrink-0 max-sm:overflow-visible max-sm:border-l max-sm:border-line max-sm:pl-2.5">
          <span className="mr-1 shrink-0 text-sm font-medium text-fg-muted max-sm:sr-only">Views</span>
          {QUICK_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={quickFilter === f.id}
              onClick={() => selectQuickFilter(f.id)}
              className={cn(
                "flex h-8 shrink-0 items-center rounded-full border px-3 text-sm font-medium transition-colors duration-fast ease-smooth",
                quickFilter === f.id ? "border-accent bg-accent text-accent-fg" : "border-line bg-surface text-fg hover:border-line-strong",
              )}
            >
              {f.label}
            </button>
          ))}
          <SavedViews listKey="customers" />
        </div>

        </div>

        {showMoreFilters && (
          <div className={cn("ui-card grid grid-cols-1 gap-3 p-4", ownTagOptions.length > 0 ? "sm:grid-cols-4" : "sm:grid-cols-3")}>
            <div>
              <label className="mb-1 block text-xs font-medium text-fg-muted">District</label>
              <Select
                value={district}
                onChange={(e) => setUrl({ "f.district": e.target.value })}
              >
                <option value="">Any</option>
                {BD_ALL_DISTRICTS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </Select>
            </div>
            {ownTagOptions.length > 0 && (
              <div>
                <label htmlFor="customers-own-tag" className="mb-1 block text-xs font-medium text-fg-muted">Your tag</label>
                <Select
                  id="customers-own-tag"
                  value={ownTag}
                  onChange={(e) => setUrl({ "f.own": e.target.value })}
                >
                  <option value="">Any</option>
                  {ownTagOptions.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </Select>
              </div>
            )}
            <OwnFieldFilter
              place="customers"
              idPrefix="customers"
              value={ownField}
              onChange={(v) => setUrl({ "f.field": v })}
              wrap={(label, id, control) => (
                <div>
                  <label htmlFor={id} className="mb-1 block text-xs font-medium text-fg-muted">{label}</label>
                  {control}
                </div>
              )}
            />
            <div>
              <label className="mb-1 block text-xs font-medium text-fg-muted">Min. total spend</label>
              <Input
                type="number"
                min={0}
                placeholder="e.g. 5000"
                value={minSpend}
                onChange={(e) => setUrl({ "f.spend": e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-fg-muted">Min. orders</label>
              <Input
                type="number"
                min={0}
                placeholder="e.g. 2"
                value={minOrders}
                onChange={(e) => setUrl({ "f.orders": e.target.value })}
              />
            </div>
            {activeMoreFiltersCount > 0 && (
              <div className="flex items-end sm:col-span-full">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setUrl(NO_MORE_FILTERS)}
                >
                  <XCircle size={14} /> Clear filters
                </Button>
              </div>
            )}
          </div>
        )}

        {selected.size > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface px-3.5 py-2.5 text-sm shadow-float animate-fade-in">
            <span className="flex items-center gap-1.5 font-medium text-fg">
              <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1.5 text-xs font-semibold text-accent-fg">
                {selected.size}
              </span>
              selected
            </span>
            {smsAvailable && (
              <Button variant="outline" size="sm" onClick={() => setBulkSmsOpen(true)}>
                <Send size={14} /> Send SMS
              </Button>
            )}
            {canTag && (
              <OwnTagPicker
                kind="customers"
                rows={selectedRows}
                onApplied={(t, on) => {
                  for (const row of selectedRows) {
                    const others = (row.ownTags ?? []).filter((x) => x.id !== t.id);
                    seen.current.set(row.id, { id: row.id, ownTags: on ? [...others, t] : others });
                  }
                }}
              />
            )}
            <button
              onClick={() => setSelected(new Set())}
              className={cn(ICON_BUTTON_HIT, "ml-auto text-fg-subtle hover:text-fg")}
              aria-label="Clear selection"
            >
              <XCircle size={16} />
            </button>
          </div>
        )}
      </div>

      {/* The customer opens beside the list on a tablet, in the drawer on phones and desktops. */}
      <ListDetail
        openKey={drawer?.id ?? null}
        onClose={() => setDrawer(null)}
        title="Customer details"
        widthClassName="max-w-2xl"
        list={
          <>
      {/* No bounded inner scroll box here — nesting a second vertical-scroll region inside the
          already-scrolling page made the mouse wheel scroll this small box first before the page
          would move, which read as broken/janky (see the same fix on the Orders page).
          sm and up: the table below. Below sm: a card list (below that). */}
      <TableContainer className="mt-4 hidden lg:block group-data-[split]/split:hidden">
        <Table>
            <TableHead>
              <tr>
                <TableHeaderCell className="w-10">
                  <Checkbox checked={allSelected} onChange={toggleAll} aria-label="Select all" />
                </TableHeaderCell>
                {/* z-[1], matching the frozen column's <td> below and the identical pattern on the
                    Products page — not z-20: that tied with the sticky filter bar above (z-10) and
                    the app shell header (z-20) in the same stacking context, so as this non-sticky
                    header row scrolled past them, it painted in FRONT of both instead of being
                    covered by them, showing up as a floating box overlapping the tabs/header. */}
                <TableHeaderCell aria-sort={ariaSortFor("name")} className="sticky left-0 z-[1] bg-surface">
                  <SortableHeader column="name" sortBy={sortBy} sortDir={sortDir} onSort={toggleSort}>
                    Customer
                  </SortableHeader>
                </TableHeaderCell>
                <TableHeaderCell>Phone</TableHeaderCell>
                <TableHeaderCell className="hidden 2xl:table-cell">Email</TableHeaderCell>
                <TableHeaderCell aria-sort={ariaSortFor("totalOrders")}>
                  <div className="flex justify-end">
                    <SortableHeader column="totalOrders" sortBy={sortBy} sortDir={sortDir} onSort={toggleSort}>
                      Orders
                    </SortableHeader>
                  </div>
                </TableHeaderCell>
                <TableHeaderCell aria-sort={ariaSortFor("totalSpent")}>
                  <div className="flex justify-end">
                    <SortableHeader column="totalSpent" sortBy={sortBy} sortDir={sortDir} onSort={toggleSort}>
                      Delivered
                    </SortableHeader>
                  </div>
                </TableHeaderCell>
                <TableHeaderCell aria-sort={ariaSortFor("lastOrderAt")}>
                  <SortableHeader column="lastOrderAt" sortBy={sortBy} sortDir={sortDir} onSort={toggleSort}>
                    Last Order
                  </SortableHeader>
                </TableHeaderCell>
                <TableHeaderCell>Status</TableHeaderCell>
                <TableHeaderCell className="hidden whitespace-nowrap 2xl:table-cell">Last SMS</TableHeaderCell>
                <TableHeaderCell align="right">Actions</TableHeaderCell>
              </tr>
            </TableHead>
            <tbody>
              {isLoading && <TableSkeleton rows={6} cols={10} />}
              {!isLoading && items.length === 0 && (
                <tr>
                  <td colSpan={10} className="p-0">
                    {hasActiveFilters ? (
                      <EmptyState
                        icon={UserX}
                        title="No customers match your filters"
                        description="Try adjusting or clearing your search and filters."
                        testId="customers-empty-filtered"
                        action={
                          <button onClick={clearAllFilters} className="text-sm text-info-fg hover:underline">
                            Clear all filters
                          </button>
                        }
                      />
                    ) : (
                      <EmptyState icon={Users} title="No customers yet" description="Accounts will show up here as people register or check out." />
                    )}
                  </td>
                </tr>
              )}
              {items.map((customer) => {
                return (
                  <tr
                    key={customer.id}
                    data-testid="customer-row"
                    className="group border-t border-line-subtle transition-colors duration-150 ease-smooth hover:bg-surface-muted/60"
                  >
                    <td className="px-4 py-3.5">
                      <Checkbox
                        checked={selected.has(customer.id)}
                        onChange={() => toggleOne(customer.id)}
                        aria-label={`Select ${customer.name}`}
                      />
                    </td>
                    <td className="sticky left-0 z-[1] bg-surface px-4 py-3.5 group-hover:bg-surface-muted">
                      <button
                        onClick={() => setDrawer({ id: customer.id })}
                        className="flex items-center gap-3 text-left"
                      >
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-surface-hover text-xs font-semibold text-fg">
                          {initials(customer.name)}
                        </span>
                        <span className="max-w-[180px] truncate whitespace-nowrap font-medium text-fg hover:text-info-fg hover:underline" title={customer.name}>{customer.name}</span>
                      </button>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-fg-muted">{customer.phone ?? "—"}</td>
                    <td className="hidden max-w-[220px] truncate px-4 py-3.5 text-fg-muted 2xl:table-cell" title={customer.email ?? undefined}>{customer.email ?? "—"}</td>
                    <td className={cn("px-4 py-3.5 text-right tabular-nums", customer.totalOrders ? "text-fg" : "text-fg-subtle")}>{customer.totalOrders}</td>
                    <td className="px-4 py-3.5 text-right font-medium tabular-nums text-fg"><SpentValue customer={customer} /></td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-fg-muted">
                      {customer.lastOrderAt ? formatStoreDate(customer.lastOrderAt) : "—"}
                    </td>
                    <td className="px-4 py-3.5">
                      <span className="flex flex-col items-start gap-1">
                        {renderTagBadge(customer)}
                        <OwnTagChips tags={customer.ownTags} max={2} />
                        <OwnFieldLines fields={customer.ownFields} />
                      </span>
                    </td>
                    <td className="hidden whitespace-nowrap px-4 py-3.5 text-fg-muted 2xl:table-cell">
                      {customer.lastSmsSentAt ? formatStoreDate(customer.lastSmsSentAt) : "—"}
                    </td>
                    <td className="px-4 py-3.5">
                      {/* gap-4 = the icons' -m-2 hit areas side by side, never overlapping (WCAG 2.5.8). */}
                      <div className="flex justify-end gap-4">{renderRowActions(customer)}</div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
        </Table>
      </TableContainer>

      {/* Below sm: one continuous bordered list instead of the table above — same card-list pattern
          (and same reasoning: the sticky filter zone scrolls over it, so no floating-card shadow
          gets awkwardly clipped mid-scroll) as the Orders admin page. */}
      <div className="ui-card mt-3 overflow-hidden lg:hidden group-data-[split]/split:block">
        {isLoading && Array.from({ length: 4 }).map((_, i) => <CustomerCardSkeleton key={i} first={i === 0} />)}
        {!isLoading && items.length === 0 && (
          hasActiveFilters ? (
            <EmptyState
              icon={UserX}
              title="No customers match your filters"
              description="Try adjusting or clearing your search and filters."
              testId="customers-empty-filtered"
              action={
                <button onClick={clearAllFilters} className="text-sm text-info-fg hover:underline">
                  Clear all filters
                </button>
              }
            />
          ) : (
            <EmptyState icon={Users} title="No customers yet" description="Accounts will show up here as people register or check out." />
          )
        )}
        {!isLoading && items.length > 0 && (
          <div className="flex items-center gap-2 border-b border-line-subtle px-3.5 py-2 text-xs text-fg-muted">
            <Checkbox checked={allSelected} onChange={toggleAll} aria-label="Select all" />
            Select all on this page
          </div>
        )}
        {items.map((customer) => (
          <div key={customer.id} data-testid="customer-row" data-detail-key={customer.id} className={cn("scroll-mb-4 scroll-mt-[calc(var(--density-chrome)+var(--orders-toolbar-h,0px)+1rem)] border-t border-line-subtle p-3.5 first:border-t-0", drawer?.id === customer.id && "bg-accent/[0.035]")}>
            <div className="flex items-center gap-2.5">
              <Checkbox
                checked={selected.has(customer.id)}
                onChange={() => toggleOne(customer.id)}
                aria-label={`Select ${customer.name}`}
              />
              <button onClick={() => setDrawer({ id: customer.id })} className="flex min-w-0 flex-1 items-center gap-2.5 text-left">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-hover text-xs font-semibold text-fg">
                  {initials(customer.name)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-fg">{customer.name}</span>
                  <span className="block truncate text-xs text-fg-subtle">{customer.phone ?? customer.email ?? "—"}</span>
                </span>
              </button>
              <span className="shrink-0 text-right font-medium tabular-nums text-fg"><SpentValue customer={customer} /></span>
            </div>

            {/* One line under the name, starting where the name starts (box 16 + gap + avatar 32 + gap): order history, tag, then
                the contact buttons — no ruled-off rows. */}
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 pl-[4.25rem] text-xs text-fg-muted">
              <span className="min-w-0">
                {customer.totalOrders === 0
                  ? "No orders yet"
                  : `${customer.totalOrders} order${customer.totalOrders === 1 ? "" : "s"}${customer.lastOrderAt ? ` · last ${formatStoreDate(customer.lastOrderAt)}` : ""}`}
              </span>
              {/* "No orders yet" already says new */}
              {primaryTag(customer.tags) !== "NEW" && renderTagBadge(customer)}
              <OwnTagChips tags={customer.ownTags} max={2} />
              <OwnFieldLines fields={customer.ownFields} />
              {/* SMS is in the customer itself; the card keeps WhatsApp and call, so tag and buttons stay on one line. */}
              <span className="ml-auto flex items-center gap-4 pr-1 [&>button]:hidden">{renderRowActions(customer)}</span>
            </div>
          </div>
        ))}
      </div>

      <Pagination page={page} totalPages={totalPages} onChange={(p) => setUrl({ page: p })} />
          </>
        }
      >
        {drawer && (
          <CustomerDetailPanel
            customerId={drawer.id}
            onClose={() => setDrawer(null)}
            variant="drawer"
            focusSms={drawer.focusSms}
          />
        )}
      </ListDetail>

      <Modal open={bulkSmsOpen} onClose={() => setBulkSmsOpen(false)} title={`Send SMS to ${countLabel(selected.size, "customer")}`}>
        <div className="space-y-4">
          <SmsComposer
            value={bulkSmsBody}
            onChange={setBulkSmsBody}
            previewContext={(() => {
              const first = items.find((c) => selected.has(c.id));
              return first
                ? { name: first.name, phone: first.phone, totalSpent: first.totalSpent, lastOrderAt: first.lastOrderAt }
                : undefined;
            })()}
            previewLabel="first selected customer — each recipient gets their own name/spend filled in"
          />
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => setBulkSmsOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={!bulkSmsBody.trim() || bulkSmsMutation.isPending}
              onClick={() => bulkSmsMutation.mutate()}
            >
              <Send size={14} /> Send to {selected.size}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={addCustomerOpen}
        onClose={() => {
          setAddCustomerOpen(false);
          resetAddCustomerForm();
        }}
        title="Add customer"
      >
        <div className="space-y-4">
          <p className="text-sm text-fg-muted">
            For someone who messaged you directly instead of ordering through the site — you can place orders for
            them once they&rsquo;re saved here.
          </p>
          <div>
            <label className="mb-1 block text-xs font-medium text-fg-muted">Name</label>
            <Input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Full name" autoFocus />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-fg-muted">Phone</label>
            <Input value={newPhone} onChange={(e) => setNewPhone(e.target.value)} placeholder="01XXXXXXXXX" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-fg-muted">Email (optional)</label>
            <Input
              type="email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="name@example.com"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-fg-muted">Notes (optional)</label>
            <Textarea
              value={newNotes}
              onChange={(e) => setNewNotes(e.target.value)}
              rows={3}
              placeholder="How you know them, what they're interested in, etc."
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setAddCustomerOpen(false);
                resetAddCustomerForm();
              }}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={!newName.trim() || !newPhone.trim() || addCustomerMutation.isPending}
              onClick={() => addCustomerMutation.mutate()}
            >
              <UserPlus size={14} /> Add customer
            </Button>
          </div>
        </div>
      </Modal>
    </ListPage>
  );
}
