import Link from "next/link";
import { Table } from "@/components/ui/table";
import type { SlowMovingProduct } from "@/lib/api/admin-analytics";
import { productEditHref } from "@/lib/admin-routes";
import { UiText } from "@/components/ui/ui-text";

export function SlowMovingTable({ products }: { products: SlowMovingProduct[] }) {
  if (products.length === 0) {
    return <p className="py-8 text-center text-sm text-fg-subtle"><UiText>Nothing slow-moving right now.</UiText></p>;
  }

  return (
    <div className="overflow-x-auto">
      <Table>
        <thead className="ui-card-table-head">
          <tr>
            <th className="pb-2 pr-3"><UiText>Product</UiText></th>
            <th className="pb-2 pr-3 text-right"><UiText>Units sold (30d)</UiText></th>
            <th className="pb-2 text-right"><UiText>Stock on hand</UiText></th>
          </tr>
        </thead>
        <tbody>
          {products.map((p) => (
            <tr key={p.id} className="border-t border-line-subtle">
              <td className="py-2 pr-3">
                <Link href={productEditHref(p.id)} className="text-fg hover:text-fg-muted">
                  {p.name}
                </Link>
              </td>
              <td className="py-2 pr-3 text-right text-fg-muted">{p.unitsSold}</td>
              <td className="py-2 text-right text-fg-muted">{p.totalStock}</td>
            </tr>
          ))}
        </tbody>
      </Table>
    </div>
  );
}
