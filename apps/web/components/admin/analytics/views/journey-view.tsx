"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Repeat } from "lucide-react";
import { Card } from "@/components/ui/card";
import { StatTile, StatTileSkeleton } from "@/components/admin/stat-tile";
import { JourneyFunnel } from "@/components/admin/journey-funnel";
import * as analyticsApi from "@/lib/api/admin-analytics";
import { cn } from "@/lib/utils";
import { DISPLAY_LOCALE } from "@clothing-brand/shared";
import { UiText } from "@/components/ui/ui-text";

type RangeOption = 7 | 30 | 90 | "all";
const RANGE_OPTIONS: RangeOption[] = [7, 30, 90, "all"];

export default function VisitorJourneyPage() {
  const [range, setRange] = useState<RangeOption>(30);
  const days = range === "all" ? undefined : range;

  const { data: funnel, isLoading } = useQuery({ queryKey: ["bi-journey-funnel", days], queryFn: () => analyticsApi.getJourneyFunnel(days) });

  return (
    <div className="space-y-8 max-sm:space-y-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="ui-heading"><UiText>Visitor journey</UiText></h2>
          <p className="mt-1 text-sm text-fg-muted"><UiText>Landing page through to purchase — where visitors are lost along the way.</UiText></p>
        </div>
        <div className="inline-flex shrink-0 items-center gap-0.5 self-start rounded-full border border-line-subtle bg-surface-muted/60 p-1">
          {RANGE_OPTIONS.map((opt) => (
            <button
              key={opt}
              onClick={() => setRange(opt)}
              className={cn(
                "rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all duration-200 ease-smooth",
                range === opt ? "bg-accent text-accent-fg shadow-sm" : "text-fg-muted hover:text-fg",
              )}
            >
              <UiText>{opt === "all" ? "All" : `${opt}D`}</UiText>
            </button>
          ))}
        </div>
      </div>

      <Card className="p-6 sm:p-8 max-sm:px-4 max-sm:py-5">
        <p className="mb-6 text-xs text-fg-subtle">
          <UiText>Each step counts sessions that reached it independently, not a strict ordered path — a session can view a product without
          visiting a category page first, so a later step can show more sessions than the one before it.</UiText>
        </p>
        {isLoading || !funnel ? (
          <div className="space-y-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="space-y-1.5">
                <div className="h-4 w-40 animate-pulse rounded bg-surface-hover" />
                <div className="h-3 w-full animate-pulse rounded-full bg-surface-hover" />
              </div>
            ))}
          </div>
        ) : (
          <JourneyFunnel steps={funnel.steps} bottleneckKey={funnel.bottleneckKey} />
        )}
      </Card>

      <section>
        <h2 className="ui-group-label mb-3"><UiText>Beyond the funnel</UiText></h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
          {!funnel ? (
            <StatTileSkeleton />
          ) : (
            <StatTile
              label="Repeat Purchase Rate"
              value={`${funnel.repeatPurchase.ratePct.toFixed(1)}%`}
              icon={<Repeat size={18} />}
              tone="accent"
            />
          )}
          {funnel && (
            <Card className="flex items-center p-4 text-sm text-fg-muted sm:p-5">
              <UiText>{funnel.repeatPurchase.customers.toLocaleString(DISPLAY_LOCALE)} of {funnel.repeatPurchase.totalCustomers.toLocaleString(DISPLAY_LOCALE)}{" "}
              customers have placed more than one order — lifetime, a customer-level measure, not part of the session funnel above.</UiText>
            </Card>
          )}
        </div>
      </section>
    </div>
  );
}
