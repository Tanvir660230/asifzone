import { formatVariantLabel } from "@clothing-brand/shared";
import Link from "next/link";
import { AlertTriangle, ArrowUpRight, CheckCircle2, Package } from "lucide-react";
import type { LowStockVariant } from "@/lib/api/admin-analytics";
import { cn } from "@/lib/utils";
import { productEditHref } from "@/lib/admin-routes";
import { Thumbnail } from "@/components/admin/thumbnail";
import { UiText } from "@/components/ui/ui-text";

// Matches the API's default low-stock query threshold (`getLowStockVariants(threshold = 5)`) —
// used only to size the stock bar, not to decide which variants show up here.
const STOCK_REFERENCE = 5;

function severity(stock: number): { label: string; tone: "danger" | "warning" } {
  if (stock === 0) return { label: "Out of stock", tone: "danger" };
  if (stock <= 2) return { label: "Critical", tone: "danger" };
  return { label: "Low stock", tone: "warning" };
}

const TONE_CLASS = {
  danger: { badge: "bg-danger-soft text-danger-fg", bar: "bg-danger-solid" },
  warning: { badge: "bg-warning-soft text-warning-fg", bar: "bg-warning-solid" },
} as const;

export function LowStockTable({ variants }: { variants: LowStockVariant[] }) {
  if (variants.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 py-10 text-center">
        <CheckCircle2 size={22} className="text-success-fg" />
        <p className="text-sm text-fg-muted"><UiText>Nothing running low right now.</UiText></p>
      </div>
    );
  }

  return (
    <div className="divide-y divide-line-subtle">
      {variants.map((v) => {
        const imageUrl = v.image?.url ?? v.product.images[0]?.url ?? null;
        const { label, tone } = severity(v.stock);
        const toneClass = TONE_CLASS[tone];
        const editHref = productEditHref(v.product.id);
        const barPct = Math.max(6, (Math.min(v.stock, STOCK_REFERENCE) / STOCK_REFERENCE) * 100);

        return (
          <div
            key={v.id}
            className="group -mx-1 flex items-center gap-4 rounded-xl px-1 py-3.5 transition-colors duration-150 ease-smooth first:pt-0 last:pb-0 hover:bg-surface-muted/60"
          >
            <div className="ui-inset relative h-12 w-12 shrink-0 overflow-hidden bg-surface-muted">
              {imageUrl ? (
                <Thumbnail src={imageUrl} alt="" className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full w-full items-center justify-center">
                  {v.colorHex ? (
                    <span
                      className="h-5 w-5 rounded-full border border-line"
                      style={{ backgroundColor: v.colorHex }}
                      aria-hidden
                    />
                  ) : (
                    <Package size={18} className="text-line-strong" />
                  )}
                </div>
              )}
            </div>

            <div className="min-w-0 flex-1">
              <Link href={editHref} className="block truncate text-sm font-medium text-fg hover:text-fg-muted">
                {v.product.name}
              </Link>
              <p className="mt-0.5 truncate text-xs text-fg-subtle">
                {[formatVariantLabel(v.size, v.color), v.sku].filter(Boolean).join(" · ")}
              </p>
              <div className="mt-1.5 h-1.5 w-24 max-w-full overflow-hidden rounded-full bg-surface-hover">
                <div className={cn("h-full rounded-full", toneClass.bar)} style={{ width: `${barPct}%` }} />
              </div>
            </div>

            <div className="flex shrink-0 flex-col items-end gap-1.5">
              <span
                className={cn(
                  "inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold",
                  toneClass.badge,
                )}
              >
                {v.stock === 0 && <AlertTriangle size={11} />}
                <UiText>{label}</UiText>
              </span>
              <span className="text-xs text-fg-subtle"><UiText>{v.stock} left</UiText></span>
            </div>

            <Link
              href={editHref}
              className="shrink-0 rounded-full p-2 text-line-strong opacity-0 transition-all duration-200 ease-smooth hover:bg-surface-muted hover:text-fg group-hover:opacity-100 focus-visible:opacity-100"
              aria-label={`Restock ${v.product.name}`}
            >
              <ArrowUpRight size={16} />
            </Link>
          </div>
        );
      })}
    </div>
  );
}
