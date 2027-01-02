"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Copy, ExternalLink, PackageX, RefreshCw, Truck, Unlink } from "lucide-react";
import { CLOSED_ORDER_STATUSES, PARCEL_CONFLICT_LABEL, courierBookingBlocker, describeParcel, formatVariantLabel, isCourierBookingLost, type Order } from "@clothing-brand/shared";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field } from "@/components/ui/field";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { formatCourierError } from "@/lib/admin/courier-errors";
import { copyToClipboard } from "@/lib/clipboard";
import { cn } from "@/lib/utils";
import { courierStatusDescription, formatPrice, formatStoreDateTime, timeAgo, countLabel } from "@/lib/format";
import { CourierCell } from "../order-badges";
import { COURIER_PROVIDER_LABEL, type OrderPermissions } from "../order-domain";
import type { OrderCommands } from "../use-order-commands";
import { BlockedHint, DetailSection, Fact } from "./detail-section";
import { CountedSinceQuestion } from "@/components/admin/parcel-scans/counted-since-question";
import { SteadfastBridge } from "./steadfast-bridge";
import { AlternateCourierBooking } from "./alternate-courier";
import { CourierNotePanel } from "./courier-note-panel";
import { UnitStepper } from "./unit-stepper";
import type { OrderDetailCommands } from "./use-order-detail-commands";
import { UiText } from "@/components/ui/ui-text";

const LOSS_REASON = { CANCELLED_POST_BOOKING: "Cancelled after booking", PARTIAL_RETURN: "Partial return" } as const;

/** Declare which units of a partially delivered order the customer sent back; the server records the return (what the
 * order charges) and logs the courier loss. The units go back into stock only when the parcel is received (owner decision M2). */
function PartialDelivery({ order, detail, canManage }: { order: Order; detail: OrderDetailCommands; canManage: boolean }) {
  const [returned, setReturned] = useState<Record<string, number>>({});
  useEffect(() => {
    setReturned({});
  }, [order.id]);

  if (order.partialDeliveryReconciledAt) {
    const units = order.items.reduce((sum, i) => sum + i.returnedQuantity, 0);
    return (
      <Alert variant="success" title="Partial delivery reconciled">
        {formatStoreDateTime(order.partialDeliveryReconciledAt)} — {units > 0 ? `${countLabel(units, "unit")} recorded as returned.` : "the customer kept the full shipment."}
      </Alert>
    );
  }
  return (
    <div className="scroll-mt-20 space-y-3 rounded-xl border border-warning-line bg-warning-soft/50 p-3.5 md:scroll-mt-32" data-testid="partial-delivery">
      <p className="flex items-start gap-2 text-sm text-warning-fg">
        <PackageX size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
        The courier reported a partial delivery. Enter how many units of each item the customer sent back; leave 0 for anything they kept. The units go back into stock when you receive the parcel — check for damage then.
      </p>
      <ul className="space-y-2">
        {order.items.map((item) => (
          <li key={item.id} className="ui-card flex items-center justify-between gap-3 p-2.5 text-sm">
            <div className="min-w-0">
              <p className="truncate font-medium text-fg">{item.productNameSnapshot}</p>
              <p className="text-xs text-fg-muted">{[formatVariantLabel(item.sizeSnapshot, item.colorSnapshot, "/"), `Ordered ${item.quantity}`].filter(Boolean).join(" · ")}</p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center justify-end gap-3">
              <label className="flex items-center gap-1.5 text-xs text-fg-muted">
                <UiText>Returned</UiText>
                <Input
                  type="number"
                  min={0}
                  max={item.quantity}
                  step={1}
                  className="w-20"
                  disabled={!canManage}
                  aria-label={`Units of ${item.productNameSnapshot} returned`}
                  value={returned[item.id] ?? 0}
                  onChange={(e) => setReturned({ ...returned, [item.id]: Math.max(0, Math.min(item.quantity, Math.round(Number(e.target.value) || 0))) })}
                />
              </label>
            </div>
          </li>
        ))}
      </ul>
      {canManage && (
        <div className="flex justify-end">
          <Button
            size="sm"
            loading={detail.reconcile.isPending}
            onClick={() =>
              detail.reconcile.mutate({
                items: order.items.map((i) => ({ orderItemId: i.id, returnedQuantity: returned[i.id] ?? 0 })),
              })
            }
          >
            Record what came back
          </Button>
        </div>
      )}
    </div>
  );
}

type ParcelLine = { back: number; damaged: number; lost: boolean };

/** Order statuses whose recorded customer return can be waiting to come back (the server's RETURN_RECEIPT_STATUSES). */
const RETURN_RECEIPT_STATUSES: Order["status"][] = ["DELIVERED", "PARTIALLY_DELIVERED", "RETURNED", "REFUNDED"];

/** A parcel on its way back: a cancelled order whose units are still out (cancelled after it shipped), or a customer return
 * already recorded — approved, reconciled, or the order marked Returned — whose units aren't back yet. Its units go back
 * into stock only when someone has it in hand (inventory recovery F-d, owner decision M2) — never on the courier's word or
 * at the decision. Staff say per item how many came back and how many of those are damaged; anything that didn't come back
 * either stays outstanding or is marked lost by the courier. Only the good units become sellable stock. */
function ParcelComingBack({ order, detail, canManage }: { order: Order; detail: OrderDetailCommands; canManage: boolean }) {
  const [lines, setLines] = useState<Record<string, ParcelLine>>({});
  const [damageNote, setDamageNote] = useState("");
  const [alreadyCounted, setAlreadyCounted] = useState<boolean | null>(null);
  useEffect(() => {
    setLines({});
    setAlreadyCounted(null);
    setDamageNote("");
  }, [order.id]);

  const customerReturn = order.status !== "CANCELLED";
  const out = order.items
    .map((i) => ({ item: i, units: (customerReturn ? i.returnedQuantity : i.quantity) - i.restockedQuantity }))
    .filter((l) => l.units > 0);
  if (!out.length) return null;
  const total = out.reduce((s, l) => s + l.units, 0);
  const lineOf = (id: string, units: number): ParcelLine => lines[id] ?? { back: units, damaged: 0, lost: false };
  const set = (id: string, units: number, patch: Partial<ParcelLine>) => {
    const next = { ...lineOf(id, units), ...patch };
    next.damaged = Math.min(next.damaged, next.back);
    setLines({ ...lines, [id]: next });
  };

  let good = 0;
  let damaged = 0;
  let lost = 0;
  let waiting = 0;
  let countedGood = 0;
  for (const { item, units } of out) {
    const l = lineOf(item.id, units);
    if (order.countedSince?.orderItemIds.includes(item.id)) countedGood += l.back - l.damaged;
    good += l.back - l.damaged;
    damaged += l.damaged;
    if (l.lost) lost += units - l.back;
    else waiting += units - l.back;
  }
  const nothing = good + damaged + lost === 0;
  const summary = [`${good} good`, damaged ? `${damaged} damaged` : "", lost ? `${lost} lost` : ""].filter(Boolean).join(", ");

  const receive = () =>
    detail.receiveReturn.mutate(
      {
        lines: out
          .map(({ item, units }) => {
            const l = lineOf(item.id, units);
            return { orderItemId: item.id, quantity: l.back, damaged: l.damaged, lost: l.lost ? units - l.back : 0 };
          })
          .filter((l) => l.quantity + l.lost > 0),
        damageNote: damaged ? damageNote.trim() || null : null,
        ...(countedGood > 0 && alreadyCounted !== null ? { alreadyCounted } : {}),
      },
      { onSuccess: () => setLines({}) },
    );

  return (
    <div className="space-y-3 rounded-xl border border-warning-line bg-warning-soft/50 p-3.5" data-testid="parcel-coming-back">
      <p className="flex items-start gap-2 text-pretty text-sm text-warning-fg">
        <PackageX size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
        {order.receivedBackAt
          ? `This parcel is back in the shop. Check each item: good units go into stock, damaged ones are written off.`
          : `${customerReturn ? "A recorded return is on its way back." : "Cancelled after it shipped — the parcel is coming back."} ${countLabel(total, "unit")} ${total === 1 ? "goes" : "go"} back into stock when you have it in hand. Check each item: damaged units are written off instead of restocked.`}
      </p>
      <ul className="space-y-2">
        {out.map(({ item, units }) => {
          const l = lineOf(item.id, units);
          const variant = formatVariantLabel(item.sizeSnapshot, item.colorSnapshot, "/");
          const missing = units - l.back;
          return (
            <li key={item.id} className="ui-card space-y-2.5 p-2.5 text-sm" data-testid="parcel-line">
              <div className="min-w-0">
                <p className="truncate font-medium text-fg">{item.productNameSnapshot}</p>
                <p className="text-xs text-fg-muted">{[variant, order.receivedBackAt ? `${units} to check` : customerReturn ? `${units} on the way back` : `${units} out with the courier`].filter(Boolean).join(" · ")}</p>
              </div>
              {canManage && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-fg-muted">
                  <span className="flex items-center gap-2">
                    <span className="w-[4.5rem] sm:w-auto"><UiText>Came back</UiText></span>
                    <UnitStepper label={`Units of ${item.productNameSnapshot} that came back`} value={l.back} max={units} onChange={(v) => set(item.id, units, { back: v })} />
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="w-[4.5rem] sm:w-auto"><UiText>Damaged</UiText></span>
                    <UnitStepper label={`Damaged units of ${item.productNameSnapshot}`} value={l.damaged} max={l.back} onChange={(v) => set(item.id, units, { damaged: v })} />
                  </span>
                </div>
              )}
              {canManage && missing > 0 && (
                <label className="flex items-center gap-2 text-xs text-fg-muted">
                  <Checkbox checked={l.lost} onChange={(e) => set(item.id, units, { lost: e.target.checked })} />
                  {missing} didn&apos;t come back — the courier lost {missing === 1 ? "it" : "them"}
                  {!l.lost && <span className="text-fg-subtle">(otherwise {missing === 1 ? "it stays" : "they stay"} outstanding)</span>}
                </label>
              )}
            </li>
          );
        })}
      </ul>
      {canManage && damaged > 0 && (
        <Field htmlFor="parcel-damage-note" label="What was wrong? (optional)">
          <Input id="parcel-damage-note" placeholder="e.g. box crushed, bottle leaked" maxLength={200} value={damageNote} onChange={(e) => setDamageNote(e.target.value)} />
        </Field>
      )}
      {canManage && countedGood > 0 && order.countedSince && <CountedSinceQuestion at={order.countedSince.at} parcels={1} units={countedGood} value={alreadyCounted} onChange={setAlreadyCounted} />}
      {canManage && (
        <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2">
          {waiting > 0 && <p className="text-xs text-fg-muted">{countLabel(waiting, "unit")} {waiting === 1 ? "stays" : "stay"} outstanding</p>}
          <Button size="sm" className="max-sm:min-h-[44px] max-sm:w-full" disabled={nothing || (countedGood > 0 && alreadyCounted === null)} loading={detail.receiveReturn.isPending} onClick={receive} data-testid="parcel-received">
            Receive — {summary}
          </Button>
        </div>
      )}
    </div>
  );
}

/** 5 — getting the parcel to the customer: the courier booking (book, sync, unlink — through the courier abstraction's
 * endpoints), a manual carrier fallback, partial-delivery reconciliation and the courier-loss ledger. */
/** A booking was sent but the courier's answer was lost (its server failed or timed out). The courier usually made the
 * parcel anyway (2026-11-11: 16 of 16), so this asks for its consignment ID and tracking code instead of offering Book.
 * Booking again stays possible from the list — the server checks the courier for the invoice first. */
const TRACKING_LINK_PATTERN = /^https:\/\/steadfast\.com\.bd\/tl\/[A-Za-z0-9_-]{8,80}$/;

/** Links a parcel that exists on Steadfast to this order: its consignment ID, tracking code and — from the panel's
 * "Copy tracking link" — the public tracking link (it can't be built from the code). `linkOnly`: the order already holds
 * the consignment and only its link is missing. `requireLink`: the link is the only proof (a closed order). */
function LinkParcelForm({ order, commands, linkOnly = false, requireLink = false }: { order: Order; commands: OrderCommands; linkOnly?: boolean; requireLink?: boolean }) {
  const [consignmentId, setConsignmentId] = useState(order.courierConsignmentId ?? "");
  const [trackingCode, setTrackingCode] = useState(order.trackingNumber ?? "");
  const [trackingLink, setTrackingLink] = useState("");
  useEffect(() => {
    setConsignmentId(order.courierConsignmentId ?? "");
    setTrackingCode(order.trackingNumber ?? "");
    setTrackingLink("");
  }, [order.id, order.courierConsignmentId, order.trackingNumber]);
  const link = trackingLink.trim();
  const linkValid = TRACKING_LINK_PATTERN.test(link);
  const ready =
    /^\d{4,20}$/.test(consignmentId.trim()) && /^[A-Za-z0-9]{6,40}$/.test(trackingCode.trim()) && (link === "" ? !(linkOnly || requireLink) : linkValid);
  const id = `${order.id}-${linkOnly ? "link" : "parcel"}`;

  return (
    <form
      className={cn("grid grid-cols-1 gap-3 sm:items-end", linkOnly ? "sm:grid-cols-[1fr_auto]" : "sm:grid-cols-2")}
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) commands.linkCourier(order, consignmentId.trim(), trackingCode.trim(), link || undefined);
      }}
    >
      {!linkOnly && (
        <>
          <Field htmlFor={`${id}-consignment`} label="Consignment ID">
            <Input id={`${id}-consignment`} inputMode="numeric" autoComplete="off" placeholder="e.g. 319011389" value={consignmentId} onChange={(e) => setConsignmentId(e.target.value)} />
          </Field>
          <Field htmlFor={`${id}-tracking`} label="Tracking code">
            <Input id={`${id}-tracking`} autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="SFR…BD" value={trackingCode} onChange={(e) => setTrackingCode(e.target.value)} />
          </Field>
        </>
      )}
      <div className={cn(!linkOnly && "sm:col-span-2")}>
        <Field
          htmlFor={`${id}-link`}
          label={linkOnly || requireLink ? "Tracking link" : "Tracking link (optional)"}
          error={link !== "" && !linkValid ? "Paste the link from “Copy tracking link” — https://steadfast.com.bd/tl/…" : undefined}
        >
          <Input id={`${id}-link`} type="url" inputMode="url" autoComplete="off" spellCheck={false} placeholder="https://steadfast.com.bd/tl/…" value={trackingLink} onChange={(e) => setTrackingLink(e.target.value)} />
        </Field>
      </div>
      <Button type="submit" size="sm" disabled={!ready} loading={commands.pending.link} className={cn(!linkOnly && "sm:col-span-2 sm:justify-self-start")}>
        {linkOnly ? "Save link" : "Link parcel"}
      </Button>
    </form>
  );
}

function LostBookingPanel({ order, commands, canLink }: { order: Order; commands: OrderCommands; canLink: boolean }) {

  return (
    <div className="space-y-3 rounded-xl border border-warning-line bg-warning-soft/50 p-3.5" data-testid="courier-lost-booking">
      <div className="flex items-start gap-2 text-sm text-warning-fg">
        <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
        <div className="space-y-1">
          <p className="font-medium">Sent to {COURIER_PROVIDER_LABEL}, but its answer never came back</p>
          <p className="text-xs text-warning-fg">
            {COURIER_PROVIDER_LABEL} has most likely created this parcel already. Find invoice{" "}
            <span className="whitespace-nowrap font-mono font-medium">{order.orderNumber}</span> in the {COURIER_PROVIDER_LABEL} panel and enter its consignment ID and
            tracking code — the order then moves to Shipped and its label can be printed. Booking again would send a second parcel.
          </p>
        </div>
      </div>
      {canLink && <LinkParcelForm order={order} commands={commands} />}
    </div>
  );
}

/** Where the parcel physically is (docs/WAREHOUSE_OPERATIONS.md §2): SHIPPED is set at the handover scan (orders shipped at
 * booking before D-OF1 may not have left), so this says whether it
 * has actually left, how long it has waited and what to do next — and names facts that disagree. */
function ParcelStageLine({ order }: { order: Order }) {
  const unitsExpectedBack = order.items.reduce(
    (n, i) => n + Math.max(0, (order.status === "CANCELLED" ? i.quantity : i.returnedQuantity) - i.restockedQuantity),
    0,
  );
  const v = describeParcel({
    status: order.status,
    courierConsignmentId: order.courierConsignmentId,
    courierStatus: order.courierStatus,
    courierSyncError: order.courierSyncError,
    courierBookedAt: order.courierBookedAt,
    handedOverAt: order.handedOverAt ?? null,
    receivedBackAt: order.receivedBackAt ?? null,
    returnInspectedAt: order.returnInspectedAt ?? null,
    partialDeliveryReconciledAt: order.partialDeliveryReconciledAt,
    statusChangedAt: order.statusChangedAt ?? order.updatedAt,
    unitsExpectedBack,
  });
  if (v.stage === "CLOSED") return null;
  const late = v.overdue || v.priority >= 3;
  return (
    <div data-testid="parcel-stage" className={cn("rounded-xl border p-3.5 text-sm", late ? "border-warning-line bg-warning-soft/50" : "border-line-subtle")}>
      <p className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-medium text-fg"><UiText>{v.label}</UiText></span>
        {v.since && <span className="text-xs text-fg-subtle">{timeAgo(v.since.toISOString())}</span>}
      </p>
      <p className="mt-0.5 text-fg-muted">{v.meaning}</p>
      {v.nextAction && <p className={cn("mt-1", late ? "font-medium text-warning-fg" : "text-fg")}>{v.nextAction}</p>}
      {v.conflicts.map((c) => (
        <p key={c} className="mt-1 flex items-start gap-1.5 text-warning-fg">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" /> {PARCEL_CONFLICT_LABEL[c]}
        </p>
      ))}
    </div>
  );
}

export function DeliverySection({
  order,
  commands,
  detail,
  perms,
}: {
  order: Order;
  commands: OrderCommands;
  detail: OrderDetailCommands;
  perms: OrderPermissions;
}) {
  const [manual, setManual] = useState<{ carrier: string; trackingNumber: string } | null>(null);
  useEffect(() => setManual(null), [order.id]);

  const booked = Boolean(order.courierConsignmentId);
  const lostBooking = isCourierBookingLost(order);
  const deleted = Boolean(order.deletedAt);
  const bookBlocker = courierBookingBlocker(order);
  const open = !CLOSED_ORDER_STATUSES.includes(order.status) && order.status !== "DELIVERED" && order.status !== "PARTIALLY_DELIVERED";
  const trackingCode = order.trackingNumber || order.courierConsignmentId || "";
  const manualValue = manual ?? { carrier: order.carrier ?? "", trackingNumber: order.trackingNumber ?? "" };

  return (
    <DetailSection title="Delivery & courier" icon={Truck} testId="order-delivery">
      <div className="space-y-4">
        {booked && <ParcelStageLine order={order} />}
        {booked ? (
          <div className="ui-inset space-y-2 bg-surface-muted p-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md bg-accent px-2 py-0.5 text-xs font-bold text-accent-fg">{COURIER_PROVIDER_LABEL}</span>
              <CourierCell order={order} compact />
              {trackingCode && (
                <IconButton size="sm" aria-label="Copy tracking code" onClick={() => copyToClipboard(trackingCode, "Tracking code copied")}>
                  <Copy size={13} />
                </IconButton>
              )}
              {perms.courier && !deleted && (
                <div className="ml-auto flex flex-wrap gap-1.5">
                  {order.courierExternal ? (
                    <Button variant="outline" size="sm" loading={commands.pending.external} onClick={() => commands.setCourierExternal([order], false)}>
                      <RefreshCw size={13} /> Check on our account
                    </Button>
                  ) : (
                    <Button variant="outline" size="sm" loading={commands.pending.sync} onClick={() => commands.syncCourier(order)}>
                      <RefreshCw size={13} /> Sync now
                    </Button>
                  )}
                  <Button variant="ghost" size="sm" loading={commands.pending.unlink} onClick={() => commands.unlinkCourier(order)}>
                    <Unlink size={13} /> Unlink
                  </Button>
                </div>
              )}
            </div>
            {order.courierExternal ? (
              <p className="text-xs text-fg-muted">
                Booked on another courier account — this store can&apos;t check its status, so nothing updates on its own. Set the
                order&apos;s status by hand when it&apos;s delivered or comes back.
              </p>
            ) : (
              <p className="text-xs text-fg-muted">
                {order.courierStatus ? courierStatusDescription(order.courierStatus) : "Booked — the courier hasn't reported a status yet."} ·{" "}
                {order.courierStatusSyncedAt ? `last synced ${timeAgo(order.courierStatusSyncedAt)}` : "never synced"}
              </p>
            )}
            {order.courierSyncError && <CourierSyncError raw={order.courierSyncError} />}
            {open && !order.courierExternal && (
              <p className="text-xs text-fg-muted">
                The order moves to Delivered, Partially delivered or Cancelled automatically when the courier reports a final outcome.
              </p>
            )}
            <dl className="grid grid-cols-2 gap-2 pt-1">
              <Fact label="Consignment">{order.courierConsignmentId}</Fact>
              {order.trackingNumber && <Fact label="Tracking code" className="break-all">{order.trackingNumber}</Fact>}
              {order.courierBookedAt && <Fact label="Booked">{formatStoreDateTime(order.courierBookedAt)}</Fact>}
              {order.courierTrackingLink && (
                <Fact label="Tracking page">
                  <a href={order.courierTrackingLink} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-info-fg hover:underline">
                    <UiText>Open</UiText> <ExternalLink size={12} aria-hidden="true" />
                  </a>
                </Fact>
              )}
            </dl>
            {perms.courier && !deleted && !order.courierTrackingLink && (
              <div className="space-y-2 border-t border-line-subtle pt-3" data-testid="courier-add-link">
                <p className="text-xs text-fg-muted">
                  No tracking link yet. In the {COURIER_PROVIDER_LABEL} panel, open parcel {order.courierConsignmentId}, press “Copy tracking link” and paste it here.
                </p>
                <LinkParcelForm order={order} commands={commands} linkOnly />
              </div>
            )}
          </div>
        ) : lostBooking ? (
          <LostBookingPanel order={order} commands={commands} canLink={perms.courier && !deleted} />
        ) : (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-line p-3.5">
            <p className="min-w-[10rem] flex-1 text-sm text-fg-muted">Not booked with a courier yet.</p>
            {perms.courier && !bookBlocker && (
              <Button size="sm" loading={commands.pending.book} onClick={() => commands.bookCourier(order, order.payment?.codToCollect)}>
                <Truck size={14} /> Book with {COURIER_PROVIDER_LABEL}
              </Button>
            )}
            {perms.courier && bookBlocker && !deleted && <BlockedHint>{bookBlocker}.</BlockedHint>}
            {perms.courierNotConnected && !bookBlocker && (
              <BlockedHint>
                {COURIER_PROVIDER_LABEL} isn&apos;t connected to this store yet —{" "}
                <Link href="/admin/settings?pane=integrations" className="font-medium text-fg underline underline-offset-2 hover:text-accent">
                  add its API keys in Settings › Integrations
                </Link>
                .
              </BlockedHint>
            )}
          </div>
        )}

        {booked && !order.courierExternal && (!order.carrier || order.carrier.toUpperCase() === "STEADFAST") && (
          <SteadfastBridge order={order} canManage={perms.courier && !deleted} />
        )}

        {!booked && !lostBooking && perms.courier && !deleted && !bookBlocker && <AlternateCourierBooking order={order} />}

        {!booked && !lostBooking && perms.courier && !deleted && (
          <details className="ui-inset p-3.5" data-testid="courier-link-panel-parcel">
            <summary className="cursor-pointer text-sm font-medium text-fg">Booked in the {COURIER_PROVIDER_LABEL} panel? Link its parcel</summary>
            <div className="mt-3 space-y-3">
              <p className="text-xs text-fg-muted">
                Open the parcel in the {COURIER_PROVIDER_LABEL} panel and copy its ID, tracking code and “Copy tracking link”.{" "}
                {open ? "The order then moves to Shipped and its status follows the courier." : "The order's status and stock stay as they are; only the parcel is recorded."}
              </p>
              <LinkParcelForm order={order} commands={commands} requireLink={!open} />
            </div>
          </details>
        )}

        {(booked || open) && <CourierNotePanel order={order} detail={detail} canEdit={perms.manage && !deleted} />}

        {order.status === "PARTIALLY_DELIVERED" && <PartialDelivery order={order} detail={detail} canManage={perms.manage && !deleted} />}
        {(order.status === "CANCELLED" || RETURN_RECEIPT_STATUSES.includes(order.status)) && !deleted && (
          <ParcelComingBack order={order} detail={detail} canManage={perms.returns} />
        )}

        {order.courierLosses && order.courierLosses.length > 0 && (
          <div>
            <p className="mb-1.5 text-xs font-semibold text-fg-subtle">Courier loss ledger</p>
            <ul className="ui-inset divide-y divide-line-subtle text-sm">
              {order.courierLosses.map((l) => (
                <li key={l.id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span className="text-fg">{LOSS_REASON[l.reason]}</span>
                  <span className="text-right text-xs text-fg-muted">
                    <span className="font-medium tabular-nums text-fg">{formatPrice(l.amount)}</span> est. return fee · {formatStoreDateTime(l.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {perms.manage && !deleted && (
          <details className="ui-inset group px-3.5 py-2.5" open={Boolean(!booked && (order.carrier || order.trackingNumber))}>
            <summary className="cursor-pointer select-none text-sm font-medium text-fg">Manual carrier (fallback)</summary>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
              <Field htmlFor="manual-carrier" label="Carrier">
                <Input id="manual-carrier" placeholder="e.g. Pathao" value={manualValue.carrier} onChange={(e) => setManual({ ...manualValue, carrier: e.target.value })} />
              </Field>
              <Field htmlFor="manual-tracking" label="Tracking number">
                <Input id="manual-tracking" value={manualValue.trackingNumber} onChange={(e) => setManual({ ...manualValue, trackingNumber: e.target.value })} />
              </Field>
              <Button
                variant="outline"
                size="sm"
                className="h-10"
                loading={detail.details.isPending}
                disabled={!manual}
                onClick={() => detail.details.mutate({ carrier: manualValue.carrier || null, trackingNumber: manualValue.trackingNumber || null }, { onSuccess: () => setManual(null) })}
              >
                Save
              </Button>
            </div>
          </details>
        )}
      </div>
    </DetailSection>
  );
}

/** A failed courier sync in plain words with what to do next; the courier's raw message stays one tap away for support. */
function CourierSyncError({ raw }: { raw: string }) {
  const formatted = formatCourierError(raw);
  return (
    <div className="rounded-lg border border-danger-line bg-danger-soft px-3 py-2 text-xs text-danger-fg">
      <p className="flex items-start gap-1.5 font-medium">
        <AlertTriangle size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
        <span>
          {formatted.summary}. {formatted.action} Showing the last known status — if the consignment was cancelled in the courier panel, unlink it.
        </span>
      </p>
      <details className="mt-1 pl-5">
        <summary className="cursor-pointer select-none hover:underline">Courier&apos;s message</summary>
        <p className="mt-0.5 break-words font-mono">{formatted.raw}</p>
      </details>
    </div>
  );
}
