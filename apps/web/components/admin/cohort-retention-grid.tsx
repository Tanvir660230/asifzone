import type { CohortRetention } from "@/lib/api/admin-analytics";
import { Table } from "@/components/ui/table";
import { UiText, useUiWords } from "@/components/ui/ui-text";

const MAX_OFFSET = 5;

function formatCohortMonth(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString("en-GB", { month: "short", year: "numeric" });
}

/** Cohort-retention grid: rows are acquisition months, columns are "M0..M5" months since first
 * order, cells are the % of that cohort who ordered again — same sequential-ink cell fill as
 * TrafficHeatmap. Cells past the cohort's elapsed lifetime (offset > months since acquisition)
 * render as a dash instead of 0%, since "not yet elapsed" and "zero retention" are different facts. */
export function CohortRetentionGrid({ cohorts }: { cohorts: CohortRetention[] }) {
  const t = useUiWords();
  if (cohorts.length === 0) {
    return <p className="py-8 text-center text-sm text-fg-subtle"><UiText>Not enough repeat-customer data yet.</UiText></p>;
  }

  return (
    <div className="overflow-x-auto">
      <Table data-no-stack="" className="min-w-[560px]">
        <thead>
          <tr className="ui-card-table-head">
            <th className="pb-2 pr-4"><UiText>Cohort</UiText></th>
            <th className="pb-2 pr-4 text-right"><UiText>Size</UiText></th>
            {Array.from({ length: MAX_OFFSET + 1 }, (_, i) => (
              <th key={i} className="pb-2 text-center">
                M{i}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {cohorts.map((cohort) => (
            <tr key={cohort.cohortMonth} className="border-t border-line-subtle">
              <td className="py-2 pr-4 text-fg">{formatCohortMonth(cohort.cohortMonth)}</td>
              <td className="py-2 pr-4 text-right text-fg-muted">{cohort.cohortSize}</td>
              {Array.from({ length: MAX_OFFSET + 1 }, (_, offset) => {
                const point = cohort.retention.find((r) => r.monthOffset === offset);
                if (!point) {
                  return (
                    <td key={offset} className="py-1 text-center text-line-strong">
                      —
                    </td>
                  );
                }
                const alpha = 0.08 + (point.retentionPct / 100) * 0.77;
                return (
                  <td key={offset} className="py-1 text-center">
                    <span
                      title={t(`${point.activeCustomers} of ${cohort.cohortSize} customers ordered again`)}
                      className="inline-flex h-8 w-14 items-center justify-center rounded-sm text-xs font-medium"
                      style={{ backgroundColor: `rgb(var(--color-ink-900) / ${alpha})`, color: alpha > 0.45 ? "rgb(var(--color-cream-50))" : "rgb(var(--color-ink-900))" }}
                    >
                      {point.retentionPct.toFixed(0)}%
                    </span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </Table>
    </div>
  );
}
