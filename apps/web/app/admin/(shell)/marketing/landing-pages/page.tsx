"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Copy, ExternalLink, Megaphone, Plus } from "lucide-react";
import type { LandingPageSummary, Product, ProductListExtras } from "@clothing-brand/shared";
import { ErrorPanelMark } from "@/components/ui/error-panel-mark";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { SearchInput } from "@/components/ui/search-input";
import { SegmentedControl } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { DataTable } from "@/components/admin/data-table";
import { SummaryStrip } from "@/components/admin/summary-strip";
import { Select } from "@/components/ui/select";
import type { DataTableColumn } from "@/components/admin/data-table/types";
import { EmptyState } from "@/components/admin/empty-state";
import { ModuleTabs } from "@/components/admin/module-tabs";
import { ListPage } from "@/components/admin/patterns/list-page";
import { PermissionState } from "@/components/admin/permission-state";
import { NewLandingPageDialog } from "@/components/admin/landing/new-landing-page-dialog";
import { useCapabilities } from "@/hooks/use-capability";
import * as booksApi from "@/lib/api/finance-books";
import * as landingApi from "@/lib/api/admin-landing-pages";
import { listProducts } from "@/lib/api/products";
import { formatPrice, timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

type Row = Product & ProductListExtras;
const PAGE_SIZE = 25;
const lpPath = (slug: string) => `/lp/${slug}`;

async function copyLink(slug: string) {
  try {
    await navigator.clipboard.writeText(`${window.location.origin}${lpPath(slug)}`);
    toast.success("Link copied — paste it into the ad");
  } catch {
    toast.error("Couldn't copy — select the link and copy it");
  }
}

/**
 * Marketing › Landing pages. Campaign pages are built here (sections, copy, which variants to offer — many pages can sell
 * one product from one stock); every published product also has an automatic one-page order form at /lp/<its slug>.
 * Both list the link to put in an ad and the ad campaigns already pointing at it.
 */
export default function LandingPagesPage() {
  const say = useUiWords();
  const { can, ready } = useCapabilities();
  const allowed = can("promotions.manage");
  const [tab, setTab] = useState<"campaign" | "product">("campaign");
  const [creating, setCreating] = useState(false);
  // campaigns that send people to a landing page (Ads › each campaign's landing page); only for roles that read the books
  const campaigns = useQuery({ queryKey: ["admin", "landing-pages", "campaigns"], queryFn: () => booksApi.listCampaigns({}), enabled: allowed && can("finance.view") });
  const byPath = new Map<string, string[]>();
  for (const c of campaigns.data?.campaigns ?? []) if (c.landingPath && !c.archivedAt) byPath.set(c.landingPath, [...(byPath.get(c.landingPath) ?? []), c.name]);

  if (ready && !allowed) return <div><ModuleTabs /><PermissionState icon={Megaphone} page="Landing pages" /></div>;

  return (
    <ListPage
      title="Landing pages"
      description="One-page order forms to send ad traffic to. Campaign pages are yours to design; every published product also has its own."
      action={
        <Button onClick={() => setCreating(true)} data-testid="lp-new">
          <Plus className="h-4 w-4" aria-hidden /> New page
        </Button>
      }
      className="space-y-6 max-sm:space-y-4"
    >
      <SegmentedControl
        aria-label={say("Which landing pages")}
        value={tab}
        onChange={setTab}
        options={[
          { value: "campaign", label: "Campaign pages" },
          { value: "product", label: "Product pages" },
        ]}
      />
      {tab === "campaign" ? <CampaignPages byPath={byPath} onNew={() => setCreating(true)} /> : <ProductPages byPath={byPath} />}
      {creating && <NewLandingPageDialog open onClose={() => setCreating(false)} />}
    </ListPage>
  );
}

const pct = (orders: number, visits: number) => (visits ? `${((orders / visits) * 100).toFixed(1)}%` : "—");
const count = (n: number) => n.toLocaleString("en-IN");

/** "1,240 visits · 41 orders · 3.3%" — or "Not live yet" for a draft (ChatGPT consultation 8: results lead the row). */
function Results({ live, stat }: { live: boolean; stat?: { visits: number; orders: number } }) {
  if (!live) return <span className="text-sm text-warning-fg"><UiText>Not live yet</UiText></span>;
  if (!stat) return <span className="text-sm text-fg-subtle">—</span>;
  return (
    <span className="text-sm tabular-nums text-fg-muted">
      <UiText><span className="font-semibold text-fg">{count(stat.visits)}</span> visits</UiText> · <UiText><span className="font-semibold text-fg">{count(stat.orders)}</span> orders</UiText> ·{" "}
      <span className={cn("font-semibold", stat.orders > 0 ? "text-success-fg" : "text-fg")}>{pct(stat.orders, stat.visits)}</span>
    </span>
  );
}

function AdsCell({ names }: { names: string[] }) {
  const t = useUiWords();
  return names.length ? <span className="text-sm text-fg">{names.join(", ")}</span> : <span className="text-sm text-fg-subtle" title={t("No ad campaign has this page set as its landing page in Ads")}>—</span>;
}

function LinkActions({ slug, name, live }: { slug: string; name: string; live: boolean }) {
  const t = useUiWords();
  return (
    <>
      {/* an icon, not an outline button on every row (ChatGPT consultation 8) */}
      <Button size="sm" variant="ghost" onClick={() => void copyLink(slug)} disabled={!live} aria-label={fill(t("Copy the landing page link for {name}"), { name })} title={t("Copy link")}>
        <Copy className="h-4 w-4" aria-hidden />
      </Button>
      <Link href={lpPath(slug)} target="_blank" rel="noreferrer" prefetch={false} className="inline-flex h-9 w-9 items-center justify-center rounded-full text-fg-muted hover:bg-accent/[0.06] hover:text-fg" aria-label={fill(t("Open the landing page for {name} (new tab)"), { name })}>
        <ExternalLink className="h-4 w-4" aria-hidden />
      </Link>
    </>
  );
}

function CampaignPages({ byPath, onNew }: { byPath: Map<string, string[]>; onNew: () => void }) {
  const say = useUiWords();
  const pages = useQuery({ queryKey: ["admin", "landing-pages", "campaign"], queryFn: () => landingApi.listLandingPages() });
  const [days, setDays] = useState(7);
  const stats = useQuery({ queryKey: ["admin", "landing-pages", "stats", days], queryFn: () => landingApi.getLandingPageStats(days), staleTime: 60_000 });
  const statusChips = (p: LandingPageSummary) =>
    p.status === "PUBLISHED" ? (
      <span className="flex flex-wrap gap-1">
        <Badge variant="success" dot><UiText>Live</UiText></Badge>
        {p.hasUnpublishedChanges && <Badge variant="warning"><UiText>Unpublished changes</UiText></Badge>}
      </span>
    ) : (
      <Badge variant="neutral" dot><UiText>Draft</UiText></Badge>
    );
  const columns: DataTableColumn<LandingPageSummary>[] = [
    {
      id: "page",
      header: "Page",
      card: "title",
      // On a phone card the title carries the whole row: name and status, the link, the results, then product and ads.
      cell: (p) => {
        const ads = byPath.get(lpPath(p.slug)) ?? [];
        return (
          <div className="min-w-0">
            <div className="flex items-start justify-between gap-2">
              <Link href={`/admin/marketing/landing-pages/${p.id}`} className="min-w-0 truncate font-medium text-fg hover:underline">{p.name}</Link>
              <span className="shrink-0 md:hidden">{statusChips(p)}</span>
            </div>
            <span className="block truncate font-mono text-xs text-fg-muted">{lpPath(p.slug)}</span>
            <span className="mt-1.5 block md:hidden" data-testid="lp-results-card"><Results live={p.status === "PUBLISHED"} stat={stats.data?.pages[p.slug]} /></span>
            <span className="mt-1 block truncate text-xs text-fg-muted md:hidden"><UiText>{p.productName}{ads.length ? ` · ${ads.length} ad${ads.length === 1 ? "" : "s"}` : ""}</UiText></span>
          </div>
        );
      },
    },
    { id: "results", header: `Last ${days} days`, card: "hidden", cell: (p) => <span data-testid="lp-results"><Results live={p.status === "PUBLISHED"} stat={stats.data?.pages[p.slug]} /></span> },
    { id: "product", header: "Product", card: "hidden", cell: (p) => <span className="text-sm text-fg">{p.productName}</span> },
    {
      id: "status",
      header: "Status",
      card: "hidden",
      cell: (p) =>
        p.status === "PUBLISHED" ? (
          <span className="flex flex-wrap gap-1">
            <Badge variant="success" dot><UiText>Live</UiText></Badge>
            {p.hasUnpublishedChanges && <Badge variant="warning"><UiText>Unpublished changes</UiText></Badge>}
          </span>
        ) : (
          <Badge variant="neutral" dot><UiText>Draft</UiText></Badge>
        ),
    },
    { id: "campaigns", header: "Ads sending people here", label: "Ads", card: "hidden", cell: (p) => <AdsCell names={byPath.get(lpPath(p.slug)) ?? []} /> },
    { id: "updated", header: "Edited", card: "hidden", cell: (p) => <span className="text-sm text-fg-muted"><UiText>{timeAgo(p.updatedAt)}</UiText></span> },
    {
      id: "actions",
      header: <span className="sr-only"><UiText>Actions</UiText></span>,
      label: "Actions",
      hideable: false,
      align: "right",
      card: "actions",
      cell: (p) => (
        <span className="flex flex-wrap justify-end gap-1">
          <Link href={`/admin/marketing/landing-pages/${p.id}`} className={buttonVariants({ size: "sm", variant: "ghost" })}>
            <UiText>Edit</UiText>
          </Link>
          <LinkActions slug={p.slug} name={p.name} live={p.status === "PUBLISHED"} />
        </span>
      ),
    },
  ];
  const t = stats.data?.totals;
  return (
    <div className="space-y-4">
      {/* Which page sells, over one period (ChatGPT consultation 8). */}
      <div className="flex flex-wrap items-center gap-3">
        <Select aria-label={say("Results period")} className="w-auto" value={String(days)} onChange={(e) => setDays(Number(e.target.value))} data-testid="lp-period">
          <option value="7"><UiText>Last 7 days</UiText></option>
          <option value="30"><UiText>Last 30 days</UiText></option>
          <option value="90"><UiText>Last 90 days</UiText></option>
        </Select>
        {stats.isError && <span className="text-sm text-fg-muted"><ErrorPanelMark /><UiText>Couldn&apos;t load the results.</UiText> <button type="button" className="text-accent underline" onClick={() => void stats.refetch()}><UiText>Retry</UiText></button></span>}
      </div>
      <SummaryStrip
        loading={stats.isLoading}
        className="mb-0"
        figures={[
          { label: "Visits", value: t ? count(t.visits) : undefined },
          { label: "Orders", value: t ? count(t.orders) : undefined },
          { label: "Converted", value: t ? pct(t.orders, t.visits) : undefined },
        ]}
      />
    <DataTable
      caption={say("Campaign landing pages")}
      columns={columns}
      rows={pages.data?.pages}
      getRowId={(p) => p.id}
      loading={pages.isLoading}
      error={pages.error}
      onRetry={() => void pages.refetch()}
      cardBelow="md"
      empty={
        <EmptyState
          icon={Megaphone}
          title="No campaign pages yet"
          description="Build a page for an ad: choose a product, which colours and sizes to offer, and the sections around the order form."
          action={<Button onClick={onNew}>New page</Button>}
        />
      }
    />
    </div>
  );
}

function ProductPages({ byPath }: { byPath: Map<string, string[]> }) {
  const t = useUiWords();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const products = useQuery({
    queryKey: ["admin", "landing-pages", { search, page }],
    queryFn: () => listProducts({ status: "PUBLISHED", search: search.trim() || undefined, page, pageSize: PAGE_SIZE, sort: "name" }),
  });

  const columns: DataTableColumn<Row>[] = [
    {
      id: "product",
      header: "Product",
      card: "title",
      cell: (p) => (
        <span className="block min-w-0">
          <span className="block truncate font-medium text-fg">{p.name}</span>
          <span className="block truncate font-mono text-xs text-fg-muted">{lpPath(p.slug)}</span>
        </span>
      ),
    },
    { id: "price", header: "Price", align: "right", cell: (p) => <span className="tabular-nums">{formatPrice(Number(p.basePrice))}</span> },
    { id: "campaigns", header: "Ads sending people here", label: "Ads", cell: (p) => <AdsCell names={byPath.get(lpPath(p.slug)) ?? []} /> },
    {
      id: "actions",
      header: <span className="sr-only"><UiText>Actions</UiText></span>,
      label: "Actions",
      hideable: false,
      align: "right",
      card: "actions",
      cell: (p) => (
        <span className="flex flex-wrap justify-end gap-1">
          <LinkActions slug={p.slug} name={p.name} live />
        </span>
      ),
    },
  ];

  return (
    <DataTable
      caption={t("Product landing pages")}
      columns={columns}
      rows={products.data?.items}
      getRowId={(p) => p.id}
      loading={products.isLoading}
      error={products.error}
      onRetry={() => void products.refetch()}
      page={page}
      pageSize={PAGE_SIZE}
      total={products.data?.total}
      onPageChange={setPage}
      cardBelow="md"
      toolbar={<SearchInput value={search} onChange={(v) => { setSearch(v); setPage(1); }} placeholder="Find a product…" aria-label="Find a product" className="w-full sm:w-72" />}
      empty={
        <EmptyState
          icon={Megaphone}
          title={search ? fill(t("No published product matches “{search}”"), { search }) : "No published products yet"}
          description={search ? undefined : "A product gets its landing page the moment it is published."}
          action={search ? undefined : <Link href="/admin/products" className={buttonVariants({ size: "sm", variant: "outline" })}><UiText>Go to products</UiText></Link>}
        />
      }
    />
  );
}
