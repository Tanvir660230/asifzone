"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Copy, ExternalLink, MessageCircle, Pencil, Phone, Plus, User } from "lucide-react";
import {
  BD_DIVISION_BY_DISTRICT,
  customerDetailsEditBlocker,
  toBdInternationalDigits,
  updateOrderDetailsSchema,
  type Order,
} from "@clothing-brand/shared";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { DistrictAreaFields } from "@/components/admin/district-area-fields";
import { Textarea } from "@/components/ui/textarea";
import { tidyPhoneInput } from "@/lib/phone-input";
import { useAddressAutofill } from "@/hooks/use-address-autofill";
import { PlaceReadout } from "../place-readout";
import { copyToClipboard } from "@/lib/clipboard";
import { courierWaitingFor, steadfastPanelUrl } from "@/lib/api/admin-courier";
import { cn } from "@/lib/utils";
import { initials } from "@/lib/format";
import { CourierTrustBadge } from "../courier-record";
import { OrderSourceLine } from "../order-source";
import type { OrderPermissions } from "../order-domain";
import { BlockedHint, DetailSection } from "./detail-section";
import type { OrderDetailCommands } from "./use-order-detail-commands";
import { CallLink } from "@/components/admin/softphone/call-link";
import { UiText } from "@/components/ui/ui-text";

interface Draft {
  customerName: string;
  customerPhone: string;
  altPhone: string;
  shippingDistrict: string;
  shippingArea: string;
  shippingAddressLine: string;
}

function waLink(phone: string, message: string): string {
  return `https://wa.me/${toBdInternationalDigits(phone)}?text=${encodeURIComponent(message)}`;
}

/** 2 — who the order is for and where it goes; contact shortcuts; correcting name/phone/address before booking. */
/** `stacked`: one column regardless of viewport — for the narrow side column of the full page. */
export function CustomerSection({ order, detail, perms, stacked = false }: { order: Order; detail: OrderDetailCommands; perms: OrderPermissions; stacked?: boolean }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  // A changed address: an empty thana fills itself, and a pick the new address contradicts is pointed out.
  const { read: placeRead, pick: pickPlace } = useAddressAutofill(
    draft?.shippingAddressLine ?? "",
    { district: draft?.shippingDistrict ?? "", area: draft?.shippingArea ?? "" },
    (next) => setDraft((d) => (d ? { ...d, shippingDistrict: next.district, shippingArea: next.area } : d)),
    draft !== null,
  );
  useEffect(() => {
    setDraft(null);
    setError(null);
  }, [order.id]);

  const blocker = customerDetailsEditBlocker(order);
  const fullAddress = [order.shippingAddressLine, order.shippingArea, order.shippingDistrict, order.shippingDivision].filter(Boolean).join(", ");
  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${fullAddress}, Bangladesh`)}`;

  function startEdit() {
    setError(null);
    setDraft({
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      altPhone: order.altPhone ?? "",
      shippingDistrict: order.shippingDistrict,
      shippingArea: order.shippingArea,
      shippingAddressLine: order.shippingAddressLine,
    });
  }

  function save() {
    if (!draft) return;
    // Same schema the API validates with — this only surfaces the first problem early.
    const parsed = updateOrderDetailsSchema
      .pick({ customerName: true, customerPhone: true, altPhone: true, shippingDivision: true, shippingDistrict: true, shippingArea: true, shippingAddressLine: true })
      .safeParse({ ...draft, shippingDivision: BD_DIVISION_BY_DISTRICT[draft.shippingDistrict] });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Please check the fields");
      return;
    }
    setError(null);
    detail.details.mutate(parsed.data, { onSuccess: () => setDraft(null) });
  }

  return (
    <DetailSection
      title="Customer & delivery address"
      icon={User}
      testId="order-customer"
      actions={
        perms.manage && !draft && !blocker ? (
          <Button variant="ghost" size="sm" onClick={startEdit}>
            <Pencil size={13} /> Edit
          </Button>
        ) : undefined
      }
    >
      {draft ? (
        <div className="space-y-3">
          <div className={stacked ? "grid grid-cols-1 gap-3" : "grid grid-cols-1 gap-3 sm:grid-cols-2"}>
            <Field htmlFor="edit-customer-name" label="Name">
              <Input id="edit-customer-name" value={draft.customerName} onChange={(e) => setDraft({ ...draft, customerName: e.target.value })} />
            </Field>
            <Field htmlFor="edit-customer-phone" label="Phone">
              <Input id="edit-customer-phone" inputMode="tel" value={draft.customerPhone} onChange={(e) => setDraft({ ...draft, customerPhone: e.target.value })} onBlur={(e) => setDraft({ ...draft, customerPhone: tidyPhoneInput(e.target.value) })} />
            </Field>
            <Field htmlFor="edit-alt-phone" label="Another number (optional)" hint="The courier calls it if the first one doesn't answer.">
              <Input id="edit-alt-phone" inputMode="tel" value={draft.altPhone} onChange={(e) => setDraft({ ...draft, altPhone: e.target.value })} onBlur={(e) => setDraft({ ...draft, altPhone: tidyPhoneInput(e.target.value) })} />
            </Field>
            <DistrictAreaFields
              idPrefix="edit"
              value={{ district: draft.shippingDistrict, area: draft.shippingArea }}
              onChange={pickPlace}
            />
          </div>
          <Field htmlFor="edit-address" label="House / road / details" error={error ?? undefined}>
            <Textarea id="edit-address" rows={2} value={draft.shippingAddressLine} onChange={(e) => setDraft({ ...draft, shippingAddressLine: e.target.value })} />
          </Field>
          <PlaceReadout read={placeRead} onPick={pickPlace} />
          <p className="text-xs text-fg-subtle">
            {order.courierConsignmentId
              ? "The courier already has the old details — after you save, tell Steadfast (this order will remind you)."
              : "Changes are recorded on the order timeline."}
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => setDraft(null)}>
              Cancel
            </Button>
            <Button size="sm" loading={detail.details.isPending} onClick={save}>
              Save changes
            </Button>
          </div>
        </div>
      ) : (
        <div className={stacked ? "grid grid-cols-1 gap-4" : "grid grid-cols-1 gap-4 sm:grid-cols-2"}>
          {order.courierUpdateNeeded && !order.deletedAt && (
            // Steadfast has no API to edit a booked parcel: staff send this message (panel / support), then mark it done.
            <div className={cn("rounded-xl border border-danger-line bg-danger-soft p-3 text-sm text-danger-fg", !stacked && "sm:col-span-2")} data-testid="courier-update-needed">
              <p className="font-semibold">Tell the courier — details changed after booking</p>
              <p className="mt-1 break-words text-danger-fg">
                Consignment {order.courierConsignmentId}: {order.courierUpdateNote}
              </p>
              {courierWaitingFor(order) && (
                // Courier bridge: Steadfast's own edit push clears this once the panel shows every part.
                <p className="mt-1 text-xs text-danger-fg" data-testid="courier-update-auto">
                  Clears by itself when Steadfast shows the new {courierWaitingFor(order)}.
                </p>
              )}
              {perms.manage && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {order.courierConsignmentId && (
                    <a href={steadfastPanelUrl(order.courierConsignmentId)} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "outline", size: "sm" })}>
                      <ExternalLink size={13} aria-hidden="true" /> Open in Steadfast
                    </a>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      copyToClipboard(
                        `Consignment ${order.courierConsignmentId} (invoice ${order.orderNumber}): please update — ${order.courierUpdateNote}. Now: ${order.customerName}, ${order.customerPhone}, ${fullAddress}`,
                        "Message copied — send it to Steadfast",
                      )
                    }
                  >
                    <Copy size={13} /> Copy message for Steadfast
                  </Button>
                  <Button size="sm" loading={detail.courierTold.isPending} onClick={() => detail.courierTold.mutate()}>
                    Courier told
                  </Button>
                </div>
              )}
            </div>
          )}
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface-hover text-sm font-semibold text-fg" aria-hidden="true">
                {initials(order.customerName)}
              </span>
              <div className="min-w-0">
                <p className="truncate font-medium text-fg">
                  {order.customerId ? (
                    <Link href={`/admin/customers/${order.customerId}`} className="hover:text-info-fg hover:underline">
                      {order.customerName}
                    </Link>
                  ) : (
                    order.customerName
                  )}
                </p>
                <p className="flex flex-wrap items-center gap-1.5 text-sm text-fg-muted">
                  {order.customerPhone}
                  <CourierTrustBadge score={order.deliveryScore} />
                </p>
                {order.altPhone && (
                  <p className="text-sm text-fg-muted" data-testid="order-alt-phone">
                    Also{" "}
                    <CallLink phone={order.altPhone} name={order.customerName} orderId={order.id} className="tabular-nums text-fg underline-offset-2 hover:underline">
                      {order.altPhone}
                    </CallLink>
                  </p>
                )}
                {order.customerEmail && <p className="truncate text-sm text-fg-muted">{order.customerEmail}</p>}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <CallLink phone={order.customerPhone} name={order.customerName} orderId={order.id} className={buttonVariants({ variant: "outline", size: "sm" })}>
                <Phone size={13} /> Call
              </CallLink>
              <a href={waLink(order.customerPhone, `Hi ${order.customerName.split(" ")[0]}, `)} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "outline", size: "sm" })}>
                <MessageCircle size={13} /> WhatsApp
              </a>
              <IconButton variant="outline" aria-label="Copy phone number" onClick={() => copyToClipboard(order.customerPhone, "Phone number copied")}>
                <Copy size={14} />
              </IconButton>
              {/* They want something else too: New order opens with this number, which fills their name and last address. */}
              {perms.manage && (
                <Link href={`/admin/orders/new?phone=${encodeURIComponent(order.customerPhone)}`} className={buttonVariants({ variant: "outline", size: "sm" })} data-testid="new-order-for-customer">
                  <Plus size={13} aria-hidden="true" /> <UiText>New order</UiText>
                </Link>
              )}
            </div>
            {/* Where they came from, when it is known (admin reads carry `source`; null = not known, said nowhere — a box
                saying "not known" on every phone order was noise). */}
            {order.source && <OrderSourceLine source={order.source} />}
          </div>
          <div className="space-y-3">
            <address className="text-sm not-italic text-fg">
              {order.shippingAddressLine}
              <br />
              {[order.shippingArea, order.shippingDistrict].filter(Boolean).join(", ") || <span className="text-warning-fg">No district yet — confirm it on the call</span>}
              {order.shippingDivision && (
                <>
                  <br />
                  {order.shippingDivision}
                </>
              )}
            </address>
            {order.sizeAssist && <SizeAssistLine assist={order.sizeAssist} />}
            <div className="flex flex-wrap items-center gap-1.5">
              <Button variant="outline" size="sm" onClick={() => copyToClipboard(fullAddress, "Address copied")}>
                <Copy size={13} /> Copy address
              </Button>
              <a href={mapsUrl} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "outline", size: "sm" })}>
                <ExternalLink size={13} /> Maps
              </a>
            </div>
          </div>
          {perms.manage && blocker && !order.deletedAt && (
            // Span both tracks only in the two-column layout: in the stacked one a span conjures an implicit second column
            // and squeezes the customer and address blocks side by side.
            <div className={stacked ? undefined : "sm:col-span-2"}>
              <BlockedHint>Name and address are locked: {blocker.charAt(0).toLowerCase() + blocker.slice(1)}.</BlockedHint>
            </div>
          )}
        </div>
      )}
    </DetailSection>
  );
}

/** What the shopper told the size finder and what they ordered — the confirmation call can check the size against it. */
function SizeAssistLine({ assist }: { assist: NonNullable<Order["sizeAssist"]> }) {
  const height = `${Math.floor(assist.heightIn / 12)}'${assist.heightIn % 12}"`;
  const extra = [assist.chestIn ? `chest ${assist.chestIn}″` : null, assist.usualSize ? `wears ${assist.usualSize} elsewhere` : null, assist.overLayer ? "over a panjabi" : null, assist.fullerBelly ? "fuller stomach" : null].filter(Boolean).join(" · ");
  return (
    <p className="rounded-lg bg-accent/[0.04] px-3 py-2 text-xs text-fg" data-testid="order-size-assist">
      <span className="font-medium text-fg">{assist.by === "staff" ? "Size check (staff):" : "Size finder:"}</span> {height}, {assist.weightKg} kg{extra ? ` · ${extra}` : ""} → suggested {assist.recommended}
      {assist.accepted ? ", ordered it" : `, ordered ${assist.chosen} instead`}
    </p>
  );
}
