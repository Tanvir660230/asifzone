import { StockHub } from "@/components/admin/stock/stock-hub";

/** Stock (docs/STOCK_HUB.md §7): Today — what to fill, reorder, count and approve — then every item in one list. The list's
 * filters live in the URL; the admin layout is dynamic, so useSearchParams needs no Suspense boundary (one would hydrate the
 * page after the kept answers are restored and break hydration — lib/admin/query-persist.ts). */
export default function StockPage() {
  return <StockHub />;
}
