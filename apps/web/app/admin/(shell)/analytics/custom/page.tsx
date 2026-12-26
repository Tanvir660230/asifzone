"use client";

import { lazy } from "react";
import { AnalyticsTab } from "@/components/admin/analytics/analytics-tab";

const CustomReportView = lazy(() => import("@/components/admin/analytics/views/custom-view"));

/** Reports › Custom (ERP OS W8): reports the owner builds from the metrics registry and saves. */
export default function AnalyticsCustomPage() {
  return (
    <AnalyticsTab
      title="Custom"
      description="Pick the figures you want, split them by day, product, size, colour, district, weekday or hour, and save the report."
      views={[{ value: "custom", label: "Custom", Component: CustomReportView }]}
    />
  );
}
