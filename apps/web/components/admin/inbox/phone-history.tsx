"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { CourierTrustBadge } from "@/components/admin/orders/courier-record";
import { useCapability } from "@/hooks/use-capability";
import { lookupCaller } from "@/lib/api/phone-calls";
import { formatCount } from "@/lib/format";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

/**
 * How this number has bought, in one line under a conversation's header (design wave D10): delivered, returned,
 * cancelled and open orders and Steadfast's record, from the same lookup the call card reads. So a reply to a
 * question (or a promise of cash on delivery) is made knowing who is asking. Hidden from staff who cannot see orders.
 */
export function PhoneHistory({ phone }: { phone: string | null }) {
  const say = useUiWords();
  const canRead = useCapability("orders.view");
  const { data, isLoading, isError } = useQuery({
    queryKey: ["caller-card", phone],
    queryFn: () => lookupCaller(phone!),
    enabled: canRead && !!phone,
    staleTime: 60_000,
  });
  if (!canRead || !phone) return null;
  if (isLoading) return <div className="ui-skeleton mt-2 h-4 w-56" aria-label={say("Loading order history")} />;
  // A lookup that fails says nothing rather than something wrong; the reply still works.
  if (isError || !data) return null;

  const { delivered, returned, cancelled, open } = data.stats;
  const parts = [
    delivered ? `${formatCount(delivered)} delivered` : null,
    returned ? `${formatCount(returned)} returned` : null,
    cancelled ? `${formatCount(cancelled)} cancelled` : null,
    open ? `${formatCount(open)} open` : null,
  ].filter(Boolean);

  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm" data-testid="inbox-phone-history">
      <span className={parts.length ? "text-fg" : "text-fg-muted"}><UiText>{parts.length ? `This number · ${parts.join(" · ")}` : "No orders on this number yet"}</UiText></span>
      {data.courierScore && <CourierTrustBadge score={data.courierScore} history={{ delivered, refused: returned }} />}
      {data.openOrders[0] && (
        <Link href={`/admin/orders/${data.openOrders[0].id}`} className="font-medium text-accent hover:underline">
          {fill(say("Open order #{order}"), { order: data.openOrders[0].orderNumber })}
        </Link>
      )}
    </div>
  );
}
