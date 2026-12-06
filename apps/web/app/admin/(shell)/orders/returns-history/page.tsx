"use client";

import { History } from "lucide-react";
import { ListPage } from "@/components/admin/patterns/list-page";
import { ReturnsHistory } from "@/components/admin/parcel-scans/returns-history";
import { EmptyState } from "@/components/ui/empty-state";
import { useCapabilities } from "@/hooks/use-capability";

/** Returns history — every parcel that came back, by day (components/admin/parcel-scans/returns-history.tsx). */
export default function Page() {
  const { can, ready } = useCapabilities();
  return (
    <ListPage title="Returns history" description="Every parcel that came back, day by day — what was in it and who keeps sending parcels back.">
      {ready && !can("parcels.scan") ? <EmptyState icon={History} title="Returns aren't on your account" description="Ask an owner to give you parcel scanning." /> : <ReturnsHistory />}
    </ListPage>
  );
}
