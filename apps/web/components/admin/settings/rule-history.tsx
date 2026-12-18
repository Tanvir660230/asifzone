"use client";

import { listRuleHistory, restoreRuleRevision, type Rule } from "@/lib/api/automation";
import { ChangeHistory, changedName } from "./change-history";

const LABELS: Record<string, string> = { name: "Name", enabled: "On", trigger: "When", statusTo: "Status", afterHours: "Wait", conditions: "If", actions: "Then" };

function formatRuleValue(field: string, value: unknown): string {
  if (value === null || value === undefined) return field === "statusTo" || field === "afterHours" ? "—" : "Nothing";
  if (field === "enabled") return value ? "On" : "Off";
  if (field === "afterHours") return `${String(value)} h`;
  if (field === "trigger") return value === "PLACED" ? "A new order" : value === "WAITING" ? "An order waits too long" : "An order changes status";
  if (field === "actions" && Array.isArray(value)) {
    return value.map((a: Record<string, unknown>) => [a.type, a.title ?? a.text ?? (a.hours ? `${a.hours}h` : "")].filter(Boolean).join(": ")).join(" · ") || "Nothing";
  }
  if (field === "conditions" && typeof value === "object") {
    const parts = Object.entries(value as Record<string, unknown>).map(([k, v]) => `${k} ${Array.isArray(v) ? v.join("/") : String(v)}`);
    return parts.length ? parts.join(", ") : "Every order";
  }
  return String(value);
}

/** Settings › Rules › Recent changes (ERP OS W2): every rule added, changed or removed, and putting one back. */
export function RuleHistory({ rules }: { rules: Rule[] }) {
  return (
    <ChangeHistory
      queryKey={["automation-rules", "history"]}
      invalidate={["automation-rules"]}
      load={listRuleHistory}
      restore={restoreRuleRevision}
      label={(f) => LABELS[f] ?? f}
      format={formatRuleValue}
      title={(rev) => changedName(rev, rules, "A rule")}
      noun="rule"
      heading="Rule changes"
      empty="No changes yet. When anyone adds, changes or removes a rule, it shows here and can be put back."
      testId="rule-history"
    />
  );
}
