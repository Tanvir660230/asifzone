"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  UserX,
  Gift,
  Phone,
  PhoneCall,
  MessageCircle,
  Send,
  Ban,
  ShieldAlert,
  ShoppingBag,
  RotateCcw,
  Package,
  Heart,
  History,
  Radar,
  Plus,
  MoreHorizontal,
} from "lucide-react";
import { toBdInternationalDigits, type OrderStatus, DISPLAY_LOCALE } from "@clothing-brand/shared";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StoreBalanceCard } from "@/components/admin/customers/store-balance-card";
import { CustomerTimelineList } from "@/components/admin/softphone/customer-timeline";
import { Timeline, TimelineItem } from "@/components/ui/timeline";
import { Badge } from "@/components/ui/badge";
import { OrderStatusBadge } from "@/components/admin/orders/order-badges";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { toast } from "@/components/ui/toast";
import { SmsComposer } from "@/components/admin/sms-composer";
import * as adminCustomersApi from "@/lib/api/admin-customers";
import { formatPrice, formatStoreDate, formatStoreDateTime, orderStatusLabel } from "@/lib/format";
import { ApiError } from "@/lib/api-client";
import { RecordNotShown } from "@/components/admin/record-not-shown";
import { cn } from "@/lib/utils";
import { useCapability } from "@/hooks/use-capability";
import { OwnFieldsCard } from "@/components/admin/own-fields/own-fields-card";
import { OwnTagChips } from "@/components/admin/own-tags/own-tag-chips";
import { OwnTagPicker } from "@/components/admin/own-tags/own-tag-picker";
import { TAG_META } from "@/lib/customer-tags";
import { useProviderCapabilities } from "@/hooks/use-provider-capabilities";
import { CallLink } from "@/components/admin/softphone/call-link";
import { CourierRecord, CourierTrustBadge } from "@/components/admin/orders/courier-record";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { useOrderPermissions } from "@/components/admin/orders/order-domain";
import { RecordTasks } from "@/components/admin/tasks/record-tasks";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { timelineLabel } from "@/lib/admin/sentence-words";
import { fill } from "@/lib/ui-words";

interface CustomerDetailPanelProps {
  customerId: string;
  /** Kept for callers; the page goes back through the top bar (breadcrumb on desktop, back arrow on phones). */
  onClose?: () => void;
  variant?: "page" | "drawer";
  /** Scrolls to and focuses the Send SMS box once the customer loads — set when opened from the
   * row's dedicated "Send SMS" action, so it does something distinct from the plain "View" action. */
  focusSms?: boolean;
}

function waLink(phone: string, message: string): string {
  return `https://wa.me/${toBdInternationalDigits(phone)}?text=${encodeURIComponent(message)}`;
}

export function CustomerDetailPanel({ customerId: id, variant = "page", focusSms }: CustomerDetailPanelProps) {
  const say = useUiWords();
  const { sms: smsAvailable } = useProviderCapabilities(); // Phase 12 D-4: the SMS composer only when SMS is configured
  const queryClient = useQueryClient();
  const { confirm, dialog: confirmDialog } = useConfirmDialog();
  const [pointsDelta, setPointsDelta] = useState("");
  const [pointsReason, setPointsReason] = useState("");
  const [notesDraft, setNotesDraft] = useState<string | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLButtonElement>(null);
  const [smsBody, setSmsBody] = useState("");
  const smsTextareaRef = useRef<HTMLTextAreaElement>(null);
  const hasAutoFocusedSms = useRef(false);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["admin-customer", id],
    queryFn: () => adminCustomersApi.getCustomer(id),
  });

  useEffect(() => {
    if (!focusSms || hasAutoFocusedSms.current || !data?.customer.phone) return;
    hasAutoFocusedSms.current = true;
    smsTextareaRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    smsTextareaRef.current?.focus();
  }, [focusSms, data?.customer.phone]);

  function invalidate() {
    queryClient.invalidateQueries({ queryKey: ["admin-customer", id] });
    queryClient.invalidateQueries({ queryKey: ["admin-customers"] });
    queryClient.invalidateQueries({ queryKey: ["admin-customer-stats"] });
  }

  const adjustMutation = useMutation({
    mutationFn: () => adminCustomersApi.adjustPoints(id, Number(pointsDelta), pointsReason || undefined),
    onSuccess: () => {
      invalidate();
      toast.success("Points adjusted");
      setPointsDelta("");
      setPointsReason("");
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : "Failed to adjust points"),
  });

  const fieldsMutation = useMutation({
    mutationFn: (input: Parameters<typeof adminCustomersApi.updateCustomerAdminFields>[1]) =>
      adminCustomersApi.updateCustomerAdminFields(id, input),
    onSuccess: () => {
      invalidate();
      toast.success("Customer updated");
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : "Failed to update customer"),
  });

  // The Courier record card (2026-12-08): the same verdict as the order page, with every past check of the phone.
  const orderPerms = useOrderPermissions();
  const canTag = useCapability("customers.manage");
  const scoreMutation = useMutation({
    mutationFn: () => adminCustomersApi.checkCustomerDeliveryScore(id),
    onSuccess: () => {
      invalidate();
      queryClient.invalidateQueries({ queryKey: ["order-risk"] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : "Couldn't check with the courier"),
  });

  const smsMutation = useMutation({
    mutationFn: () => adminCustomersApi.sendAdHocSms(id, smsBody),
    onSuccess: () => {
      invalidate();
      toast.success("SMS sent");
      setSmsBody("");
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : "Failed to send SMS"),
  });

  const outerClassName = variant === "page" ? "space-y-5" : "space-y-5 p-5";

  if (isError && !data) {
    return (
      <div className={outerClassName}>
        <RecordNotShown error={error} onRetry={() => void refetch()} icon={UserX} goneTitle="This customer isn't here" failedTitle="The customer couldn't load" backHref="/admin/customers" backLabel="All customers" />
      </div>
    );
  }

  if (isLoading || !data) {
    return (
      <div className={outerClassName}>
        <p className="py-10 text-center text-sm text-fg-subtle"><UiText>Loading…</UiText></p>
      </div>
    );
  }

  const { customer } = data;
  const notesValue = notesDraft ?? customer.adminNotes ?? "";

  async function toggleBlocked() {
    if (!customer.isBlocked) {
      const ok = await confirm(
        fill(say("Block {name}? This just flags the account for staff — it doesn't stop them from checking out."), { name: customer.name }),
        "Block",
      );
      if (!ok) return;
    }
    fieldsMutation.mutate({ isBlocked: !customer.isBlocked });
  }

  function toggleCodRisk() {
    fieldsMutation.mutate({ codRisk: !customer.codRisk });
  }

  // The page reads like the order page (one record layout across the console): title and actions, then the work on
  // the left (purchases, orders, messages, history) and the reference on the right (balance, addresses, points, notes).
  // The drawer keeps one column.
  const headerSection = (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-sans text-2xl font-semibold tracking-tight text-fg sm:leading-10">{customer.name}</h1>
          </div>
          {/* Phone first: most buyers here are a COD phone number, not an account (ChatGPT consultation 5). */}
          <p className="text-sm text-fg-muted">
            {customer.phone && <span className="tabular-nums text-fg">{customer.phone}</span>}
            {customer.phone && " · "}
            {customer.email ? `${customer.email} · ` : ""}<UiText>Joined {formatStoreDate(customer.createdAt)}</UiText>
          </p>
          {(customer.phone || customer.tags.length > 0 || Boolean(customer.ownTags?.length)) && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {customer.phone && (
                <span data-testid="customer-trust-line" className="inline-flex">
                  <CourierTrustBadge score={customer.deliveryScore ?? null} onCheck={orderPerms.manage && orderPerms.courierConfigured ? () => scoreMutation.mutate() : undefined} checking={scoreMutation.isPending} />
                </span>
              )}
              {customer.tags.map((tag) => {
                const meta = TAG_META[tag];
                const Icon = meta.icon;
                return (
                  <span
                    key={tag}
                    className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium", meta.className)}
                  >
                    <Icon size={11} /> <UiText>{meta.label}</UiText>
                  </span>
                );
              })}
              <OwnTagChips tags={customer.ownTags} />
            </div>
          )}
        </div>
        <div data-phone-row="" className="flex flex-wrap items-center gap-2">
          {/* The everyday reason to open a customer: they want something again. New order opens with their number, which
              fills their name and last address — only the product is left to pick. */}
          {customer.phone && orderPerms.manage && (
            <Link href={`/admin/orders/new?phone=${encodeURIComponent(customer.phone)}`} className={cn(buttonVariants({ size: "sm" }), "max-sm:px-2.5")} data-testid="customer-new-order">
              <Plus size={14} aria-hidden="true" /> <UiText>New order</UiText>
            </Link>
          )}
          {customer.phone && (
            <>
              <CallLink phone={customer.phone} name={customer.name} className={cn(buttonVariants({ variant: "outline", size: "sm" }), "max-sm:px-2.5")}>
                <Phone size={14} /> <UiText>Call</UiText>
              </CallLink>
              <a href={waLink(customer.phone, `Hi ${customer.name.split(" ")[0]}, `)} target="_blank" rel="noreferrer">
                <Button variant="outline" size="sm" className="max-sm:px-2.5">
                  <MessageCircle size={14} /> WhatsApp
                </Button>
              </a>
            </>
          )}
          {canTag && <OwnTagPicker kind="customers" rows={[customer]} className="max-sm:px-2.5" />}
          {/* The rare, careful actions sit behind More so the row is the three everyday ones; a flag or block in force
              still shows as a coloured chip in the tags. */}
          <Button
            ref={moreRef}
            variant={customer.isBlocked ? "destructive" : "outline"}
            size="sm"
            aria-label={say("More actions")}
            aria-haspopup="menu"
            aria-expanded={moreOpen}
            disabled={fieldsMutation.isPending}
            onClick={() => setMoreOpen((v) => !v)}
            data-testid="customer-more"
          >
            <MoreHorizontal size={14} aria-hidden="true" />
            {customer.isBlocked && <span><UiText>Blocked</UiText></span>}
          </Button>
          <DropdownMenu
            open={moreOpen}
            onClose={() => setMoreOpen(false)}
            anchorRef={moreRef}
            label="More actions"
            items={[
              { label: customer.codRisk ? "Unflag COD risk" : "Flag COD risk", icon: ShieldAlert, onClick: toggleCodRisk },
              { label: customer.isBlocked ? "Unblock" : "Block", icon: Ban, onClick: toggleBlocked, destructive: !customer.isBlocked },
            ]}
          />
        </div>
      </div>
    </>
  );
  const riskSection = (
    <>
      {customer.riskSignals.length > 0 && (
        <div className="flex items-start gap-2 rounded-lg border border-danger-line bg-danger-soft px-4 py-3 text-sm text-danger-fg">
          <Radar size={16} className="mt-0.5 shrink-0" />
          <div>
            <p className="font-medium"><UiText>Auto-flagged as suspicious — not proof, worth a look:</UiText></p>
            <ul className="mt-1 list-inside list-disc space-y-0.5">
              {customer.riskSignals.map((signal) => (
                <li key={signal}><UiText>{signal}</UiText></li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </>
  );
  const purchasesSection = (
    <>
      <Card>
        <CardHeader>
          <CardTitle><UiText>Purchases</UiText></CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-3 gap-x-3 gap-y-3 sm:gap-4">
            {[
              { label: "Total orders", value: String(customer.purchaseAnalytics.totalOrders) },
              { label: "Delivered", value: String(customer.purchaseAnalytics.deliveredOrders) },
              { label: "Cancelled", value: String(customer.purchaseAnalytics.cancelledOrders) },
              { label: "Return rate", value: `${customer.purchaseAnalytics.returnRate.toFixed(0)}%` },
              { label: "Avg. order value", value: formatPrice(customer.purchaseAnalytics.averageOrderValue) },
              { label: "Lifetime spend", value: formatPrice(customer.purchaseAnalytics.lifetimeSpend) },
            ].map((stat) => (
              <div key={stat.label}>
                <p className="text-xs text-fg-subtle"><UiText>{stat.label}</UiText></p>
                <p className="mt-0.5 font-sans text-lg font-semibold tabular-nums text-fg">{stat.value}</p>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </>
  );
  const balanceSection = (
    <>
      <StoreBalanceCard customerId={customer.id} />
    </>
  );
  const favSection = (
    <>
      {customer.favoriteProducts.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Package size={16} className="text-info-fg" /> <UiText>Favourite products</UiText>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1.5 text-sm">
            {customer.favoriteProducts.map((p) => (
              <div key={p.productId ?? p.name} className="flex items-center justify-between">
                {p.productId ? (
                  <Link href={`/admin/products/${p.productId}/edit`} className="text-fg hover:text-accent hover:underline">
                    {p.name}
                  </Link>
                ) : (
                  <span className="text-fg">{p.name}</span>
                )}
                <span className="text-fg-subtle">×{p.quantity}</span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </>
  );
  const smsSection = (
    <>
      {smsAvailable && (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Send size={16} className="text-info-fg" /> <UiText>Send SMS</UiText>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {customer.phone ? (
            <>
              <SmsComposer
                value={smsBody}
                onChange={setSmsBody}
                textareaRef={smsTextareaRef}
                previewContext={{
                  name: customer.name,
                  phone: customer.phone,
                  totalSpent: customer.totalSpent,
                  lastOrderAt: customer.lastOrderAt,
                }}
              />
              <div className="flex justify-end">
                <Button
                  size="sm"
                  disabled={!smsBody.trim() || smsMutation.isPending}
                  onClick={() => smsMutation.mutate()}
                >
                  <Send size={14} /> Send SMS
                </Button>
              </div>
            </>
          ) : (
            <p className="text-sm text-fg-subtle"><UiText>This customer has no phone number on file.</UiText></p>
          )}
        </CardContent>
      </Card>
      )}
    </>
  );
  const smsHistorySection = (
    <>
      {customer.smsHistory.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <History size={16} className="text-fg-muted" /> <UiText>SMS History</UiText>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {customer.smsHistory.map((entry) => (
              <div key={entry.id} className="ui-inset p-3 text-sm">
                <div className="flex items-center justify-between gap-3">
                  <span className="font-medium text-fg">{entry.campaignName}</span>
                  <Badge
                    className={
                      entry.status === "SENT"
                        ? "bg-success-100 text-success-fg"
                        : entry.status === "FAILED"
                          ? "bg-danger-100 text-danger-fg"
                          : undefined
                    }
                  >
                    {entry.status.charAt(0) + entry.status.slice(1).toLowerCase()}
                  </Badge>
                </div>
                <p className="mt-1 text-fg-muted">{entry.body}</p>
                <p className="mt-1 text-xs text-fg-subtle">
                  {entry.sentAt ? new Date(entry.sentAt).toLocaleString(DISPLAY_LOCALE) : new Date(entry.createdAt).toLocaleString(DISPLAY_LOCALE)}
                  {entry.error && <span className="text-danger-fg"> · {entry.error}</span>}
                </p>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </>
  );
  const notesSection = (
    <>
      <OwnFieldsCard key={customer.id} place="customers" recordId={customer.id} held={customer.ownFields} canEdit={canTag} />
      <Card>
        <CardHeader>
          <CardTitle><UiText>Notes</UiText></CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          <Textarea
            rows={3}
            aria-label={say("Internal notes")}
            placeholder="Internal notes — not visible to the customer (e.g. &quot;Wants blue color&quot;, &quot;Call before delivery&quot;)"
            value={notesValue}
            onChange={(e) => setNotesDraft(e.target.value)}
          />
          <div className="flex justify-end">
            <Button
              variant="outline"
              size="sm"
              disabled={fieldsMutation.isPending}
              onClick={() => fieldsMutation.mutate({ adminNotes: notesValue || null })}
            >
              Save notes
            </Button>
          </div>
        </CardContent>
      </Card>
    </>
  );
  const addressesSection = (
    <>
        <Card>
          <CardHeader>
            <CardTitle><UiText>Addresses ({customer.addresses.length})</UiText></CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-fg">
            {customer.addresses.length === 0 && <p className="text-fg-subtle"><UiText>No saved addresses.</UiText></p>}
            {customer.addresses.map((address) => (
              <div key={address.id} className="rounded border border-line-subtle p-3">
                <div className="flex items-center gap-2">
                  <p className="font-medium text-fg">{address.fullName}</p>
                  {address.isDefault && <Badge><UiText>Default</UiText></Badge>}
                </div>
                <p>{address.phone}</p>
                <p>
                  {address.addressLine}, {address.area}, {address.district}, {address.division}
                </p>
              </div>
            ))}
          </CardContent>
        </Card>
    </>
  );
  const pointsSection = (
    <>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Gift size={16} className="text-info-fg" /> <UiText>Reward Points</UiText>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p className="font-sans text-2xl font-semibold tracking-tight text-fg">{customer.rewardPoints.toLocaleString(DISPLAY_LOCALE)}</p>
            <div className="flex items-center gap-2">
              <Input
                type="number"
                aria-label={say("Points to add or take away")}
                placeholder="+/- points"
                value={pointsDelta}
                onChange={(e) => setPointsDelta(e.target.value)}
                className="w-28"
              />
              <Input
                aria-label={say("Reason for the points")}
                placeholder="Reason"
                value={pointsReason}
                onChange={(e) => setPointsReason(e.target.value)}
                className="flex-1"
              />
              <Button
                size="sm"
                variant="outline"
                disabled={!pointsDelta || Number(pointsDelta) === 0 || adjustMutation.isPending}
                onClick={() => adjustMutation.mutate()}
              >
                Apply
              </Button>
            </div>
            {customer.pointsLedger.length > 0 && (
              <ul className="max-h-32 space-y-1 overflow-y-auto border-t border-line-subtle pt-2 text-xs text-fg-muted">
                {customer.pointsLedger.map((entry) => (
                  <li key={entry.id} className="flex justify-between">
                    <span>{entry.reason}</span>
                    <span className={entry.points >= 0 ? "text-success-fg" : "text-danger-fg"}>
                      {entry.points >= 0 ? "+" : ""}
                      {entry.points}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
    </>
  );
  const ordersSection = (
    <>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShoppingBag size={16} className="text-fg-muted" /> <UiText>Order history ({customer.orders.length})</UiText>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {customer.orders.length === 0 && <p className="text-fg-subtle"><UiText>No orders yet.</UiText></p>}
          {/* The whole row opens the order (one big target on a phone); the number never breaks, the status reads as words. */}
          {customer.orders.map((order) => (
            <Link
              key={order.id}
              href={`/admin/orders/${order.id}`}
              className="ui-inset flex items-center justify-between gap-3 p-3 transition-colors hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <span className="min-w-0">
                <span className="block truncate whitespace-nowrap font-medium tabular-nums text-fg">{order.orderNumber}</span>
                <span className="block text-xs text-fg-subtle">{formatStoreDate(order.createdAt)}</span>
              </span>
              <span className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-3">
                <span className="font-semibold tabular-nums text-fg">{formatPrice(order.total)}</span>
                <OrderStatusBadge status={order.status as OrderStatus} short />
              </span>
            </Link>
          ))}
        </CardContent>
      </Card>
    </>
  );
  const wishlistSection = (
    <>
      {customer.wishlistItems.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Heart size={16} className="text-fg-muted" /> <UiText>Wishlist ({customer.wishlistItems.length})</UiText>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            {customer.wishlistItems.map((item) => (
              <p key={item.id}>
                <Link
                  href={`/product/${item.product.slug}`}
                  prefetch={false}
                  target="_blank"
                  className="text-info-fg hover:underline"
                >
                  {item.product.name}
                </Link>
              </p>
            ))}
          </CardContent>
        </Card>
      )}
    </>
  );
  // Two history cards told the same orders twice (audit 2026-12-24): with a phone, "Calls, chats and orders" has every order,
  // so the second card keeps only what it alone knows — points and texts. Without a phone it stays the whole timeline.
  const accountTimeline = customer.phone ? customer.timeline.filter((entry) => entry.type !== "ORDER") : customer.timeline;
  const timelineSection = (
    <>
      {customer.phone && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <PhoneCall size={16} className="text-fg-muted" /> <UiText>Calls, chats and orders</UiText>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <CustomerTimelineList phone={customer.phone} />
          </CardContent>
        </Card>
      )}

      {accountTimeline.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <RotateCcw size={16} className="text-fg-muted" /> <UiText>{customer.phone ? "Points and texts" : "Timeline"}</UiText>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <Timeline aria-label={say("Customer history")}>
              {accountTimeline.slice(0, 25).map((entry, i, shown) => (
                <TimelineItem
                  key={i}
                  tone={entry.type === "ORDER" ? "info" : entry.type === "POINTS" ? "success" : "neutral"}
                  title={timelineLabel(say, entry.label)}
                  time={entry.date}
                  timeLabel={formatStoreDateTime(entry.date)}
                  meta={entry.type === "ORDER" && entry.detail ? fill(say("Now: {status}"), { status: say(orderStatusLabel(entry.detail)) }) : entry.detail}
                  last={i === shown.length - 1}
                />
              ))}
            </Timeline>
          </CardContent>
        </Card>
      )}
    </>
  );

  const courierSection = customer.phone ? (
    <CourierRecord
      score={customer.deliveryScore ?? null}
      checks={customer.courierChecks ?? []}
      riskOrderId={customer.orders[0]?.id ?? null}
      advanceOrder={null}
      canCheck={orderPerms.manage && orderPerms.courierConfigured}
      onCheck={() => scoreMutation.mutate()}
      checking={scoreMutation.isPending}
      showHistory
    />
  ) : null;

  return (
    <div className={outerClassName}>
      {headerSection}
      {variant === "page" ? (
        // Phone (ChatGPT consultation 5): the trust chip is in the header, then Orders, the full Courier record, Calls and
        // chats, the rest; Notes lead the side column. On a laptop the two wrappers are the two columns; below lg they are
        // display:contents, so their parts become one column ordered by `order` — one copy of each card.
        <div className="flex flex-col gap-5 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(300px,360px)] lg:items-start">
          <div className="contents lg:block lg:min-w-0 lg:space-y-5">
            <div className="order-1 min-w-0 space-y-5">
              {riskSection}
              {ordersSection}
            </div>
            <div className="order-3 min-w-0 space-y-5">
              {timelineSection}
              {purchasesSection}
              {smsSection}
              {smsHistorySection}
            </div>
          </div>
          <div className="contents lg:block lg:min-w-0 lg:space-y-5">
            {courierSection && <div className="order-2 min-w-0">{courierSection}</div>}
            <aside className="order-4 min-w-0 space-y-5">
              {notesSection}
              {balanceSection}
              {addressesSection}
              {pointsSection}
              <RecordTasks type="CUSTOMER" id={customer.id} label={customer.name} />
              {favSection}
              {wishlistSection}
            </aside>
          </div>
        </div>
      ) : (
        <>
          {riskSection}
          {courierSection}
          {purchasesSection}
          {balanceSection}
          {favSection}
          {smsSection}
          {smsHistorySection}
          <RecordTasks type="CUSTOMER" id={customer.id} label={customer.name} />
          {notesSection}
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 max-sm:gap-4">
            {addressesSection}
            {pointsSection}
          </div>
          {ordersSection}
          {wishlistSection}
          {timelineSection}
        </>
      )}
      {confirmDialog}
    </div>
  );
}
