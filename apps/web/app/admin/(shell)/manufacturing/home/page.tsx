"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ChartNoAxesCombined, Droplets, Factory, ListTree, PackagePlus, Plus } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { HScrollShadow } from "@/components/ui/h-scroll-shadow";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableCell, TableHead, TableHeaderCell, TableRow } from "@/components/ui/table";
import { ModuleTabs } from "@/components/admin/module-tabs";
import { ListPage } from "@/components/admin/patterns/list-page";
import { useCapabilities } from "@/hooks/use-capability";
import { getErrorMessage } from "@/lib/api-client";
import { getProductionHome, stockKeys } from "@/lib/api/stock";
import { formatBookDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { PermissionState } from "@/components/admin/permission-state";
import { ProductionOverview } from "@/components/admin/manufacturing/production-overview";
import { MadeToOrderList } from "@/components/admin/manufacturing/made-to-order-list";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

const num = (n: number) => n.toLocaleString("en-US");

/** Production home (docs/STOCK_HUB.md §9): the four things the owner does — bought, filled, recipes, price & profit —
 * then what needs them, what the materials in stock can still make, and the latest fills. */
export default function ProductionHomePage() {
  const say = useUiWords();
  const { can, ready } = useCapabilities();
  const allowed = can("manufacturing.view") && can("inventory.view");
  const q = useQuery({ queryKey: [...stockKeys.all, "production-home"], queryFn: getProductionHome, enabled: allowed });

  if (ready && !allowed) {
    return (
      <div>
        <ModuleTabs />
        <PermissionState icon={Factory} page="Production" />
      </div>
    );
  }

  // A store that fills bottles (attar) gets the filling tools; one that makes clothes sees its production runs first.
  const fills = Boolean(q.data && (q.data.fillsToOrder || q.data.recentFills.length));
  const actions = [
    { href: "/admin/manufacturing/production-orders?new=1", label: "New production run", detail: "Pieces to make by size and colour, who makes them and at what rate", icon: Plus, tint: "bg-info-100 text-info-fg", show: can("manufacturing.manage") },
    { href: "/admin/stock/purchases/new", label: "Record purchase", detail: "Fabric, trims, oil, bottles — in metres, dozens or pieces", icon: PackagePlus, tint: "bg-info-100 text-info-fg", show: can("purchasing.receive") },
    { href: "/admin/stock?fill=1", label: "Filled", detail: "Bottles filled — oil and bottles leave stock at cost", icon: Droplets, tint: "bg-success-100 text-success-fg", show: can("manufacturing.view") && fills },
    { href: "/admin/manufacturing/boms", label: "Recipes", detail: "What goes into one bottle or piece", icon: ListTree, tint: "bg-warning-100 text-warning-fg", show: true },
    { href: "/admin/finance/product-costs", label: "Price & profit", detail: "What each sale costs and earns", icon: ChartNoAxesCombined, tint: "bg-surface-hover text-fg", show: can("costing.view") },
  ].filter((a) => a.show);
  const d = q.data;
  const needs = d ? [
    ...(d.owed.length ? [{ key: "owed", tone: "danger", title: say(`${num(d.owed.reduce((s, o) => s + o.owed, 0))} ordered, not filled yet`), detail: d.owed.map((o) => `${o.name} ${num(o.owed)}`).join(" · "), href: "/admin/stock?fill=1", action: "Fill" }] : []),
    ...d.noRecipe.map((p) => ({ key: `r-${p.productId}`, tone: "danger", title: fill(say("{name} has no recipe"), { name: p.name }), detail: say("It can't be filled until a recipe is approved"), href: "/admin/manufacturing/boms", action: "Add recipe" })),
    ...(d.belowTarget?.length ? [{ key: "margin", tone: d.belowTarget.some((x) => x.loss) ? "danger" : "warning", title: say(`${num(d.belowTarget.length)} ${d.belowTarget.length === 1 ? "size earns" : "sizes earn"} less than the target`), detail: d.belowTarget.slice(0, 3).map((x) => `${x.name} ${x.marginPct === null ? "" : `${x.marginPct.toFixed(1)}%`}`.trim()).join(" · "), href: "/admin/finance/product-costs", action: "Check prices" }] : []),
    ...d.lowMaterials.map((m) => ({ key: `m-${m.variantId}`, tone: "warning", title: fill(say("{name} is low"), { name: m.name }), detail: `${fill(say("{amount} left"), { amount: `${num(m.stock)} ${m.unit}` })}${m.daysLeft !== null ? ` · ${say(`about ${num(m.daysLeft)} days`)}` : ""}`, href: `/admin/stock?bought=${m.variantId}`, action: "Bought" })),
  ] : [];

  return (
    <ListPage
      title="Production"
      description={fills ? "What needs filling or making today, and what the materials in stock can still make." : "What is being made, by whom, and what the materials in stock can still make."}
      action={
        <div className="flex flex-wrap gap-2">
          {actions.map((a) => (
            <Link key={a.label} href={a.href} title={say(a.detail)} className={buttonVariants({ variant: "outline", size: "sm" })} data-testid={`production-action-${a.label.toLowerCase().replace(/\W+/g, "-")}`}>
              <a.icon className="h-4 w-4" aria-hidden="true" /> <UiText>{a.label}</UiText>
            </Link>
          ))}
        </div>
      }
      className="space-y-6 max-sm:space-y-4"
    >
      {/* stock UI redesign: the section's pages are in its menu, so the shortcuts are one quiet row of buttons, not cards */}

      {q.data && <MadeToOrderList />}
      {!fills && q.data && <ProductionOverview />}
      {q.isLoading && <Skeleton className="h-64 w-full" />}
      {q.isError && <Alert variant="danger" loadFailed title="Production couldn't be loaded" action={<Button size="sm" variant="outline" onClick={() => q.refetch()}>Retry</Button>}>{getErrorMessage(q.error, "")}</Alert>}

      {d && (
        <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
          <Card className="overflow-hidden p-0" data-testid="production-needs">
            <h2 className="ui-heading px-4 pb-2 pt-4"><UiText>Needs you</UiText></h2>
            {needs.length === 0 ? (
              <p className="border-t border-line-subtle px-4 py-6 text-sm text-fg-muted max-sm:py-5"><UiText>{fills ? "Nothing waiting — no bottles owed, every filled-to-order product has a recipe and no material is low." : "Nothing waiting — no material is low."}</UiText></p>
            ) : (
              <ul>
                {needs.map((n) => (
                  <li key={n.key} className="flex items-center gap-3 border-t border-line-subtle px-4 py-3">
                    <span className={cn("h-2 w-2 shrink-0 rounded-full", n.tone === "danger" ? "bg-danger-solid" : "bg-warning-solid")} aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-base font-medium text-fg">{n.title}</span>
                      <span className="block text-sm text-fg-muted">{n.detail}</span>
                    </span>
                    <Link href={n.href} className={cn(buttonVariants({ variant: "outline", size: "sm" }), "shrink-0")}><UiText>{n.action}</UiText></Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="overflow-hidden p-0" data-testid="production-can-make">
            <div className="px-4 pb-2 pt-4">
              <h2 className="ui-heading"><UiText>Can still make</UiText></h2>
              <p className="text-sm text-fg-muted"><UiText>From the materials in stock now — each size on its own</UiText></p>
            </div>
            {d.canMake.length === 0 ? (
              <p className="border-t border-line-subtle px-4 py-6 text-sm text-fg-muted max-sm:py-5"><UiText>No approved recipe yet. <Link href="/admin/manufacturing/boms" className="font-medium text-accent hover:underline"><UiText>Add one in Recipes</UiText></Link>.</UiText></p>
            ) : (
              <HScrollShadow>
                <Table>
                  <TableHead>
                    <tr>
                      <TableHeaderCell>Product</TableHeaderCell>
                      <TableHeaderCell align="right">Can make</TableHeaderCell>
                      <TableHeaderCell>Runs out first</TableHeaderCell>
                    </tr>
                  </TableHead>
                  <tbody>
                    {d.canMake.map((r) => (
                      <TableRow key={r.variantId} data-testid="can-make-row">
                        <TableCell><span className="font-medium text-fg">{r.productName}</span> <span className="text-fg-muted">{r.label}</span></TableCell>
                        <TableCell align="right" className={cn("tabular-nums font-semibold", r.canMake <= 10 ? "text-warning-fg" : "text-fg")}>{num(r.canMake)}</TableCell>
                        <TableCell className="text-sm text-fg-muted">{r.limiting ? `${r.limiting.name} · ${num(Math.max(0, r.limiting.stock))} ${r.limiting.unit}` : "—"}</TableCell>
                      </TableRow>
                    ))}
                  </tbody>
                </Table>
              </HScrollShadow>
            )}
          </Card>

          {fills && <Card className="overflow-hidden p-0 lg:col-span-2" data-testid="production-recent-fills">
            <h2 className="ui-heading px-4 pb-2 pt-4"><UiText>Recent fills</UiText></h2>
            {d.recentFills.length === 0 ? (
              <p className="border-t border-line-subtle px-4 py-6 text-sm text-fg-muted max-sm:py-5"><UiText>No bottles recorded as filled yet. <Link href="/admin/stock?fill=1" className="font-medium text-accent hover:underline"><UiText>Record a fill</UiText></Link>.</UiText></p>
            ) : (
              <ul>
                {d.recentFills.map((f) => (
                  <li key={f.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line-subtle px-4 py-3 text-sm">
                    <span className="w-24 tabular-nums text-fg-muted">{f.number ?? "—"}</span>
                    <span className="min-w-0 flex-1 font-medium text-fg">{f.name}{f.quantity !== null && <span className="font-normal text-fg-muted"> × {num(f.quantity)}</span>}</span>
                    <span className="text-fg-muted">{formatBookDate(f.date)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>}
          {!d.costingActive && <Alert variant="info" className="lg:col-span-2"><UiText>Stock costing hasn&apos;t gone live, so Bought and Filled open once it does.</UiText></Alert>}
        </div>
      )}
      {/* Blueprint P1.8: the former Overview (runs in progress, producers, planned vs final) lives here now. */}
      {(fills || q.isError) && <ProductionOverview />}
    </ListPage>
  );
}
