"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { FilterChip, SavedViews } from "@/components/admin/filters";
import { writeStockQuery } from "@/components/admin/stock/stock-url";
import { useInfiniteQuery } from "@tanstack/react-query";
import { ArrowUpDown, PauseCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { SegmentedControl } from "@/components/ui/tabs";
import { getErrorMessage } from "@/lib/api-client";
import type { StockGroupKey } from "@/lib/api/stock";
import { listStockItems, smartKeys, type StockListItem, type StockSort, type StockStatus } from "@/lib/api/stock-smart";
import { formatPriceWhole } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Highlight, ItemThumb } from "./item-thumb";
import { figureOf, quickActionOf, type QuickAction } from "./stock-search-box";
import { num, spacedUnit, variantWords } from "./stock-shared";
import { UiText, useUiWords } from "@/components/ui/ui-text";

/**
 * Every stock item in one list (docs/STOCK_HUB.md §7), each with its picture, what needs doing, value/pace and how long
 * it lasts — searched (the box above), filtered, sorted and paged on the server so it reads the same with 20 or 2,000
 * items. Status, kind, sort and idle filters live in the URL.
 */

const PAGE = 50;
type StatusFilter = StockStatus | "ALL";
type GroupFilter = StockGroupKey | "ALL";

const STATUSES_ALL = ["ALL", "NEEDS_FILL", "OUT", "LOW", "OK", "EMPTY"] as const;
const GROUPS_ALL = ["ALL", "FILL_TO_ORDER", "MATERIAL", "FINISHED"] as const;
const SORTS_ALL = ["urgency", "days_asc", "value_desc", "pace_desc", "stock_asc", "name_asc"] as const;

const STATUS_LABEL: Record<StatusFilter, string> = { ALL: "All", NEEDS_FILL: "Owed", OUT: "Out", LOW: "Running low", OK: "OK", EMPTY: "None in stock" };
const GROUP_LABEL: Record<StockGroupKey, string> = { FILL_TO_ORDER: "Attar", MATERIAL: "Materials", FINISHED: "Products" };

function StatusPill({ item }: { item: StockListItem }) {
  // sold past the shelf: an attar size waits to be filled, a bought item waits for stock
  if (item.status === "NEEDS_FILL") return item.group === "FILL_TO_ORDER" ? <Badge variant="info"><UiText>Fill {num(item.figures.owed)}</UiText></Badge> : <Badge variant="danger"><UiText>Owed {num(item.figures.owed)}</UiText></Badge>;
  if (item.status === "OUT") return <Badge variant="danger"><UiText>Out</UiText></Badge>;
  if (item.status === "LOW") return <Badge variant="warning"><UiText>Running low</UiText></Badge>;
  if (item.status === "EMPTY") return <Badge variant="outline"><UiText>None in stock</UiText></Badge>;
  return <Badge variant="neutral"><UiText>OK</UiText></Badge>;
}

function isIdleItem(i: StockListItem): boolean {
  return i.group !== "FILL_TO_ORDER" && i.stock > 0 && (i.usedPerDay ?? 0) <= 0 && i.reserved === 0;
}

/** How long it lasts against the days of stock it should keep: a full bar is a full cover. Nothing to show without use. */
function Lasts({ item, compact = false }: { item: StockListItem; compact?: boolean }) {
  const words = useUiWords();
  if (item.group === "FILL_TO_ORDER" || item.daysLeft === null) {
    return <span className="text-xs text-fg-subtle"><UiText>{item.group === "FILL_TO_ORDER" ? "" : "no 30d use"}</UiText></span>;
  }
  const share = Math.max(0, Math.min(1, item.daysLeft / Math.max(1, item.settings.coverDays)));
  const tone = item.status === "OUT" || item.daysLeft === 0 ? "bg-danger-600" : item.daysLeft <= item.settings.leadTimeDays + 7 ? "bg-warning-600" : "bg-success-600";
  return (
    <span className="inline-flex items-center gap-1.5" title={words(`${num(item.daysLeft)} days at the last 30 days' pace`)}>
      <span className={cn("h-1.5 overflow-hidden rounded-full bg-accent/[0.07]", compact ? "w-10" : "w-12")} aria-hidden="true">
        <span className={cn("block h-full origin-left rounded-full", tone)} style={{ transform: `scaleX(${share})` }} />
      </span>
      <span className="whitespace-nowrap text-xs tabular-nums text-fg-muted"><UiText>{item.daysLeft === 0 ? (item.figures.freeToSell > 0 ? "under a day" : "none left") : `${num(item.daysLeft)}d`}</UiText></span>
    </span>
  );
}

const shortMaterial = (material: string, product: string) => material.replace(new RegExp(`\\s*—\\s*${product.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*`, "i"), "").trim() || material;

function metaOf(i: StockListItem): string {
  if (i.group === "FILL_TO_ORDER") return [spacedUnit(variantWords(i)), "attar", i.limitedBy ? `${shortMaterial(i.limitedBy.name, i.productName).toLowerCase()} runs out first` : null].filter(Boolean).join(" · ");
  if (i.group === "MATERIAL") return "Material";
  return variantWords(i) === i.sku ? "Product" : variantWords(i);
}

function paceOf(i: StockListItem): string | null {
  if (!i.usedPerDay || i.usedPerDay <= 0) return null;
  const rounded = i.usedPerDay >= 10 ? Math.round(i.usedPerDay) : Math.round(i.usedPerDay * 10) / 10;
  return `${num(rounded)}/d`;
}

export function StockList({
  hasFillToOrder,
  showCost = false,
  q,
  selectedId,
  onOpen,
  onQuickAction,
}: {
  hasFillToOrder: boolean;
  showCost?: boolean;
  q: string;
  selectedId: string | null;
  onOpen: (item: StockListItem) => void;
  onQuickAction?: (item: StockListItem, action: QuickAction) => void;
}) {
  const words = useUiWords();
  // Status, kind, sort and idle filters live in the URL (?status=&kind=&sort=&idle=1),
  // synced bidirectionally so Back, shared links and top KPI cards all stay consistent.
  const params = useSearchParams();
  const readEnum = <T extends string>(key: string, allowed: readonly T[], fallback: T): T => {
    const v = params.get(key) as T | null;
    return v && allowed.includes(v) ? v : fallback;
  };
  const urlStatus = readEnum<StatusFilter>("status", STATUSES_ALL, "ALL");
  const urlGroup = readEnum<GroupFilter>("kind", GROUPS_ALL, "ALL");
  const urlSort = readEnum<StockSort>("sort", SORTS_ALL, "urgency");
  const urlIdle = params.get("idle") === "1";

  const [status, setStatus] = useState<StatusFilter>(urlStatus);
  const [group, setGroup] = useState<GroupFilter>(urlGroup);
  const [sort, setSort] = useState<StockSort>(urlSort);
  const [idle, setIdle] = useState<boolean>(urlIdle);

  useEffect(() => { setStatus(urlStatus); }, [urlStatus]);
  useEffect(() => { setGroup(urlGroup); }, [urlGroup]);
  useEffect(() => { setSort(urlSort); }, [urlSort]);
  useEffect(() => { setIdle(urlIdle); }, [urlIdle]);

  function pushUrl(nextPatch: { status?: StatusFilter; group?: GroupFilter; sort?: StockSort; idle?: boolean }) {
    const nextStatus = nextPatch.status ?? status;
    const nextGroup = nextPatch.group ?? group;
    const nextSort = nextPatch.sort ?? sort;
    const nextIdle = nextPatch.idle ?? idle;
    if (nextPatch.status !== undefined) setStatus(nextStatus);
    if (nextPatch.group !== undefined) setGroup(nextGroup);
    if (nextPatch.sort !== undefined) setSort(nextSort);
    if (nextPatch.idle !== undefined) setIdle(nextIdle);

    writeStockQuery((next) => {
      const put = (k: string, v: string, empty: string) => (v && v !== empty ? next.set(k, v) : next.delete(k));
      put("status", nextStatus, "ALL");
      put("kind", nextGroup, "ALL");
      put("sort", nextSort, "urgency");
      if (nextIdle) next.set("idle", "1");
      else next.delete("idle");
    });
  }

  const effectiveSort: StockSort = !showCost && sort === "value_desc" ? "urgency" : sort;
  const filters = {
    status: status === "ALL" ? undefined : status,
    group: group === "ALL" ? undefined : group,
    sort: effectiveSort === "urgency" ? undefined : effectiveSort,
    idle: idle || undefined,
    q: q || undefined,
    limit: PAGE,
  };
  const list = useInfiniteQuery({
    queryKey: smartKeys.list(filters),
    queryFn: ({ pageParam }) => listStockItems({ ...filters, cursor: pageParam ?? undefined }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    placeholderData: (prev) => prev,
  });
  const pages = list.data?.pages ?? [];
  const items = pages.flatMap((p) => p.items);
  const counts = pages[0]?.counts;
  const idleCount = pages[0]?.idleCount ?? 0;
  // "Owed" shows whenever something is (a bought item sold past its shelf, or an attar to fill)
  const statuses: StatusFilter[] = ["ALL", ...(hasFillToOrder || (counts?.NEEDS_FILL ?? 0) > 0 ? (["NEEDS_FILL"] as const) : []), "OUT", "LOW", "OK", "EMPTY"];
  const groups: GroupFilter[] = ["ALL", ...(hasFillToOrder ? (["FILL_TO_ORDER"] as const) : []), "MATERIAL", "FINISHED"];

  return (
    <section aria-labelledby="stock-all" className="space-y-3" data-testid="stock-list">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 id="stock-all" className="ui-heading">
          {q ? <>Matches for “{q}”</> : <UiText>{idle ? "Idle stock (30d)" : "All stock"}</UiText>}{" "}
          {counts && <span className="ml-1 text-sm font-normal tabular-nums text-fg-muted">{num(idle ? idleCount : counts.ALL)}</span>}
        </h2>
        <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <SegmentedControl
            aria-label="Kind"
            value={group}
            onChange={(g) => pushUrl({ group: g })}
            options={groups.map((g) => ({ value: g, testId: `stock-kind-${g}`, label: g === "ALL" ? "Everything" : GROUP_LABEL[g] }))}
          />
        </div>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <SegmentedControl
            aria-label="Show"
            value={status}
            onChange={(s) => pushUrl({ status: s, idle: false })}
            options={statuses.map((s) => ({
              value: s,
              testId: `stock-filter-${s}`,
              label: <><UiText>{STATUS_LABEL[s]}</UiText>{counts && <span className="tabular-nums text-fg-subtle">{num(counts[s])}</span>}</>,
            }))}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(idleCount > 0 || idle) && (
            <FilterChip
              on={idle}
              count={idleCount > 0 ? num(idleCount) : undefined}
              onClick={() => pushUrl({ idle: !idle, status: !idle ? "ALL" : status, sort: !idle && showCost && sort === "urgency" ? "value_desc" : sort })}
              data-testid="stock-filter-idle"
            >
              <PauseCircle className="h-3.5 w-3.5" aria-hidden="true" />
              <UiText>Idle</UiText>
            </FilterChip>
          )}
          <div className="relative flex items-center">
            <ArrowUpDown className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-fg-subtle" aria-hidden="true" />
            <Select
              aria-label="Sort stock"
              value={effectiveSort}
              onChange={(e) => pushUrl({ sort: e.target.value as StockSort })}
              className="min-w-[10.5rem] pl-8 text-xs"
              data-testid="stock-sort"
            >
              <option value="urgency"><UiText>Urgent first</UiText></option>
              <option value="days_asc"><UiText>Days left (low → high)</UiText></option>
              {showCost && <option value="value_desc"><UiText>Highest value</UiText></option>}
              <option value="pace_desc"><UiText>Fastest moving</UiText></option>
              <option value="stock_asc"><UiText>Lowest stock</UiText></option>
              <option value="name_asc"><UiText>Name (A–Z)</UiText></option>
            </Select>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1.5 overflow-x-auto py-0.5 empty:hidden [scrollbar-width:none]">
        <SavedViews listKey="stock" />
      </div>

      <div className="overflow-hidden rounded-2xl bg-surface shadow">
        {list.isLoading ? (
          <div className="space-y-1 p-2" aria-busy="true" aria-label="Loading stock">
            {[0, 1, 2, 3, 4, 5].map((k) => (
              <div key={k} className="flex items-center gap-3 p-2">
                <Skeleton className="h-11 w-11 rounded-xl" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-1/2" />
                  <Skeleton className="h-3 w-1/3" />
                </div>
              </div>
            ))}
          </div>
        ) : list.isError ? (
          <p className="px-4 py-6 text-sm text-fg-muted max-sm:py-5">
            {getErrorMessage(list.error, "The stock list couldn't be loaded.")}{" "}
            <button type="button" onClick={() => list.refetch()} className="font-medium text-fg underline underline-offset-4"><UiText>Try again</UiText></button>
          </p>
        ) : items.length === 0 ? (
          <p className="px-4 py-10 text-center text-sm text-fg-muted" data-testid="stock-list-empty">
            {q ? (
              <>Nothing matches “{q}”. Try fewer words, or check the kind and status above.</>
            ) : idle ? (
              <><UiText>No idle items right now — everything in stock has recent movement.</UiText></>
            ) : status !== "ALL" ? (
              <>Nothing is {STATUS_LABEL[status].toLowerCase()} right now.</>
            ) : (
              <UiText>No stock-tracked items yet.</UiText>
            )}
          </p>
        ) : (
          <ul aria-busy={list.isPlaceholderData || undefined} className={cn("divide-y divide-line-subtle transition-opacity duration-base", list.isPlaceholderData && "opacity-60")}>
            {items.map((i) => {
              const qa = quickActionOf(i);
              const pace = paceOf(i);
              const idleRow = isIdleItem(i);
              return (
                <li key={i.variantId} className="ui-stock-row-shell" data-selected={selectedId === i.variantId ? "true" : undefined}>
                  <button
                    type="button"
                    onClick={() => onOpen(i)}
                    aria-current={selectedId === i.variantId ? "true" : undefined}
                    data-testid={`stock-row-${i.sku}`}
                    className={showCost ? "ui-stock-row-btn-cost" : "ui-stock-row-btn"}
                  >
                    <ItemThumb imageUrl={i.imageUrl} name={i.productName} unit={i.unit} attar={i.group === "FILL_TO_ORDER"} />
                    <span className="min-w-0">
                      <span className="line-clamp-2 text-base leading-snug text-fg">
                        <Highlight text={i.productName} query={q} />
                      </span>
                      <span className="flex flex-wrap items-center gap-x-1.5 text-xs text-fg-muted">
                        <span className="truncate"><Highlight text={words(metaOf(i))} query={q} /></span>
                        {idleRow && <span className="rounded-full bg-warning-100 px-1.5 py-px font-medium text-warning-fg"><UiText>Idle</UiText></span>}
                      </span>
                    </span>

                    {/* Desktop stock figure */}
                    <span className="hidden min-w-0 text-right md:block">
                      <span className="block truncate text-sm font-medium tabular-nums text-fg"><UiText>{figureOf(i).split(" · ")[0]}</UiText></span>
                      {i.reserved > 0 ? (
                        <span className="block truncate text-xs tabular-nums text-fg-muted"><UiText>{num(i.reserved)} on orders</UiText></span>
                      ) : pace ? (
                        <span className="block truncate text-xs tabular-nums text-fg-subtle"><UiText>{pace}</UiText></span>
                      ) : null}
                    </span>

                    {/* Desktop stock value (costing.view only) */}
                    {showCost && (
                      <span className="hidden min-w-0 text-right md:block">
                        <span className="block truncate text-sm tabular-nums text-fg">
                          {i.worth != null ? formatPriceWhole(i.worth) : "—"}
                        </span>
                        {(i.avgCost ?? i.costPrice) != null && (
                          <span className="block truncate text-xs tabular-nums text-fg-subtle">
                            {formatPriceWhole((i.avgCost ?? i.costPrice)!)}/{i.unit === "pcs" ? "pc" : spacedUnit(i.unit)}
                          </span>
                        )}
                      </span>
                    )}

                    {/* Desktop cover bar */}
                    <span className="hidden md:flex md:justify-end">
                      <Lasts item={i} />
                    </span>

                    {/* Status badge */}
                    <span className="justify-self-end">
                      <StatusPill item={i} />
                    </span>

                    {/* Mobile 375px second row: crisp stock count + value + days-left bar */}
                    <span className="col-span-2 col-start-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 pt-0.5 md:hidden">
                      <span className="text-xs font-medium tabular-nums text-fg">
                        <UiText>{figureOf(i)}</UiText>
                        {showCost && i.worth != null && <span className="ml-1.5 font-normal text-fg-muted">· {formatPriceWhole(i.worth)}</span>}
                      </span>
                      <Lasts item={i} compact />
                    </span>
                  </button>

                  {onQuickAction && (
                    <button
                      type="button"
                      onClick={() => onQuickAction(i, qa.action)}
                      className="ui-stock-quick-btn"
                      data-testid={`stock-quick-${qa.action}-${i.sku}`}
                    >
                      <UiText>{qa.label}</UiText>
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {list.hasNextPage && (
          <div className="border-t border-line-subtle p-3 text-center">
            <Button variant="ghost" size="sm" loading={list.isFetchingNextPage} onClick={() => list.fetchNextPage()} data-testid="stock-load-more">Show more</Button>
          </div>
        )}
      </div>
    </section>
  );
}
