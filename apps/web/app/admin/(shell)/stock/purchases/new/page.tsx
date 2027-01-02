"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { PackagePlus } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/empty-state";
import { PermissionState } from "@/components/admin/permission-state";
import { BoughtSheet } from "@/components/admin/stock/bought-sheet";
import { useCapabilities } from "@/hooks/use-capability";
import { getErrorMessage } from "@/lib/api-client";
import * as purchasingApi from "@/lib/api/purchasing";
import * as stockApi from "@/lib/api/stock";
import { useUiWords } from "@/components/ui/ui-text";

/**
 * Stock › Purchases › New purchase (stock UI redesign): the purchase form as a page — one item or a whole bill, in stock
 * units or the units the supplier sells in, arrived now or ordered. Same API and rules as the quick sheet on Stock; the
 * half-typed purchase is kept on this device as a draft.
 */
export default function NewPurchasePage() {
  const say = useUiWords();
  const router = useRouter();
  const { can, ready } = useCapabilities();
  const allowed = can("purchasing.receive");
  const overview = useQuery({ queryKey: stockApi.stockKeys.overview(), queryFn: stockApi.getStockOverview, enabled: allowed });
  // "Buy" on a supplier's page opens the form with that supplier picked
  const supplierId = useSearchParams().get("supplier");
  const supplier = useQuery({ queryKey: ["purchasing", "suppliers", "one", supplierId], queryFn: () => purchasingApi.getSupplier(supplierId!), enabled: allowed && Boolean(supplierId) && can("suppliers.view"), retry: false });
  const purchases = useQuery({ queryKey: stockApi.stockKeys.purchases(), queryFn: () => stockApi.listStockPurchases(20), enabled: allowed && can("purchasing.view") });
  if (ready && !allowed) return <PermissionState icon={PackagePlus} page="Record purchase" />;
  if (overview.isError) return <ErrorState title="The purchase form couldn't load" description={getErrorMessage(overview.error, "Check your connection and try again.")} onRetry={() => overview.refetch()} variant="bordered" />;
  if (!overview.data || (supplierId && supplier.isLoading)) return <div className="space-y-4" aria-busy="true" aria-label={say("Loading")}><Skeleton className="h-8 w-56" /><Skeleton className="h-64 w-full max-w-4xl rounded-xl" /></div>;
  return (
    <BoughtSheet
      asPage
      startSupplier={supplier.data && supplier.data.status === "ACTIVE" ? { id: supplier.data.id, name: supplier.data.displayName } : undefined}
      overview={overview.data}
      purchases={purchases.data?.purchases ?? []}
      canOwnerMoney={can("finance.sensitive")}
      canEditCatalog={can("catalog.manage")}
      canOrder={can("purchasing.manage")}
      onClose={() => router.push("/admin/stock/purchases")}
      onSaved={(id) => router.push(`/admin/stock/purchases/${id}?saved=1`)}
    />
  );
}
