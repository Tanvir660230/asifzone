"use client";

import { CallsCenter } from "@/components/admin/calls/calls-center";

/** Calls — the call-back queue and every browser call (components/admin/calls/calls-center.tsx). No Suspense around it:
 * the admin layout is dynamic, and a boundary would hydrate the page after the kept answers are restored (React #418). */
export default function Page() {
  return <CallsCenter />;
}
