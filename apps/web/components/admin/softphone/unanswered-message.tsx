"use client";

import { useQuery } from "@tanstack/react-query";
import { MessageCircle } from "lucide-react";
import { toBdInternationalDigits } from "@clothing-brand/shared";
import { orderKeys } from "@/components/admin/orders/order-domain";
import { buttonVariants } from "@/components/ui/button";
import { getConfirmation } from "@/lib/api/admin-orders";
import { useUiWords } from "@/components/ui/ui-text";

/** For a call with no order waiting to be confirmed. */
const GENERAL_TEXT = "আসসালামু আলাইকুম, আমরা আপনাকে কল করেছিলাম। সুবিধামতো সময়ে কল ব্যাক করবেন বা এখানে রিপ্লাই দিবেন। ধন্যবাদ।";

/** Nobody picked up: a message they can answer, already written. With an order waiting for confirmation it names the
 * order and carries the link where the customer confirms it, so the next call may not be needed. */
export function UnansweredMessage({ number, orderId }: { number: string; orderId?: string | null }) {
  const t = useUiWords();
  const { data, isLoading } = useQuery({ queryKey: orderKeys.confirmation(orderId ?? ""), queryFn: () => getConfirmation(orderId!), enabled: Boolean(orderId) });
  if (isLoading) return <div className="mt-3 h-[4.25rem] rounded-xl ui-skeleton" aria-hidden="true" />;
  const message = data?.unansweredMessage ?? null;
  const button = buttonVariants({ variant: "outline", className: "min-h-[44px] flex-1 justify-center" });
  const title = t(message?.hasLink ? "Send the link to confirm" : "Send a message");
  return (
    <div className="mt-3" role="group" aria-label={title} data-testid="unanswered-message">
      <p className="text-sm text-fg-muted">{title}</p>
      <div className="mt-1.5 flex gap-2">
        <a href={`https://wa.me/${toBdInternationalDigits(number)}?text=${encodeURIComponent(message?.whatsapp ?? GENERAL_TEXT)}`} target="_blank" rel="noreferrer" className={button}>
          <MessageCircle size={16} className="shrink-0" aria-hidden="true" /> WhatsApp
        </a>
        <a href={`sms:${number}?body=${encodeURIComponent(message?.sms ?? GENERAL_TEXT)}`} className={button}>
          SMS
        </a>
      </div>
    </div>
  );
}
