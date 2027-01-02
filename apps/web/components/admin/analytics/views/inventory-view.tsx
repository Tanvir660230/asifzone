"use client";

import { formatVariantLabel } from "@clothing-brand/shared";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table } from "@/components/ui/table";
import { CostAmount } from "@/components/ui/cost-amount";
import { RankedBarList, type RankedBarListItem } from "@/components/admin/ranked-bar-list";
import { SlowMovingTable } from "@/components/admin/slow-moving-table";
import * as analyticsApi from "@/lib/api/admin-analytics";
import * as inventoryApi from "@/lib/api/inventory";
import * as categoriesApi from "@/lib/api/categories";
import { cn } from "@/lib/utils";
import { productEditHref } from "@/lib/admin-routes";
import { stockReasonLabel } from "@/lib/admin/stock-reasons";
import { UiText, useUiWords } from "@/components/ui/ui-text";

type RangeOption = 7 | 30 | 90 | "all";
const RANGE_OPTIONS: RangeOption[] = [7, 30, 90, "all"];

function toBarItems<T>(rows: T[] | undefined, opts: { key: (r: T) => string; label: (r: T) => string; value: (r: T) => number; valueLabel: (r: T) => string }): RankedBarListItem[] {
  return (rows ?? []).map((r) => ({ key: opts.key(r), label: opts.label(r), value: opts.value(r), valueLabel: opts.valueLabel(r) }));
}

export default function InventoryIntelligencePage() {
  const t = useUiWords();
  const [range, setRange] = useState<RangeOption>(30);
  const apiDays = range === "all" ? undefined : range;
  const legacyDays = range === "all" ? 365 : range;

  const { data: turnover } = useQuery({ queryKey: ["bi-inventory-turnover", apiDays], queryFn: () => analyticsApi.getInventoryTurnover(apiDays, 10) });
  const { data: lowStock } = useQuery({ queryKey: ["bi-inventory-low-stock"], queryFn: analyticsApi.getLowStock });
  const { data: slowMoving } = useQuery({ queryKey: ["bi-inventory-slow-moving", legacyDays], queryFn: () => analyticsApi.getSlowMovingProducts(legacyDays, 10) });
  const { data: deadStock } = useQuery({ queryKey: ["bi-inventory-dead-stock"], queryFn: () => analyticsApi.getDeadStock(90, 10) });
  const { data: movements } = useQuery({ queryKey: ["bi-inventory-movements", apiDays], queryFn: () => analyticsApi.getStockMovementSummary(apiDays) });
  const { data: categoriesData } = useQuery({ queryKey: ["categories", "active"], queryFn: () => categoriesApi.listCategories() });
  const { data: categoryStock } = useQuery({ queryKey: ["categories", "stock-map"], queryFn: categoriesApi.getCategoryStockMap });
  const { data: discrepancies } = useQuery({ queryKey: ["bi-inventory-discrepancies"], queryFn: inventoryApi.getStockReconciliation });

  return (
    <div className="space-y-8 max-sm:space-y-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="ui-heading"><UiText>Inventory insights</UiText></h2>
          <p className="mt-1 text-sm text-fg-muted"><UiText>What&apos;s moving, what&apos;s stuck, what&apos;s low, and where the ledger drifts from reality.</UiText></p>
        </div>
        <div className="inline-flex shrink-0 items-center gap-0.5 self-start rounded-full border border-line-subtle bg-surface-muted/60 p-1">
          {RANGE_OPTIONS.map((opt) => (
            <button
              key={opt}
              onClick={() => setRange(opt)}
              className={cn(
                "rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all duration-200 ease-smooth",
                range === opt ? "bg-accent text-accent-fg shadow-sm" : "text-fg-muted hover:text-fg",
              )}
            >
              <UiText>{opt === "all" ? "All" : `${opt}D`}</UiText>
            </button>
          ))}
        </div>
      </div>

      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2 max-sm:gap-4">
        <Card>
          <CardHeader>
            <CardTitle><UiText>Inventory turnover</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBarList
              items={toBarItems(turnover?.products, { key: (p) => p.id, label: (p) => p.name, value: (p) => p.turnoverRatio, valueLabel: (p) => `${p.turnoverRatio.toFixed(2)}x` })}
              emptyLabel="No turnover data yet."
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle><UiText>{lowStock ? `Low stock (${lowStock.variants.length})` : "Low stock"}</UiText></CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            {!lowStock || lowStock.variants.length === 0 ? (
              <p className="py-8 text-center text-sm text-fg-subtle"><UiText>Nothing low on stock right now.</UiText></p>
            ) : (
              <Table className="min-w-[320px]">
                <thead>
                  <tr className="ui-card-table-head">
                    <th className="pb-2 pr-4"><UiText>Product</UiText></th>
                    <th className="pb-2 pr-4"><UiText>Size / Color</UiText></th>
                    <th className="pb-2"><UiText>Stock</UiText></th>
                  </tr>
                </thead>
                <tbody>
                  {lowStock.variants.slice(0, 10).map((v) => (
                    <tr key={v.id} className="border-b border-surface-muted last:border-0">
                      <td className="py-2 pr-4">
                        <Link href={productEditHref(v.product.id)} className="text-fg hover:text-fg-muted">
                          {v.product.name}
                        </Link>
                      </td>
                      <td className="py-2 pr-4 text-fg-muted">
                        {formatVariantLabel(v.size, v.color)}
                      </td>
                      <td className={cn("py-2 font-medium", v.stock === 0 ? "text-danger-fg" : "text-warning-fg")}>{v.stock}</td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </CardContent>
        </Card>
      </section>

      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2 max-sm:gap-4">
        <Card>
          <CardHeader>
            <CardTitle><UiText>{`Slow moving (${range === "all" ? "365d" : `${range}D`})`}</UiText></CardTitle>
          </CardHeader>
          <CardContent>{slowMoving && <SlowMovingTable products={slowMoving.products} />}</CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle><UiText>Dead stock (zero sales, 90d)</UiText></CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            {!deadStock || deadStock.variants.length === 0 ? (
              <p className="py-8 text-center text-sm text-fg-subtle"><UiText>No dead stock — everything sold at least once in the last 90 days.</UiText></p>
            ) : (
              <Table className="min-w-[380px]">
                <thead>
                  <tr className="ui-card-table-head">
                    <th className="pb-2 pr-4"><UiText>Product</UiText></th>
                    <th className="pb-2 pr-4"><UiText>SKU</UiText></th>
                    <th className="pb-2 pr-4"><UiText>Stock</UiText></th>
                    <th className="pb-2"><UiText>Tied-up value</UiText></th>
                  </tr>
                </thead>
                <tbody>
                  {deadStock.variants.map((v) => (
                    <tr key={v.variantId} className="border-b border-surface-muted last:border-0">
                      <td className="py-2 pr-4">
                        <Link href={productEditHref(v.productId)} className="text-fg hover:text-fg-muted">
                          {v.name}
                        </Link>
                      </td>
                      <td className="py-2 pr-4 font-mono text-xs text-fg-muted">{v.sku}</td>
                      <td className="py-2 pr-4 text-fg-muted">{v.stock}</td>
                      <td className="py-2 text-fg"><CostAmount value={v.tiedUpValue} basis={v.costBasis} /></td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </CardContent>
        </Card>
      </section>

      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2 max-sm:gap-4">
        <Card>
          <CardHeader>
            <CardTitle><UiText>Stock movement by reason</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBarList
              items={toBarItems(movements?.reasons, { key: (r) => r.reason, label: (r) => t(stockReasonLabel(r.reason)), value: (r) => r.units, valueLabel: (r) => `${r.units} units · ${r.movements} moves` })}
              emptyLabel="No stock movements recorded yet for this range."
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle><UiText>Ledger vs. actual (discrepancies)</UiText></CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            {!discrepancies || discrepancies.discrepancies.length === 0 ? (
              <p className="py-8 text-center text-sm text-fg-subtle"><UiText>No discrepancies — the stock ledger matches actual stock everywhere.</UiText></p>
            ) : (
              <Table className="min-w-[380px]">
                <thead>
                  <tr className="ui-card-table-head">
                    <th className="pb-2 pr-4"><UiText>SKU</UiText></th>
                    <th className="pb-2 pr-4"><UiText>Product</UiText></th>
                    <th className="pb-2 pr-4"><UiText>Current stock</UiText></th>
                    <th className="pb-2"><UiText>Ledger sum</UiText></th>
                  </tr>
                </thead>
                <tbody>
                  {discrepancies.discrepancies.map((d) => (
                    <tr key={d.variantId} className="border-b border-surface-muted last:border-0">
                      <td className="py-2 pr-4 font-mono text-xs text-fg-muted">{d.sku}</td>
                      <td className="py-2 pr-4 text-fg">{d.productName}</td>
                      <td className="py-2 pr-4 text-fg-muted">{d.currentStock}</td>
                      <td className="py-2 font-medium text-warning-fg">{d.ledgerSum}</td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </CardContent>
        </Card>
      </section>

      {/* Moved here from the dashboard's old "Catalog Performance" tab. */}
      <Card>
        <CardHeader>
          <CardTitle><UiText>Stock by category</UiText></CardTitle>
        </CardHeader>
        <CardContent>
          {categoriesData && categoryStock && (
            <RankedBarList
              emptyLabel="No categories yet."
              items={categoriesData.categories
                .filter((c) => !c.parentId)
                .map((c) => {
                  const stat = categoryStock.stock[c.id];
                  return {
                    key: c.id,
                    label: c.name,
                    value: stat?.totalStock ?? 0,
                    valueLabel: `${stat?.totalStock ?? 0} units`,
                    subLabel: stat ? `${stat.inStockProducts} of ${stat.totalProducts} products in stock` : undefined,
                  };
                })
                .sort((a, b) => b.value - a.value)}
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
