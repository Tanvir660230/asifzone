"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { ExternalLink } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { CallLink } from "@/components/admin/softphone/call-link";
import { type DeskOrder, steadfastPanelUrl } from "@/lib/api/admin-courier";
import { formatPrice, timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";
import { UiText } from "@/components/ui/ui-text";

/** A desk section: a calm card with a heading, a count and what to do. */
export function DeskSection({ id, title, count, hint, children, testId }: { id: string; title: string; count?: number; hint?: ReactNode; children: ReactNode; testId?: string }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-24 rounded-2xl bg-surface p-4 shadow-sm ring-1 ring-inset ring-line-subtle sm:p-5" data-testid={testId}>
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 id={`${id}-title`} className="text-base font-semibold text-fg">
          <UiText>{title}</UiText>
        </h2>
        {count !== undefined && <span className="text-sm tabular-nums text-fg-muted">{count}</span>}
      </div>
      {hint && <p className="-mt-2 mb-3 text-sm text-fg-muted"><UiText>{hint}</UiText></p>}
      {children}
    </section>
  );
}

/** A group inside a section (e.g. "Waiting for your approval"): its own small heading, then rows. Hidden when empty. */
export function DeskGroup({ title, why, rows, render, testId }: { title: string; why: string; rows: DeskOrder[]; render: (o: DeskOrder) => ReactNode; testId?: string }) {
  if (!rows.length) return null;
  return (
    <div className="mt-4 first:mt-0" data-testid={testId}>
      <p className="text-sm font-medium text-fg">
        <UiText>{title}</UiText> <span className="tabular-nums text-fg-muted">· {rows.length}</span>
      </p>
      <p className="mb-2 text-xs text-fg-muted"><UiText>{why}</UiText></p>
      <ul className="divide-y divide-line-subtle overflow-hidden rounded-xl ring-1 ring-inset ring-line-subtle">
        {rows.map((o) => (
          <li key={o.id}>{render(o)}</li>
        ))}
      </ul>
    </div>
  );
}

/** One parcel in a group: who, the one fact that matters, and the panel one tap away. */
export function DeskRow({ order, detail, tone = "neutral" }: { order: DeskOrder; detail: ReactNode; tone?: "neutral" | "warning" | "danger" }) {
  const say = useUiWords();
  return (
    <div className="flex items-start gap-3 px-3 py-2.5">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <Link href={`/admin/orders/${order.id}`} className="font-medium text-fg underline-offset-2 hover:underline">
            {order.orderNumber}
          </Link>
          <span className="min-w-0 truncate text-sm text-fg-muted">{order.customerName}</span>
          <CallLink phone={order.customerPhone} name={order.customerName} orderId={order.id} className="text-sm tabular-nums text-info-fg hover:underline">
            {order.customerPhone}
          </CallLink>
        </div>
        <div className={cn("mt-0.5 break-words text-sm", tone === "warning" ? "text-warning-fg" : tone === "danger" ? "text-danger-fg" : "text-fg")}>{detail}</div>
      </div>
      {order.consignmentId && (
        <a
          href={steadfastPanelUrl(order.consignmentId)}
          target="_blank"
          rel="noreferrer"
          aria-label={fill(say("Open {order} in Steadfast"), { order: order.orderNumber })}
          title="Open in Steadfast"
          className={cn(buttonVariants({ variant: "ghost", size: "icon" }), "shrink-0 text-fg-muted")}
        >
          <ExternalLink size={16} aria-hidden="true" />
        </a>
      )}
    </div>
  );
}

export const money = (n: number | null | undefined) => (n === null || n === undefined ? "—" : formatPrice(n));
export const ago = (iso: string | null | undefined) => (iso ? timeAgo(iso) : "");
