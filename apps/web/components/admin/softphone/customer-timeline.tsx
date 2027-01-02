"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  History,
  MessageCircle,
  PackageCheck,
  PhoneIncoming,
  PhoneOutgoing,
  RotateCcw,
  ShoppingBag,
  ShoppingCart,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import {
  CONFIRMATION_OUTCOME_LABELS,
  PHONE_CALL_RESULT_LABELS,
  type ConfirmationOutcome,
  type CustomerTimelineEvent,
  type PhoneCallResult,
} from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Timeline,
  TimelineItem,
  type TimelineTone,
} from "@/components/ui/timeline";
import { getCustomerTimeline } from "@/lib/api/phone-calls";
import { formatPriceWhole, formatStoreDateTime, orderStatusLabel } from "@/lib/format";
import { useCallEnded } from "./softphone-provider";
import { CallRecording } from "@/components/admin/calls/call-recording";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

export const customerTimelineKey = (phone: string, limit: number) =>
  ["phone-calls", "timeline", phone, limit] as const;

const words = (code: string) =>
  code.charAt(0) + code.slice(1).toLowerCase().replace(/_/g, " ");
const duration = (s: number) =>
  s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`;
const CHANNEL: Record<string, string> = {
  WHATSAPP: "WhatsApp",
  MESSENGER: "Messenger",
  INSTAGRAM: "Instagram",
  FACEBOOK: "Facebook",
  SMS: "SMS",
  EMAIL: "Email",
};

const STATUS_TONE: Record<string, TimelineTone> = {
  DELIVERED: "success",
  PARTIALLY_DELIVERED: "warning",
  CANCELLED: "danger",
  RETURNED: "warning",
  REFUNDED: "warning",
};

/** How one event reads: its glyph, colour, headline and the quiet line under it. */
function describe(e: CustomerTimelineEvent, t: (phrase: string) => string): {
  icon: LucideIcon;
  tone: TimelineTone;
  title: string;
  meta: string | null;
} {
  const who = e.by ? ` · ${e.by}` : "";
  switch (e.kind) {
    case "ORDER":
      return {
        icon: ShoppingBag,
        tone: "info",
        title: fill(t("Ordered {order}"), { order: e.orderNumber ?? "" }).trim(),
        meta: e.amount != null ? formatPriceWhole(e.amount) : null,
      };
    case "STATUS":
      return {
        icon: PackageCheck,
        tone: STATUS_TONE[e.code ?? ""] ?? "neutral",
        title: `${e.orderNumber ?? t("Order")} ${t(orderStatusLabel(e.code ?? "")).toLowerCase()}`,
        meta: who.slice(3) || null,
      };
    case "CONFIRM":
      return {
        icon: PhoneOutgoing,
        tone: e.code === "CONFIRMED" ? "success" : "neutral",
        title: fill(t("Confirmation call: {result}"), { result: t(CONFIRMATION_OUTCOME_LABELS[e.code as ConfirmationOutcome] ?? words(e.code ?? "")).toLowerCase() }),
        meta: `${e.orderNumber ?? ""}${who}`.replace(/^ · /, "") || null,
      };
    case "CALL": {
      const result =
        PHONE_CALL_RESULT_LABELS[e.code as PhoneCallResult] ??
        words(e.code ?? "");
      return {
        icon: e.direction === "IN" ? PhoneIncoming : PhoneOutgoing,
        tone:
          e.code === "ANSWERED"
            ? "success"
            : e.code === "MISSED"
              ? "warning"
              : "neutral",
        title: `${e.direction === "IN" ? t("They called") : t("We called")}: ${t(result).toLowerCase()}${e.durationSec ? ` · ${duration(e.durationSec)}` : ""}`,
        meta: `${e.orderNumber ?? ""}${who}`.replace(/^ · /, "") || null,
      };
    }
    case "CREDIT":
      return {
        icon: Wallet,
        tone: (e.amount ?? 0) >= 0 ? "success" : "neutral",
        title: `${t("Store credit")} ${(e.amount ?? 0) >= 0 ? "+" : "−"}${formatPriceWhole(Math.abs(e.amount ?? 0))}`,
        meta: `${t(words(e.code ?? ""))}${e.orderNumber ? ` · ${e.orderNumber}` : ""}${who}`,
      };
    case "ISSUE":
      return {
        icon: AlertTriangle,
        tone: "warning",
        title: fill(t("Problem reported: {problem}"), { problem: t(words(e.code ?? "other")).toLowerCase() }),
        meta: `${e.orderNumber ?? ""}${who}`.replace(/^ · /, "") || null,
      };
    case "RETURN":
      return {
        icon: RotateCcw,
        tone: "warning",
        title: e.code === "EXCHANGE" ? t("Exchange asked") : t("Return asked"),
        meta: e.orderNumber,
      };
    case "LEAD":
      return {
        icon: ShoppingCart,
        tone: e.orderId ? "success" : "neutral",
        title: e.orderId
          ? fill(t("Checkout finished as {order}"), { order: e.orderNumber ?? t("an order") })
          : t("Stopped at checkout"),
        meta:
          [
            e.amount != null ? formatPriceWhole(e.amount) : null,
            e.code && e.code !== "OPEN" ? t(words(e.code)) : null,
          ]
            .filter(Boolean)
            .join(" · ") || null,
      };
    case "CHAT":
      return {
        icon: MessageCircle,
        tone: "neutral",
        title: fill(e.direction === "IN" ? t("Message from them on {channel}") : t("We replied on {channel}"), { channel: CHANNEL[e.code ?? ""] ?? t(words(e.code ?? "chat")) }),
        meta: e.by,
      };
  }
}

/**
 * A number's whole history, newest first: orders, status changes, confirmation and browser calls, store credit,
 * problems, returns and exchanges, unfinished checkouts and chats. Each line with an order links to it.
 */
export function CustomerTimelineList({
  phone,
  pageSize = 20,
}: {
  phone: string;
  pageSize?: number;
}) {
  const t = useUiWords();
  const [limit, setLimit] = useState(pageSize);
  const { data, isPending, isError, refetch, isFetching } = useQuery({
    queryKey: customerTimelineKey(phone, limit),
    queryFn: () => getCustomerTimeline(phone, limit),
    staleTime: 30_000,
    placeholderData: (prev) => prev,
  });
  useCallEnded(() => setTimeout(() => void refetch(), 800));

  if (isPending) {
    return (
      <div className="space-y-3" aria-busy="true" aria-label={t("Loading history")}>
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex gap-3">
            <Skeleton className="h-7 w-7 rounded-full" />
            <div className="flex-1 space-y-1.5">
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-3 w-1/3" />
            </div>
          </div>
        ))}
      </div>
    );
  }
  if (isError) {
    return (
      <div
        className="flex items-center justify-between gap-3 text-sm text-fg-muted"
        role="status"
      >
        <span><UiText>Couldn&apos;t load the history.</UiText></span>
        <Button variant="outline" size="sm" onClick={() => void refetch()}>
          Try again
        </Button>
      </div>
    );
  }
  if (data.events.length === 0)
    return (
      <p className="text-sm text-fg-muted">
        <UiText>Nothing recorded for this number yet.</UiText>
      </p>
    );

  return (
    <div data-testid="customer-timeline">
      <Timeline aria-label={t("History for this number")}>
        {data.events.map((e, i, all) => {
          const d = describe(e, t);
          const Icon = d.icon;
          return (
            <TimelineItem
              key={e.id}
              icon={<Icon size={13} />}
              tone={d.tone}
              title={
                e.orderId && e.kind !== "CHAT" ? (
                  <Link
                    href={`/admin/orders/${e.orderId}`}
                    className="underline-offset-2 hover:underline"
                  >
                    {d.title}
                  </Link>
                ) : (
                  d.title
                )
              }
              time={e.at}
              timeLabel={formatStoreDateTime(e.at)}
              meta={d.meta}
              note={e.text}
              extra={e.kind === "CALL" && e.recording ? <CallRecording callId={e.id.slice(2)} /> : undefined}
              last={i === all.length - 1}
            />
          );
        })}
      </Timeline>
      {data.more && (
        <Button
          variant="outline"
          size="sm"
          className="w-full"
          loading={isFetching}
          onClick={() => setLimit((l) => Math.min(l + pageSize * 2, 200))}
        >
          Show older
        </Button>
      )}
    </div>
  );
}

/** "History" — opens the number's whole history in a side panel (full screen on a phone). */
export function CustomerHistoryButton({
  phone,
  name,
  className,
}: {
  phone: string;
  name?: string | null;
  className?: string;
}) {
  const t = useUiWords();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={
          className ??
          "inline-flex items-center gap-1 text-xs font-medium text-accent underline-offset-2 hover:underline"
        }
        data-testid="customer-history-open"
      >
        <History size={13} aria-hidden="true" /> <UiText>History</UiText>
      </button>
      <Drawer
        open={open}
        onClose={() => setOpen(false)}
        title={`${name || phone} · ${t("history")}`}
      >
        {open && <CustomerTimelineList phone={phone} />}
      </Drawer>
    </>
  );
}
