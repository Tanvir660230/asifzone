"use client";

import { Suspense } from "react";
import { CallsCenter } from "@/components/admin/calls/calls-center";

/** Calls — the call-back queue and every browser call (components/admin/calls/calls-center.tsx). */
export default function Page() {
  return (
    <Suspense>
      <CallsCenter />
    </Suspense>
  );
}
