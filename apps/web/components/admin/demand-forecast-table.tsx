import { AlertTriangle } from "lucide-react";
import { Table } from "@/components/ui/table";
import type { DemandForecastVariant } from "@/lib/api/admin-analytics";
import { UiText } from "@/components/ui/ui-text";

export function DemandForecastTable({ variants }: { variants: DemandForecastVariant[] }) {
  if (variants.length === 0) {
    return <p className="py-8 text-center text-sm text-fg-subtle"><UiText>No variants are selling fast enough to project a stockout yet.</UiText></p>;
  }

  return (
    <div className="overflow-x-auto">
      <Table>
        <thead className="ui-card-table-head">
          <tr>
            <th className="pb-2 pr-3"><UiText>Product</UiText></th>
            <th className="pb-2 pr-3 text-right"><UiText>Stock</UiText></th>
            <th className="pb-2 pr-3 text-right"><UiText>Daily velocity</UiText></th>
            <th className="pb-2 text-right"><UiText>Stockout in</UiText></th>
          </tr>
        </thead>
        <tbody>
          {variants.map((v) => (
            <tr key={v.variantId} className="border-t border-line-subtle">
              <td className="py-2 pr-3">
                <p className="text-fg">{v.productName}</p>
                <p className="text-xs text-fg-subtle">{v.sku}</p>
              </td>
              <td className="py-2 pr-3 text-right text-fg-muted">{v.stock}</td>
              <td className="py-2 pr-3 text-right text-fg-muted"><UiText>{v.dailyVelocity.toFixed(1)}/day</UiText></td>
              <td className="py-2 text-right">
                <span className={`inline-flex items-center gap-1 ${v.daysUntilStockout <= 7 ? "text-danger-fg" : "text-warning-fg"}`}>
                  {v.daysUntilStockout <= 7 && <AlertTriangle size={12} />}
                  <UiText>{Math.round(v.daysUntilStockout)}d</UiText>
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
    </div>
  );
}
