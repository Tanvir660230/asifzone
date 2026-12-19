"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { BadgePercent, ChevronRight } from "lucide-react";
import { useCapability } from "@/hooks/use-capability";
import { listPriceApprovals, priceApprovalKeys } from "@/lib/api/price-approvals";

/** All orders: "N price cuts wait for your OK" for whoever can approve them (ERP OS W4). Nothing when none wait. */
export function PriceApprovalsWaiting() {
  const canDecide = useCapability("orders.approvePriceCut");
  const q = useQuery({ queryKey: priceApprovalKeys.list("pending"), queryFn: () => listPriceApprovals("pending"), enabled: canDecide, staleTime: 60_000, refetchInterval: 120_000 });
  const n = q.data?.pending ?? 0;
  if (!canDecide || n === 0) return null;
  return (
    <Link
      href="/admin/orders/price-approvals"
      className="ui-card mt-4 flex min-h-[44px] items-center gap-3 px-4 py-3 text-sm transition-colors hover:bg-surface-hover"
      data-testid="price-approvals-waiting"
    >
      <BadgePercent size={18} className="shrink-0 text-warning-fg" aria-hidden="true" />
      <span className="min-w-0 flex-1 font-medium text-fg">{n === 1 ? "1 price cut waits for your OK" : `${n} price cuts wait for your OK`}</span>
      <ChevronRight size={16} className="shrink-0 text-fg-subtle" aria-hidden="true" />
    </Link>
  );
}
