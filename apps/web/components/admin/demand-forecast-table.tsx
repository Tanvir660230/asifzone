import { AlertTriangle } from "lucide-react";
import { Table } from "@/components/ui/table";
import type { DemandForecastVariant } from "@/lib/api/admin-analytics";

export function DemandForecastTable({ variants }: { variants: DemandForecastVariant[] }) {
  if (variants.length === 0) {
    return <p className="py-8 text-center text-sm text-fg-subtle">No variants are selling fast enough to project a stockout yet.</p>;
  }

  return (
    <div className="overflow-x-auto">
      <Table>
        <thead className="ui-card-table-head">
          <tr>
            <th className="pb-2 pr-3">Product</th>
            <th className="pb-2 pr-3 text-right">Stock</th>
            <th className="pb-2 pr-3 text-right">Daily velocity</th>
            <th className="pb-2 text-right">Stockout in</th>
          </tr>
        </thead>
        <tbody>
          {variants.map((v) => (
            <tr key={v.variantId} className="border-t border-line-subtle">
              <td className="py-2 pr-3">
                <p className="text-ink-800">{v.productName}</p>
                <p className="text-xs text-fg-subtle">{v.sku}</p>
              </td>
              <td className="py-2 pr-3 text-right text-ink-600">{v.stock}</td>
              <td className="py-2 pr-3 text-right text-fg-muted">{v.dailyVelocity.toFixed(1)}/day</td>
              <td className="py-2 text-right">
                <span className={`inline-flex items-center gap-1 ${v.daysUntilStockout <= 7 ? "text-danger-600" : "text-warning-600"}`}>
                  {v.daysUntilStockout <= 7 && <AlertTriangle size={12} />}
                  {Math.round(v.daysUntilStockout)}d
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
    </div>
  );
}
