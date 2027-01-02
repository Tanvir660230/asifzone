"use client";

import type { ShippingZoneRow } from "@clothing-brand/shared";
import { listZoneHistory, restoreZoneRevision } from "@/lib/api/settings";
import { formatPrice } from "@/lib/format";
import { ChangeHistory, changedName } from "./change-history";

const LABELS: Record<string, string> = {
  name: "Name",
  priority: "Priority",
  isActive: "On",
  matches: "Areas",
  fee: "Delivery charge",
  freeOverAmount: "Free delivery over",
};

function formatZoneValue(field: string, value: unknown, t: (phrase: string) => string): string {
  if (value === null || value === undefined) return field === "freeOverAmount" ? t("No free delivery") : "—";
  if (field === "fee" || field === "freeOverAmount") return formatPrice(Number(value));
  if (field === "isActive") return t(value ? "On" : "Off");
  if (field === "matches" && Array.isArray(value)) return value.map((m) => String(m).split(":").slice(1).join(":")).join(", ") || "—";
  return String(value);
}

/** Delivery zones › Recent changes (ERP OS W2): every zone added, changed or removed, and putting one back. */
export function ZoneHistory({ zones }: { zones: ShippingZoneRow[] }) {
  return (
    <ChangeHistory
      queryKey={["shipping-zones", "history"]}
      invalidate={["shipping-zones"]}
      load={listZoneHistory}
      restore={restoreZoneRevision}
      label={(f) => LABELS[f] ?? f}
      format={formatZoneValue}
      title={(rev) => changedName(rev, zones, "A zone")}
      noun="zone"
      empty="No changes yet. When anyone adds, changes or removes a zone, it shows here and can be put back."
      testId="zone-history"
    />
  );
}
