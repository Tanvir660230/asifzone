"use client";

import { listSkuSettingsHistory, restoreSkuSettingsRevision } from "@/lib/api/catalog";
import { ChangeHistory } from "./change-history";

const LABELS: Record<string, string> = {
  skuPrefix: "Prefix",
  skuPattern: "Pattern",
};

/** Catalog › SKUs › Recent changes (ERP OS W2). Putting a change back affects new SKUs only; given-out SKUs stay. */
export function SkuHistory() {
  return (
    <ChangeHistory
      queryKey={["catalog-sku-settings", "history"]}
      invalidate={["catalog-sku-settings"]}
      load={listSkuSettingsHistory}
      restore={restoreSkuSettingsRevision}
      label={(f) => LABELS[f] ?? f}
      format={(_f, v) => (v === null || v === undefined || v === "" ? "—" : String(v))}
      empty="No changes yet. When anyone changes the prefix or pattern, it shows here and can be put back. SKUs already given out never change."
      testId="sku-history"
    />
  );
}
