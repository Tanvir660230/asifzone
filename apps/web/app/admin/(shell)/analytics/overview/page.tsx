"use client";

import { lazy } from "react";
import { AnalyticsTab } from "@/components/admin/analytics/analytics-tab";

const ScorecardView = lazy(() => import("@/components/admin/analytics/views/scorecard-view"));
const OverviewView = lazy(() => import("@/components/admin/analytics/views/overview-view"));
const AiInsightsView = lazy(() => import("@/components/admin/analytics/views/ai-insights-view"));
const LifetimeView = lazy(() => import("@/components/admin/analytics/views/lifetime-view"));

export default function AnalyticsOverviewPage() {
  return (
    <AnalyticsTab
      title="Overview"
      description="The business at a glance for the report period."
      views={[
        { value: "scorecard", label: "This month", Component: ScorecardView, ownPeriod: true },
        // "Trends", not a second "Overview" under the page title Overview (ChatGPT consultation 7)
        { value: "overview", label: "Trends", Component: OverviewView },
        { value: "insights", label: "AI insights", Component: AiInsightsView },
        { value: "lifetime", label: "Lifetime", Component: LifetimeView },
      ]}
    />
  );
}
