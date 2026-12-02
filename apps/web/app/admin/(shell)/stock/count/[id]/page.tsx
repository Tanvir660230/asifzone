"use client";

import { use } from "react";
import { ClipboardList } from "lucide-react";
import { PermissionState } from "@/components/admin/permission-state";
import { CountScreen } from "@/components/admin/stock/count/count-screen";
import { useCapabilities } from "@/hooks/use-capability";

/** One count session: the counting screen. */
export default function StockCountSessionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { can, ready } = useCapabilities();
  if (ready && !can("inventory.adjust")) return <PermissionState icon={ClipboardList} page="Stock count" />;
  return <CountScreen id={id} />;
}
