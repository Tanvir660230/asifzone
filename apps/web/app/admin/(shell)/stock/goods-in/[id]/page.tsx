"use client";

import { use } from "react";
import { PackageOpen } from "lucide-react";
import { PermissionState } from "@/components/admin/permission-state";
import { CountScreen } from "@/components/admin/stock/count/count-screen";
import { useCapabilities } from "@/hooks/use-capability";

/** One goods in: the counting screen in its goods-in mode. */
export default function GoodsInSessionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { can, ready } = useCapabilities();
  if (ready && !can("inventory.adjust")) return <PermissionState icon={PackageOpen} page="Goods in" />;
  return <CountScreen id={id} />;
}
