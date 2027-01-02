"use client";

import Link from "next/link";
import { MessageCircle, Phone, ShoppingBag } from "lucide-react";
import { toBdInternationalDigits } from "@clothing-brand/shared";
import { Button, buttonVariants } from "@/components/ui/button";
import { initials } from "@/lib/format";
import { CustomerTimelineList } from "@/components/admin/softphone/customer-timeline";
import { useSoftphone } from "@/components/admin/softphone/softphone-provider";
import type { SelectedNumber } from "./call-format";
import { UiText } from "@/components/ui/ui-text";

/** One number's whole story beside the call list: who it is, a call / WhatsApp / order shortcut, and everything recorded. */
export function CustomerPane({ number, showHeader = true }: { number: SelectedNumber; showHeader?: boolean }) {
  const softphone = useSoftphone();
  const title = number.name ?? number.phone;
  return (
    <div className="flex flex-col gap-4" data-testid="calls-customer">
      {showHeader && (
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent/[0.06] text-sm font-semibold text-fg" aria-hidden="true">
            {number.name ? initials(number.name) : <Phone size={18} className="text-fg-muted" />}
          </span>
          <div className="min-w-0">
            <p className="truncate text-base font-semibold text-fg">{title}</p>
            {number.name && <p className="text-sm tabular-nums text-fg-muted">{number.phone}</p>}
          </div>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {softphone ? (
          <Button size="sm" className="min-h-[36px]" disabled={softphone.busy} onClick={() => softphone.call(number.phone, { name: number.name ?? undefined, orderId: number.orderId ?? undefined })}>
            <Phone size={14} aria-hidden="true" /> Call
          </Button>
        ) : (
          <a href={`tel:${number.phone}`} className={buttonVariants({ size: "sm", className: "min-h-[36px]" })}>
            <Phone size={14} aria-hidden="true" /> <UiText>Call</UiText>
          </a>
        )}
        <a href={`https://wa.me/${toBdInternationalDigits(number.phone)}`} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "outline", size: "sm", className: "min-h-[36px]" })}>
          <MessageCircle size={14} aria-hidden="true" /> <UiText>WhatsApp</UiText>
        </a>
        {number.orderId && (
          <Link href={`/admin/orders/${number.orderId}`} className={buttonVariants({ variant: "outline", size: "sm", className: "min-h-[36px]" })}>
            <ShoppingBag size={14} aria-hidden="true" /> <UiText>Open order</UiText>
          </Link>
        )}
      </div>
      <div>
        <h3 className="ui-subheading mb-3"><UiText>History</UiText></h3>
        <CustomerTimelineList key={number.phone} phone={number.phone} />
      </div>
    </div>
  );
}
