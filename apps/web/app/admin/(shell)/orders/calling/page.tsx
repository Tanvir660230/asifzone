"use client";

import { Suspense } from "react";
import { CallingMode } from "@/components/admin/calling/calling-mode";

/** Calling mode — one customer at a time, orders to confirm and incomplete orders (components/admin/calling). */
export default function Page() {
  return (
    <Suspense>
      <CallingMode />
    </Suspense>
  );
}
