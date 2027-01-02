"use client";

import { useEffect } from "react";
import { errorPanelShown } from "@/lib/admin/load-failures";

/** Tells the admin's page-wide notice that a failure is already on screen. Its own file, so `EmptyState` and
 * `ErrorState` stay usable from server components. */
export function ErrorPanelMark() {
  useEffect(() => errorPanelShown(), []);
  return null;
}
