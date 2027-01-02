"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, CheckCircle2, Headset, X } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import * as adminOrdersApi from "@/lib/api/admin-orders";
import { getErrorMessage } from "@/lib/api-client";
import { formatCount } from "@/lib/format";
import { cn } from "@/lib/utils";
import { callingModeHref } from "@/components/admin/calling/calling-href";
import { orderKeys } from "../order-domain";
import { UiText } from "@/components/ui/ui-text";

/**
 * After a pending order is dealt with on its page — a call written down, or confirmed / cancelled through Change status
 * or the phone's bottom button — the next customer is one tap away: Next customer claims the next one in Call now and
 * opens it; Calling mode keeps going without coming back here. Sits where the phone's bottom action was.
 */
export function NextCallBar({ done, onOpenOrder, onDismiss, variant }: { done: string; onOpenOrder?: (id: string) => void; onDismiss: () => void; variant: "page" | "drawer" }) {
  const router = useRouter();
  const [taking, setTaking] = useState(false);
  const { data: stats } = useQuery({ queryKey: orderKeys.stats, queryFn: adminOrdersApi.getOrderStats, staleTime: 10_000 });
  const waiting = stats?.queueCounts.callNow;

  async function next() {
    setTaking(true);
    try {
      const { next } = await adminOrdersApi.takeNextConfirmation();
      if (!next) toast.info("Nobody else is waiting for a call");
      else if (onOpenOrder) onOpenOrder(next.orderId);
      else router.push(`/admin/orders/${next.orderId}`);
    } catch (err) {
      toast.error(getErrorMessage(err, "Couldn't take the next call"));
    } finally {
      setTaking(false);
    }
  }

  return (
    <div
      role="status"
      data-hide-on-keyboard=""
      data-testid="next-call-bar"
      className={cn(
        // Rides above a call in progress: the page column ends at the tab bar (--call-lift); a drawer runs to the screen's
        // bottom edge, under the tab bar's height as well (--call-bar-h). Both 0 without a call (globals.css).
        "sticky z-raised border-t border-line bg-canvas/95 py-3 backdrop-blur print:hidden",
        variant === "page" ? "bottom-[var(--call-lift,0px)] -mx-4 mt-6 px-4 md:mx-0 md:rounded-2xl md:border md:px-4 md:shadow-sm" : "bottom-[var(--call-bar-h,0px)] -mx-4 px-4 sm:-mx-5 sm:px-5",
      )}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p className="flex min-w-0 flex-1 basis-48 items-center gap-2 text-sm text-fg">
          <CheckCircle2 size={18} className="shrink-0 text-success-fg" aria-hidden="true" />
          <span className="min-w-0">
            <span className="font-medium">{done}</span>
            {waiting !== undefined && (
              <span className="text-fg-muted"> · {waiting > 0 ? `${formatCount(waiting)} more waiting for a call` : "nobody else is waiting"}</span>
            )}
          </span>
        </p>
        <div className="flex w-full items-center gap-2 sm:w-auto">
          {waiting !== 0 && (
            <>
              <Link href={callingModeHref("orders")} className={cn(buttonVariants({ variant: "outline" }), "min-h-[44px] flex-1 sm:flex-none")}>
                <Headset size={15} aria-hidden="true" /> <UiText>Calling mode</UiText>
              </Link>
              <Button className="min-h-[44px] flex-1 sm:flex-none" loading={taking} onClick={next} data-testid="call-next-customer">
                Next customer <ArrowRight size={15} aria-hidden="true" />
              </Button>
            </>
          )}
          <button type="button" onClick={onDismiss} aria-label="Hide" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-fg-muted hover:bg-accent/[0.05]">
            <X size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
