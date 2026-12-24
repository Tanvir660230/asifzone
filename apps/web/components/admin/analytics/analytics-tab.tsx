"use client";

import { Suspense, type ComponentType, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { PageHeader } from "@/components/admin/page-header";
import { ModuleTabs } from "@/components/admin/module-tabs";
import { DateRangePicker } from "@/components/admin/date-range-picker";
import { ReportsSheet } from "@/components/admin/analytics/reports-sheet";
import { useBiDateRange } from "@/components/admin/bi-date-range-context";
import { SegmentedControl } from "@/components/ui/tabs";
import { QueryErrorNotice } from "@/components/admin/query-error-notice";

export interface AnalyticsView {
  value: string;
  label: string;
  /** A React.lazy component — each view's code loads only when it is opened. */
  Component: ComponentType;
  /** The view picks its own period (the month scorecard's < month >): the page's range picker hides, so there is one
   * period control on screen, not two (ChatGPT consultation 7). */
  ownPeriod?: boolean;
}

interface AnalyticsTabProps {
  title: string;
  description: string;
  views: readonly AnalyticsView[];
  /** Shown under the title for every view (Overview: this month against its targets). */
  lead?: ReactNode;
}

function AnalyticsTabInner({ title, description, views, lead }: AnalyticsTabProps) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { range, setRange } = useBiDateRange();
  const current = views.find((v) => v.value === searchParams.get("view")) ?? views[0]!;

  // The default view keeps a clean URL; another view is ?view=<value> (shareable, back-button friendly).
  function setView(value: string) {
    const query = new URLSearchParams(searchParams.toString());
    if (value === views[0]!.value) query.delete("view");
    else query.set("view", value);
    const qs = query.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  const View = current.Component;
  // The anatomy every admin page shares: the title with the report period on its right (one period for every Analytics
  // tab), the view switch as the filter row, then the content. Nothing sits above the title.
  return (
    <div className="space-y-5">
      <PageHeader
        title={title}
        description={description}
        className="mb-0"
        action={
          <div className="flex items-center gap-2 print:hidden">
            <ReportsSheet />
            {!current.ownPeriod && <DateRangePicker value={range} onChange={setRange} />}
          </div>
        }
      />
      <ModuleTabs className="" aria-label="Analytics tabs" />
      {views.length > 1 && (
        <div data-phone-row="" className="print:hidden">
          <SegmentedControl aria-label={`${title} views`} size="md" value={current.value} onChange={setView} options={views.map((v) => ({ value: v.value, label: v.label }))} />
        </div>
      )}
      {lead}
      {/* A view is many independent figures; one that fails stays empty, so say so here and offer a retry. */}
      <QueryErrorNotice className="print:hidden" />
      {/* React.lazy, not next/dynamic: next/dynamic adds a <link rel=preload> without the CSP nonce, which the strict
          policy blocks (a console error, and no preload); lazy chunks load through webpack's runtime under 'strict-dynamic'. */}
      <Suspense fallback={<AnalyticsViewSkeleton />}>
        <View />
      </Suspense>
    </div>
  );
}

/** One Analytics tab: the page title, its views as a segmented control (URL ?view=), and the chosen view. */
export function AnalyticsTab(props: AnalyticsTabProps) {
  return (
    <Suspense fallback={<AnalyticsViewSkeleton />}>
      <AnalyticsTabInner {...props} />
    </Suspense>
  );
}

/** Shown while a view's code loads. */
export function AnalyticsViewSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading">
      <div className="h-6 w-48 animate-pulse rounded-md bg-accent/[0.06]" />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-28 animate-pulse rounded-xl bg-accent/[0.04]" />
        ))}
      </div>
      <div className="h-72 animate-pulse rounded-xl bg-accent/[0.04]" />
    </div>
  );
}
