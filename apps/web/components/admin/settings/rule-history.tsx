"use client";

import { listRuleHistory, restoreRuleRevision, type Rule } from "@/lib/api/automation";
import { useOwnTags } from "@/hooks/use-own-tags";
import { formatRuleValue, RULE_FIELD_LABELS } from "@/lib/admin/rule-words";
import { ChangeHistory, changedName } from "./change-history";

/** Settings › Rules › Recent changes (ERP OS W2): every rule added, changed or removed, and putting one back. */
export function RuleHistory({ rules }: { rules: Rule[] }) {
  const tags = new Map(useOwnTags().map((t) => [t.id, t.name]));
  return (
    <ChangeHistory
      queryKey={["automation-rules", "history"]}
      invalidate={["automation-rules"]}
      load={listRuleHistory}
      restore={restoreRuleRevision}
      label={(f) => RULE_FIELD_LABELS[f] ?? f}
      format={(field, value, t) => formatRuleValue(field, value, tags, t)}
      title={(rev) => changedName(rev, rules, "A rule")}
      noun="rule"
      heading="Rule changes"
      empty="No changes yet. When anyone adds, changes or removes a rule, it shows here and can be put back."
      testId="rule-history"
    />
  );
}
