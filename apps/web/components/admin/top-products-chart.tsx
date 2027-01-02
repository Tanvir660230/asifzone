import Link from "next/link";
import { Package, PackageSearch } from "lucide-react";
import type { TopProduct } from "@/lib/api/admin-analytics";
import { formatPrice } from "@/lib/format";
import { cn } from "@/lib/utils";
import { productEditHref } from "@/lib/admin-routes";
import { Thumbnail } from "@/components/admin/thumbnail";
import { UiText } from "@/components/ui/ui-text";

// First three get a graded dark-to-light badge so #1 reads unmistakably as #1; everything past
// that is a neutral tie rather than an arbitrary shade.
const RANK_STYLE = ["bg-accent text-accent-fg", "bg-ink-700 text-accent-fg", "bg-ink-500 text-accent-fg"];

export function TopProductsChart({ products }: { products: TopProduct[] }) {
  if (products.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 py-10 text-center">
        <PackageSearch size={22} className="text-line-strong" />
        <p className="text-sm text-fg-muted"><UiText>No sales in this period yet.</UiText></p>
      </div>
    );
  }

  const max = Math.max(...products.map((p) => p.revenue));

  return (
    <div className="divide-y divide-line-subtle">
      {products.map((p, i) => {
        const row = (
          <div className="group flex items-center gap-4 py-3.5 first:pt-0 last:pb-0">
            <span
              className={cn(
                "flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
                RANK_STYLE[i] ?? "bg-surface-hover text-fg-muted",
              )}
            >
              {i + 1}
            </span>

            <div className="ui-inset relative h-11 w-11 shrink-0 overflow-hidden bg-surface-muted">
              {p.imageUrl ? (
                <Thumbnail src={p.imageUrl} alt="" className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full w-full items-center justify-center">
                  <Package size={16} className="text-line-strong" />
                </div>
              )}
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-3">
                <span className="truncate text-sm font-medium text-fg">{p.name}</span>
                <span className="shrink-0 text-sm font-semibold tabular-nums text-fg">{formatPrice(p.revenue)}</span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-surface-hover">
                <div
                  className="h-full rounded-full bg-accent transition-all duration-500 ease-smooth"
                  style={{ width: `${max > 0 ? (p.revenue / max) * 100 : 0}%` }}
                />
              </div>
              <p className="mt-1 text-xs text-fg-subtle"><UiText>{p.quantitySold} sold</UiText></p>
            </div>
          </div>
        );

        return p.productId ? (
          <Link
            key={p.name}
            href={productEditHref(p.productId)}
            className="-mx-1 block rounded-xl px-1 transition-colors duration-150 ease-smooth hover:bg-surface-muted/60"
          >
            {row}
          </Link>
        ) : (
          <div key={p.name}>{row}</div>
        );
      })}
    </div>
  );
}
