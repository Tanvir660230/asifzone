"use client";

import Link from "next/link";
import { Headset } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { callingModeHref, type CallingQueue } from "@/components/admin/calling/calling-href";
import { UiText } from "@/components/ui/ui-text";

/**
 * Opens calling mode (components/admin/calling): one customer at a time, the next one as soon as the call is written
 * down. Works with the browser line (it can dial by itself) and without it (tap to call from the phone).
 */
export function StartCallingButton({ queue = "orders", count, variant = "primary", className }: { queue?: CallingQueue; count?: number; variant?: "primary" | "outline"; className?: string }) {
  return (
    <Link href={callingModeHref(queue)} data-testid="start-calling" className={cn(buttonVariants({ variant }), "min-h-[44px]", className)}>
      <Headset size={16} aria-hidden="true" /> <UiText>Start calling</UiText>
      {count !== undefined && count > 0 && <span className="tabular-nums opacity-80">· {count}</span>}
    </Link>
  );
}
