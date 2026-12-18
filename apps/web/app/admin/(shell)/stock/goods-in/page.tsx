"use client";

import { PackageOpen } from "lucide-react";
import { PermissionState } from "@/components/admin/permission-state";
import { GoodsInHome } from "@/components/admin/stock/goods-in/goods-in-home";
import { useCapabilities } from "@/hooks/use-capability";

/** Stock › Goods in: a supplier's delivery counted in on the phone (goods-in.service.ts). */
export default function GoodsInPage() {
  const { can, ready } = useCapabilities();
  if (ready && !can("inventory.adjust")) return <PermissionState icon={PackageOpen} page="Goods in" />;
  return <GoodsInHome />;
}
