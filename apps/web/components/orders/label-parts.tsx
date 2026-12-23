import type { ReactNode } from "react";
import { labelColour, labelName, labelText, readLabelWording, type Order, type OrderPaymentSummary, type StoreSettings } from "@clothing-brand/shared";
import { paymentStatusLabel } from "@/lib/format";
import type { DetailLevel } from "@/lib/label-fit";
import { BarcodeSvg } from "./barcode-svg";

/* Pieces more than one shipping-label layout uses (label-card.tsx, label-square.tsx). Every size is in em of the base
 * unit the fit engine sets on the label's root, so each piece scales with the label it sits in. */

export type LabelOrder = Order & { payment: OrderPaymentSummary };

export interface LabelView {
  order: LabelOrder;
  store: StoreSettings | undefined;
  booked: boolean;
  barcodeValue: string;
  cod: number;
  paidCaption: string;
  areaLine: string;
  pieces: number;
  printed: string;
  date: string;
}

export function buildView(order: LabelOrder, store: StoreSettings | undefined, printedAt: Date): LabelView {
  const booked = Boolean(order.courierConsignmentId);
  const timeZone = store?.timezone || undefined;
  const stamp = (d: Date, withTime: boolean) =>
    new Intl.DateTimeFormat("en-GB", {
      day: "2-digit",
      month: "short",
      year: "2-digit",
      ...(withTime ? { hour: "numeric", minute: "2-digit", hour12: true } : {}),
      timeZone,
    }).format(d);
  // The shop's own words for product names and colours (Settings › Label names), when the person printing picked them
  // (the print page passes the wording switched on or off). Only the label changes: the order keeps its names.
  const wording = readLabelWording(store?.labelWording);
  const worded: LabelOrder = wording.on
    ? {
        ...order,
        items: order.items.map((item) => ({
          ...item,
          productNameSnapshot: labelName(item.productNameSnapshot, wording),
          colorSnapshot: item.colorSnapshot ? labelColour(item.colorSnapshot, wording) : item.colorSnapshot,
        })),
        courierNoteForLabel: order.courierNoteForLabel ? labelText(order.courierNoteForLabel, wording) : order.courierNoteForLabel,
      }
    : order;
  return {
    order: worded,
    store,
    booked,
    barcodeValue: booked && order.trackingNumber ? order.trackingNumber : order.orderNumber,
    cod: order.payment.codToCollect,
    paidCaption:
      order.paymentMethod === "COD" ? "Paid — collect nothing" : order.paymentStatus === "PAID" ? "Paid online — collect nothing" : `Online — ${paymentStatusLabel(order.paymentStatus)}`,
    areaLine: [order.shippingArea, order.shippingDistrict, order.shippingDivision].filter(Boolean).join(", "),
    pieces: order.items.reduce((sum, item) => sum + item.quantity, 0),
    printed: stamp(printedAt, true),
    date: stamp(new Date(order.courierBookedAt ?? order.createdAt), false),
  };
}

export interface PartProps {
  view: LabelView;
  detail: DetailLevel;
  onBarcodeReady: () => void;
}

/** Thana first, then district — the owner's order; the division isn't needed on a parcel. */
export function thanaDistrict(order: LabelOrder): { thana: string | null; district: string | null } {
  const thana = order.shippingArea?.trim() || null;
  const district = order.shippingDistrict?.trim() || null;
  return { thana, district: district && district !== thana ? district : null };
}

export const PANEL = "rounded-[0.6em] border-[0.12em] border-ink-900";

export type IconName = "user" | "phone" | "pin" | "alert" | "wallet" | "bank" | "pinSolid";

/** Label icons: line icons (stroke only, so a thermal head prints a clean outline), and `pinSolid`, the one filled mark. */
export function Icon({ name, className = "" }: { name: IconName; className?: string }) {
  const box = `h-[1em] w-[1em] shrink-0 ${className}`;
  if (name === "pinSolid") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden className={box}>
        <path fill="currentColor" fillRule="evenodd" d="M12 2a7.5 7.5 0 0 0-7.5 7.5C4.5 15.2 12 22 12 22s7.5-6.8 7.5-12.5A7.5 7.5 0 0 0 12 2zm0 10.2a2.7 2.7 0 1 1 0-5.4 2.7 2.7 0 0 1 0 5.4z" />
      </svg>
    );
  }
  const paths: Record<Exclude<IconName, "pinSolid">, ReactNode> = {
    wallet: (
      <>
        <path d="M4 7.5V18a2 2 0 0 0 2 2h14V9.5H6a2 2 0 0 1-2-2zm0 0a2 2 0 0 1 2-2h11V3.5" />
        <path d="M16.5 14.7h.01" strokeWidth={3.2} />
      </>
    ),
    bank: <path d="M3 9.5 12 4l9 5.5M4.5 20h15M6.5 11v6.5M10 11v6.5M14 11v6.5M17.5 11v6.5" />,
    user: (
      <>
        <circle cx="12" cy="8" r="4" />
        <path d="M4 21a8 8 0 0 1 16 0" />
      </>
    ),
    phone: <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" />,
    pin: (
      <>
        <path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z" />
        <circle cx="12" cy="9.5" r="2.5" />
      </>
    ),
    alert: (
      <>
        <path d="M12 3l9.5 17h-19z" />
        <path d="M12 10v4M12 17.5v.01" />
      </>
    ),
  };
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden className={box}>
      {paths[name]}
    </svg>
  );
}

/** A Bangladeshi mobile number as 01XXX XXXXXX — the way people read it out — with a gap, not a character, between the
 * groups, so the digits stay exactly as typed. Anything else prints as is. */
export function PhoneDigits({ phone }: { phone: string }) {
  const m = /^(\+?88)?(01\d{3})(\d{6})$/.exec(phone.replace(/[\s-]/g, ""));
  if (!m) return <>{phone}</>;
  return (
    <>
      {m[1] && <span className="mr-[0.3em]">{m[1]}</span>}
      <span className="mr-[0.32em]">{m[2]}</span>
      {m[3]}
    </>
  );
}

/** Small uppercase caption. */
export function Caption({ children, className = "" }: { children: string; className?: string }) {
  return <p className={`text-[0.6em] font-semibold uppercase leading-none tracking-[0.12em] ${className}`}>{children}</p>;
}

export function LargeNote({ order, className = "" }: { order: LabelOrder; className?: string }) {
  if (!order.courierNoteForLabel) return null;
  return (
    <p lang="bn" className={`grid grid-cols-[1.09em_minmax(0,1fr)] gap-x-[0.54em] px-[0.87em] text-[0.92em] font-semibold leading-[1.3] ${className}`}>
      <span className="flex h-[1.28em] items-center">
        <Icon name="alert" />
      </span>
      <span className="min-w-0">{order.courierNoteForLabel}</span>
    </p>
  );
}

/** How many pieces of this product, big and boxed so the packer reads it at a glance (owner: "koy pc" bigger). */
export function QtyBadge({ qty, tone = "outline" }: { qty: number; /** solid = white on black (the 3×3 design). */ tone?: "outline" | "solid" }) {
  const look = tone === "solid" ? "h-[1.55em] min-w-[2.7em] rounded-[0.35em] bg-ink-900 px-[0.35em] text-white" : "h-[1.5em] min-w-[2.6em] rounded-[0.4em] border-[0.12em] border-ink-900 px-[0.3em]";
  return (
    // One inline run inside a centred box: the number and "pc" share a text baseline, the box centres the run.
    <span className={`inline-flex items-center justify-center leading-none tabular-nums ${look}`}>
      <span className="whitespace-nowrap">
        <span className="text-[1.1em] font-bold">{qty}</span>
        <span className="ml-[0.12em] text-[0.72em] font-medium">pc</span>
      </span>
    </span>
  );
}

/** "M, Black" — the item's size and colour, whichever it has. */
export function variantOf(item: LabelOrder["items"][number]): string {
  return [item.sizeSnapshot, item.colorSnapshot].filter(Boolean).join(", ");
}

/** "2 items · 3 pcs" — the product count small, the piece count (what the packer counts) big. */
export function ParcelCount({ view, className = "" }: { view: LabelView; className?: string }) {
  const n = view.order.items.length;
  return (
    <p className={`whitespace-nowrap leading-none ${className}`}>
      <span className="text-[0.75em] font-bold uppercase tracking-[0.08em]">
        {n} item{n === 1 ? "" : "s"} ·{" "}
      </span>
      <span className="text-[1.2em] font-bold tabular-nums">{view.pieces}</span>
      <span className="text-[0.8em] font-medium"> pc{view.pieces === 1 ? "" : "s"}</span>
    </p>
  );
}

export function Barcode({ view, heightEm, digitsEm, onReady, className }: { view: LabelView; heightEm: number; digitsEm: number; onReady: () => void; className: string }) {
  return (
    <div className={className}>
      <div style={{ height: `${heightEm}em` }}>
        <BarcodeSvg value={view.barcodeValue} height={60} width={2} onReady={onReady} fill />
      </div>
      <p className="mt-[0.15em] text-center font-bold leading-none tracking-[0.16em] tabular-nums" style={{ fontSize: `${digitsEm}em` }}>
        {view.barcodeValue}
      </p>
    </div>
  );
}
