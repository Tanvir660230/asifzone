"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, MessageCircle, PackageCheck, Phone } from "lucide-react";
import { PARCEL_CHECK_AGAIN_HOURS, PARCEL_CHECK_LABELS, formatVariantLabel, parcelCheckMessage, toBdInternationalDigits, type ParcelCheckResult, type ParcelToCheck } from "@clothing-brand/shared";
import { Button, buttonVariants } from "@/components/ui/button";
import { EmptyState, ErrorState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { useSoftphone } from "@/components/admin/softphone/softphone-provider";
import { orderKeys } from "@/components/admin/orders/order-domain";
import { getErrorMessage } from "@/lib/api-client";
import { callsLiveKey, getParcelsToCheck, parcelsToCheckKey, recordParcelCheck } from "@/lib/api/phone-calls";
import { getSettings } from "@/lib/api/settings";
import { countLabel, formatPrice, timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { SelectedNumber } from "./call-format";
import { UiText } from "@/components/ui/ui-text";

/** What the customer can have said on a call; a message is written down by sending it. */
const ANSWERS: readonly ParcelCheckResult[] = ["WILL_TAKE", "NO_ANSWER", "WONT_TAKE"];

function savedText(result: ParcelCheckResult): string {
  const hours = PARCEL_CHECK_AGAIN_HOURS[result];
  if (hours === null) return "Saved. Ask for the parcel back in the Steadfast panel.";
  return `Saved. Back on this list in ${hours < 24 ? `${hours} hours` : countLabel(hours / 24, "day")} if it's still out.`;
}

/**
 * Parcels: out with the courier for days without a result, the longest first. Most of these come back unless someone asks
 * the customer, so each row is one call or one ready WhatsApp message, and what they said. An answered parcel leaves the
 * list until it is time to ask again.
 */
export function ParcelCheckList({ selected, onSelect }: { selected: string | null; onSelect: (n: SelectedNumber) => void }) {
  const queryClient = useQueryClient();
  const softphone = useSoftphone();
  const { data, isPending, isError, refetch } = useQuery({ queryKey: parcelsToCheckKey, queryFn: getParcelsToCheck, refetchInterval: 60_000, staleTime: 5_000 });
  const settings = useQuery({ queryKey: ["settings"], queryFn: getSettings, staleTime: 5 * 60_000 });
  const storeName = settings.data?.settings.storeName || "আমাদের দোকান";
  const [answering, setAnswering] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (v: { orderId: string; result: ParcelCheckResult }) => recordParcelCheck(v.orderId, v.result),
    onSuccess: (_r, v) => {
      toast.success(savedText(v.result));
      setAnswering(null);
      void queryClient.invalidateQueries({ queryKey: orderKeys.detail(v.orderId) });
    },
    onError: (e) => toast.error(getErrorMessage(e, "The answer wasn't saved. Try again.")),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: parcelsToCheckKey });
      void queryClient.invalidateQueries({ queryKey: callsLiveKey });
    },
  });

  if (isPending) {
    return (
      <div className="space-y-2" aria-busy="true" aria-label="Loading the parcels">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-36 w-full rounded-xl sm:h-24" />
        ))}
      </div>
    );
  }
  if (isError) return <ErrorState title="Couldn't load the parcels" onRetry={() => void refetch()} variant="bordered" />;
  if (data.items.length === 0) {
    return <EmptyState icon={PackageCheck} title="No parcel needs a call" description={`A parcel shows here when it has been with the courier for ${countLabel(data.afterDays, "day")} without a result.`} variant="bordered" testId="parcels-empty" />;
  }

  const call = (p: ParcelToCheck) => {
    setAnswering(p.orderId);
    if (softphone) softphone.call(p.phone, { name: p.customerName, orderId: p.orderId });
    else window.location.href = `tel:${p.phone}`;
  };

  return (
    <>
      <p className="mb-3 text-sm text-fg-muted">Not delivered after {countLabel(data.afterDays, "day")}. Ask before the parcel comes back.</p>
      <ul className="divide-y divide-line-subtle overflow-hidden rounded-2xl bg-surface shadow-float ring-1 ring-accent/[0.04]" data-testid="parcel-check-list">
        {data.items.map((p) => (
          <ParcelRow
            key={p.orderId}
            parcel={p}
            storeName={storeName}
            selected={selected === p.phone}
            answering={answering === p.orderId}
            busy={save.isPending && save.variables?.orderId === p.orderId ? save.variables.result : null}
            callDisabled={Boolean(softphone?.busy)}
            onSelect={() => onSelect({ phone: p.phone, name: p.customerName, orderId: p.orderId })}
            onCall={() => call(p)}
            onToggleAnswer={() => setAnswering((id) => (id === p.orderId ? null : p.orderId))}
            onAnswer={(result) => save.mutate({ orderId: p.orderId, result })}
          />
        ))}
      </ul>
    </>
  );
}

interface ParcelRowProps {
  parcel: ParcelToCheck;
  storeName: string;
  selected: boolean;
  answering: boolean;
  /** The answer being saved. */
  busy: ParcelCheckResult | null;
  callDisabled: boolean;
  onSelect: () => void;
  onCall: () => void;
  onToggleAnswer: () => void;
  onAnswer: (result: ParcelCheckResult) => void;
}

function ParcelRow({ parcel: p, storeName, selected, answering, busy, callDisabled, onSelect, onCall, onToggleAnswer, onAnswer }: ParcelRowProps) {
  const first = p.items[0];
  const product = first ? [first.name, formatVariantLabel(first.size, first.color)].filter(Boolean).join(", ") : "";
  const more = p.items.length - 1;
  const message = parcelCheckMessage(p, storeName, formatPrice(p.toCollect));
  const answersId = `parcel-answers-${p.orderId}`;
  return (
    <li className={cn("px-4 py-3.5 transition-colors", selected && "bg-accent/[0.035]")} data-testid="parcel-check-row">
      <div className="space-y-3">
        <button type="button" onClick={onSelect} aria-pressed={selected} className="flex w-full min-w-0 items-start gap-3.5 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-accent">
          <span className="w-10 shrink-0 text-center">
            <span className="block text-xl font-semibold leading-6 tabular-nums text-warning-fg">{p.daysOut}</span>
            <span className="block text-xs text-fg-muted">{p.daysOut === 1 ? "day" : "days"}</span>
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline justify-between gap-3">
              <span className="truncate text-sm font-semibold text-fg">{p.customerName}</span>
              <span className="shrink-0 text-sm font-medium tabular-nums text-fg">{p.toCollect > 0 ? formatPrice(p.toCollect) : "Paid"}</span>
            </span>
            <span className="mt-0.5 line-clamp-2 text-sm text-fg-muted">
              {product}
              {more > 0 && ` and ${more} more`}
            </span>
            <span className="mt-0.5 block truncate text-xs text-fg-muted">{p.place}</span>
            {(p.onHold || p.last) && (
              <span className="mt-1 block text-xs text-warning-fg">
                {[p.onHold && "Steadfast put it on hold: check the address and phone.", p.last && `${PARCEL_CHECK_LABELS[p.last.result]} ${timeAgo(p.last.at)}.`].filter(Boolean).join(" ")}
              </span>
            )}
          </span>
        </button>
        <div className="grid grid-cols-[1fr_auto_1fr] gap-2 sm:flex sm:pl-[3.375rem]">
          <Button className="max-sm:min-h-[44px] max-sm:px-3" disabled={callDisabled} onClick={onCall} aria-label={`Call ${p.customerName}`}>
            <Phone size={15} aria-hidden="true" /> Call
          </Button>
          <a
            href={`https://wa.me/${toBdInternationalDigits(p.phone)}?text=${encodeURIComponent(message)}`}
            target="_blank"
            rel="noreferrer"
            onClick={() => onAnswer("MESSAGED")}
            aria-label={`Message ${p.customerName} on WhatsApp`}
            data-testid="parcel-whatsapp"
            className={cn(buttonVariants({ variant: "outline" }), "max-sm:min-h-[44px] max-sm:px-3")}
          >
            <MessageCircle size={15} aria-hidden="true" /> <UiText>WhatsApp</UiText>
          </a>
          <Button variant="outline" className="max-sm:min-h-[44px] max-sm:px-3" aria-expanded={answering} aria-controls={answering ? answersId : undefined} onClick={onToggleAnswer} data-testid="parcel-answer">
            Result <ChevronDown size={15} className={cn("transition-transform duration-fast max-sm:hidden motion-reduce:transition-none", answering && "rotate-180")} aria-hidden="true" />
          </Button>
        </div>
      </div>
      {answering && (
        <div id={answersId} role="group" aria-label={`What did ${p.customerName} say?`} className="mt-3 rounded-lg bg-surface-muted p-3 sm:ml-[3.375rem]">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <p className="text-sm font-medium text-fg"><UiText>What did they say?</UiText></p>
            <Link href={`/admin/orders/${p.orderId}`} className="-my-2 py-2 text-xs text-fg-muted underline-offset-4 hover:text-fg hover:underline">
              {p.orderNumber}
            </Link>
          </div>
          <div className="mt-2.5 grid gap-2 sm:grid-cols-3">
            {ANSWERS.map((r) => (
              <Button key={r} variant="outline" className="bg-surface max-sm:min-h-[44px]" loading={busy === r} disabled={busy !== null} onClick={() => onAnswer(r)} data-testid={`parcel-answer-${r}`}>
                {PARCEL_CHECK_LABELS[r]}
              </Button>
            ))}
          </div>
        </div>
      )}
    </li>
  );
}
