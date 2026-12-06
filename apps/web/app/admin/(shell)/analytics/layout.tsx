"use client";

import type { ReactNode } from "react";
import { BiDateRangeProvider } from "@/components/admin/bi-date-range-context";

/** Analytics (Blueprint V2 DR-26): six tabs — Overview, Sales, Products, Customers, Marketing, Operations. One report
 * period for every tab; each tab's title row carries it (components/admin/analytics/analytics-tab.tsx). */
export default function AnalyticsLayout({ children }: { children: ReactNode }) {
  return <BiDateRangeProvider>{children}</BiDateRangeProvider>;
}
