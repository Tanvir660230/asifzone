"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Bell, CalendarClock, Newspaper, PackageX, PhoneCall, PhoneMissed, ShoppingBag, Truck } from "lucide-react";
import type { NotificationView } from "@clothing-brand/shared";
import * as notificationsApi from "@/lib/api/notifications";
import { groupNotifications } from "@/lib/admin/notification-groups";
import { SegmentedControl } from "@/components/ui/tabs";
import { useAttentionCounts } from "@/hooks/use-attention-counts";
import { attentionKeys } from "@/lib/query-keys";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";
import { UiText } from "@/components/ui/ui-text";

const ICON_BY_TYPE: Record<string, typeof ShoppingBag> = {
  "order.created": ShoppingBag,
  "product.low_stock": PackageX,
  "order.missed_call": PhoneMissed,
  "order.callback_overdue": PhoneMissed,
  "order.incomplete_due": PhoneCall,
  "order.call_requested": PhoneCall,
  "order.call_balance_low": AlertTriangle,
  "order.scheduled_due": CalendarClock,
  "order.cancelled_but_paid": AlertTriangle,
  "order.overpaid": AlertTriangle,
  "order.courier_update": Truck,
  "order.courier_booked": Truck,
  "courier.attention": Truck,
  "analytics.daily_brief": Newspaper,
};

/** Two lists (shared/notification-kinds.ts): what needs a person, and the routine stream of new orders, courier updates
 * and low-stock ticks. Only the first counts on the badge, so a busy day's hundred order pings don't bury the brief. */
const EMPTY_TEXT: Record<NotificationView, string> = {
  important: "Nothing needs you right now.",
  activity: "No activity yet.",
};

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  // Tab-trap + Escape-to-close + focus-restore, matching every other overlay in the app — this
  // dropdown previously had none of the three. No scroll lock: it's a small anchored menu, not a
  // full-screen overlay, so locking page scroll behind it would be the wrong call here.
  const panelRef = useFocusTrap<HTMLDivElement>({ active: open, onEscape: () => setOpen(false), lockScroll: false });
  const queryClient = useQueryClient();
  const [view, setView] = useState<NotificationView>("important");

  const attention = useAttentionCounts();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["notifications", view],
    queryFn: () => notificationsApi.listNotifications(view),
    enabled: open,
  });
  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["notifications"] });
    queryClient.invalidateQueries({ queryKey: attentionKeys.all });
  };

  // A row can stand for several copies of the same alert: opening it marks them all read.
  const markReadMutation = useMutation({
    mutationFn: (ids: string[]) => Promise.all(ids.map((id) => notificationsApi.markNotificationRead(id))),
    onSuccess: invalidate,
    meta: { silent: true },
  });
  const markAllMutation = useMutation({
    mutationFn: () => notificationsApi.markAllNotificationsRead(view),
    onSuccess: invalidate,
  });

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  const items = data?.items ?? [];
  const groups = groupNotifications(items);
  const unreadCount = data?.unreadCount ?? attention.unreadNotifications;
  const viewUnread = view === "important" ? unreadCount : (data?.activityUnread ?? 0);

  return (
    <div ref={wrapperRef} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-label={`Notifications${unreadCount > 0 ? `, ${unreadCount} unread` : ""}`}
        aria-expanded={open}
        className="relative flex h-10 w-10 items-center justify-center rounded-full text-fg transition-colors duration-fast ease-smooth hover:bg-accent/[0.06] hover:text-fg"
      >
        <Bell size={18} strokeWidth={1.9} />
        {unreadCount > 0 && (
          <span
            aria-hidden="true"
            className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger-solid px-1 text-2xs font-semibold text-white ring-2 ring-surface"
          >
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
        {/* Visually hidden — announces the unread count changing (e.g. after a 30s poll picks up
            a new order) without needing the dropdown open. */}
        <span className="sr-only" role="status" aria-live="polite">
          {unreadCount > 0 ? `${unreadCount} unread notification${unreadCount === 1 ? "" : "s"}` : ""}
        </span>
      </button>

      {open && (
        <div
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-label="Notifications"
          tabIndex={-1}
          // Fully opaque, not `.glass` — this floats over busy admin content (tables, colored
          // status pills), and translucency there let the content behind visibly bleed through
          // the notification text, hurting legibility.
          // flex-col + the header's shrink-0 + the list's min-h-0 flex-1 keeps the header pinned
          // while only the notification list scrolls, capped at 70vh so the panel never grows tall
          // enough to swallow the page underneath it. Width is viewport-aware: ~full width with a
          // margin on phones, 400px on desktop. Phones pin it under the toolbar edge to edge (less a margin) instead: the
          // bell isn't at the screen's right edge there, so a right-aligned panel would run off the left. `fixed` resolves
          // against the toolbar (its backdrop blur makes it the containing block), so 100% is the toolbar's bottom edge.
          className="absolute right-0 top-full z-50 mt-2 flex max-h-[70dvh] w-[min(92vw,400px)] flex-col overflow-hidden rounded-xl border border-line-subtle/70 bg-surface shadow-floatLg animate-modal-in max-md:fixed max-md:inset-x-2 max-md:top-[calc(100%+6px)] max-md:mt-0 max-md:w-auto"
        >
          <div className="flex shrink-0 flex-col gap-2.5 border-b border-line-subtle px-4 py-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-fg">Notifications</span>
              {viewUnread > 0 && (
                <button
                  onClick={() => markAllMutation.mutate()}
                  className="text-xs text-fg-muted hover:underline"
                  disabled={markAllMutation.isPending}
                >
                  Mark all read
                </button>
              )}
            </div>
            <SegmentedControl<NotificationView>
              aria-label="Which notifications"
              value={view}
              onChange={setView}
              options={[
                { value: "important", label: <TabLabel text="Important" count={data ? unreadCount : attention.unreadNotifications} />, testId: "notifications-important" },
                { value: "activity", label: <TabLabel text="Activity" count={data?.activityUnread ?? 0} />, testId: "notifications-activity" },
              ]}
            />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {isLoading && <p className="px-4 py-8 text-center text-sm text-fg-subtle">Loading…</p>}
            {isError && (
              <div className="px-4 py-8 text-center text-sm text-fg-muted">
                Couldn&rsquo;t load notifications.{" "}
                <button onClick={() => refetch()} className="text-fg-muted hover:underline">
                  Try again
                </button>
              </div>
            )}
            {data && items.length === 0 && <p className="px-4 py-8 text-center text-sm text-fg-subtle">{EMPTY_TEXT[view]}</p>}
            {groups.map(({ latest: n, unreadIds, count }) => {
              const Icon = ICON_BY_TYPE[n.type] ?? Bell;
              const content = (
                <div
                  className={cn(
                    "flex gap-3 border-b border-surface-muted px-4 py-3 text-left transition-colors hover:bg-surface-muted",
                    unreadIds.length > 0 && "bg-surface-muted/50",
                  )}
                >
                  <Icon size={16} className="mt-0.5 shrink-0 text-fg-muted" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-fg">
                      {n.title}
                      {count > 1 && (
                        <span className="ml-1.5 rounded-full bg-accent/[0.06] px-1.5 py-0.5 text-2xs font-semibold tabular-nums text-fg-muted" aria-label={`${count} times`}>
                          ×{count}
                        </span>
                      )}
                    </p>
                    {/* Important items (the brief, parcels needing a look) are read here, so they get their lines; the
                        routine stream stays one line each. */}
                    {n.body && <p className={cn("mt-0.5 text-xs text-fg-muted", view === "important" ? "line-clamp-4 whitespace-pre-line" : "truncate")}>{n.body}</p>}
                    <p className="mt-0.5 text-xs text-fg-subtle"><UiText>{timeAgo(n.createdAt)}</UiText></p>
                  </div>
                  {unreadIds.length > 0 && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brass-400" />}
                </div>
              );

              return n.link ? (
                <Link
                  key={n.id}
                  href={n.link}
                  onClick={() => {
                    setOpen(false);
                    if (unreadIds.length) markReadMutation.mutate(unreadIds);
                  }}
                >
                  {content}
                </Link>
              ) : (
                <button
                  key={n.id}
                  className="w-full"
                  onClick={() => unreadIds.length > 0 && markReadMutation.mutate(unreadIds)}
                >
                  {content}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function TabLabel({ text, count }: { text: string; count: number }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      {text}
      {count > 0 && <span className="text-xs font-semibold tabular-nums text-fg-muted">{count > 99 ? "99+" : count}</span>}
    </span>
  );
}
