"use client";

import { ClipboardList } from "lucide-react";
import { PermissionState } from "@/components/admin/permission-state";
import { CountHome } from "@/components/admin/stock/count/count-home";
import { useCapabilities } from "@/hooks/use-capability";

/** Stock › Stock count (count sessions). */
export default function StockCountPage() {
  const { can, ready } = useCapabilities();
  if (ready && !can("inventory.adjust")) return <PermissionState icon={ClipboardList} page="Stock count" />;
  return <CountHome />;
}
