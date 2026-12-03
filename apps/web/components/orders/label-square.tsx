import type { CSSProperties, ReactNode } from "react";
import { formatPrice } from "@/lib/format";
import { LABEL_RENDER_SCALE, SQUARE_QR_MM, type DetailLevel } from "@/lib/label-fit";
import { StoreLogoImage } from "@/components/store-logo-image";
import { Barcode, Icon, LargeNote, ParcelCount, PhoneDigits, QtyBadge, thanaDistrict, variantOf, type LabelView, type PartProps } from "./label-parts";
import { QrCodeSvg } from "./qr-code-svg";

/* ───────────── 3×3" square sticker — the owner's own design (2026-12-03) ─────────────
 * A rounded frame round the whole sticker; logo | phone over order no.; a "Deliver to" panel with a black slanted tab
 * beside a fixed 22mm QR; COD with the amount white on a black slanted block; an "In this parcel" tab; one row per product
 * with a black qty badge and the size boxed; the barcode along the bottom. The drawing's light-grey fills are outlines
 * here — a thermal head prints grey as a dither.
 *
 * Alignment is two vertical lines, both from the tokens below: the frame's content edge (header, panels, badges, the COD
 * block) and an inner line `INSET` in from it, where every icon column and tab caption starts. Every size is in em of
 * the fit engine's base unit, except the QR, which is in mm so the fit never shrinks it. */

/** Hairline weight for every rule, panel and box on this label. */
const HAIR = "0.09em";
/** The inner alignment line: panel border + panel padding. Icons and tab captions start here. */
const INSET = "0.74em";
/** How far a slanted edge leans over its height. */
const SLANT = "1.2em";
/** Icon column width and its gap to the text — shared by the Deliver panel and the COD row so their text lines up. */
const ICON_COL = "grid-cols-[1.1em_minmax(0,1fr)] gap-x-[0.55em]";

const vars = (v: Record<string, string>) => v as CSSProperties;
/** A shape whose right edge leans by --slant (tabs), or whose left edge does (the COD block). */
const RIGHT_SLANT = "[clip-path:polygon(0_0,calc(100%-var(--slant))_0,100%_100%,0_100%)]";
const LEFT_SLANT = "[clip-path:polygon(var(--slant)_0,100%_0,100%_100%,0_100%)]";

const TAB_TEXT = "block whitespace-nowrap text-[0.78em] font-bold uppercase leading-none tracking-[0.14em]";

/** A tab with its right edge cut on the slant: solid (white on black) or outline (a black edge round white — the
 * drawing's grey tab, without the grey). The outline is the solid shape with a white copy inset by one hairline. */
function SlantTab({ children, tone }: { children: string; tone: "solid" | "outline" }) {
  if (tone === "solid") {
    return (
      <span className={`-mb-[var(--hair)] inline-block rounded-tl-[0.5em] bg-ink-900 py-[0.38em] pl-[calc(var(--inset)-var(--hair))] pr-[1.7em] text-white ${RIGHT_SLANT}`}>
        <span className={TAB_TEXT}>{children}</span>
      </span>
    );
  }
  return (
    <span className={`-mb-[var(--hair)] inline-block rounded-tl-[0.5em] bg-ink-900 pl-[var(--hair)] pt-[var(--hair)] ${RIGHT_SLANT}`}>
      <span
        // The white inset: the same lean, pulled in by ~1.5 hairlines so the slanted stroke reads as thick as the flat ones.
        className={`block rounded-tl-[0.42em] bg-white py-[0.3em] pl-[calc(var(--inset)-2*var(--hair))] pr-[1.75em] [clip-path:polygon(0_0,calc(100%-var(--slant)-0.14em)_0,calc(100%-0.13em)_100%,0_100%)]`}
      >
        <span className={TAB_TEXT}>{children}</span>
      </span>
    </span>
  );
}

/** Logo | phone over order number. */
function Header({ view, detail }: { view: LabelView; detail: DetailLevel }) {
  const { store, order } = view;
  const name = store?.storeName ?? "Store";
  const wordmark = <span className="text-[1.6em] font-extrabold uppercase leading-none tracking-[0.04em]">{name}</span>;
  return (
    <div className="flex items-center justify-between gap-[0.7em] border-b-[0.1em] border-ink-900 pb-[0.5em]">
      {store?.logoUrl && detail.logo ? (
        <StoreLogoImage src={store.logoUrl} alt={name} className="shrink-0 [&_img]:object-left" style={{ height: "2.5em", width: "9em" }} fallback={wordmark} />
      ) : (
        wordmark
      )}
      <div className="flex items-center gap-[0.75em]">
        <span aria-hidden className="h-[2.5em] w-[var(--hair)] shrink-0 bg-ink-900" />
        <div className="flex flex-col items-end leading-none tabular-nums">
          {store?.contactPhone && (
            <p className="flex items-center gap-[0.4em] whitespace-nowrap text-[1.2em] font-bold">
              <Icon name="phone" className="text-[0.95em]" />
              {store.contactPhone}
            </p>
          )}
          <p className={`${store?.contactPhone ? "mt-[0.35em]" : ""} whitespace-nowrap text-[0.78em] font-medium tracking-[0.08em]`}>{order.orderNumber}</p>
        </div>
      </div>
    </div>
  );
}

/** One icon-column row: the icon centred on the first line of its text (`lineEm` = that line's height in base em). */
function Row({ icon, lineEm, gapEm, children }: { icon: "user" | "phone" | "pin"; lineEm: number; gapEm: number; children: ReactNode }) {
  return (
    <>
      <span className="flex items-center" style={{ height: `${lineEm}em`, marginTop: `${gapEm}em` }}>
        <Icon name={icon} className="text-[1.1em]" />
      </span>
      <div style={{ marginTop: `${gapEm}em` }}>{children}</div>
    </>
  );
}

/** Rider's panel: black "Deliver to" tab, name, phone, address, then thana | district in an outlined pill. Its body is
 * centred in whatever height the QR column gives the row, so a short address doesn't leave a gap at the bottom. */
function Deliver({ view, className = "" }: { view: LabelView; className?: string }) {
  const { order } = view;
  const { thana, district } = thanaDistrict(order);
  return (
    <div className={`flex flex-col overflow-hidden rounded-[0.6em] border-[length:var(--hair)] border-ink-900 ${className}`}>
      <div className="border-b-[length:var(--hair)] border-ink-900 leading-none">
        <SlantTab tone="solid">Deliver to</SlantTab>
      </div>
      <div className={`grid flex-1 content-center ${ICON_COL} px-[calc(var(--inset)-var(--hair))] py-[0.55em]`}>
        <Row icon="user" lineEm={1.6} gapEm={0}>
          <p lang="bn" className="text-[1.45em] font-bold leading-[1.1]">{order.customerName}</p>
        </Row>
        <Row icon="phone" lineEm={1.5} gapEm={0.25}>
          <p className="whitespace-nowrap text-[1.4em] font-bold leading-[1.07] tabular-nums">
            <PhoneDigits phone={order.customerPhone} />
          </p>
        </Row>
        <Row icon="pin" lineEm={1.3} gapEm={0.3}>
          <p lang="bn" className="text-[0.98em] font-medium leading-[1.33]">{order.shippingAddressLine}</p>
        </Row>
        {(thana || district) && (
          <p className="col-span-2 mt-[0.5em] flex w-fit max-w-full items-center gap-[0.35em] rounded-[0.5em] border-[length:var(--hair)] border-ink-900 px-[0.6em] py-[0.2em] text-[0.82em] uppercase leading-[1.25] tracking-[0.05em]">
            {thana && (
              <>
                <Icon name="pinSolid" />
                <span className="font-bold">{thana}</span>
              </>
            )}
            {thana && district && <span aria-hidden className="mx-[0.25em] h-[1em] w-[var(--hair)] shrink-0 bg-ink-900" />}
            {district && (
              <>
                <Icon name="bank" />
                <span className="font-medium">{district}</span>
              </>
            )}
          </p>
        )}
      </div>
    </div>
  );
}

/** The courier's QR (fixed mm), the courier's name and the parcel id in a pill. */
function ParcelQr({ view, link }: { view: LabelView; link: string }) {
  const side = `${SQUARE_QR_MM * LABEL_RENDER_SCALE}mm`;
  return (
    <div className="flex shrink-0 flex-col items-center justify-center tabular-nums">
      {/* The QR's own 4-module quiet zone is the white margin round it. */}
      <div style={{ width: side, height: side }}>
        <QrCodeSvg value={link} size={164} fill />
      </div>
      <p className="-mt-[0.1em] whitespace-nowrap text-[0.72em] font-semibold uppercase leading-none tracking-[0.22em]">{view.order.carrier ?? "Parcel"}</p>
      <p className="mt-[0.35em] whitespace-nowrap rounded-full border-[length:var(--hair)] border-ink-900 px-[0.6em] py-[0.18em] text-[1.05em] font-bold leading-none">{view.order.courierConsignmentId}</p>
    </div>
  );
}

/** COD: wallet + caption on the Deliver panel's icon/text columns, the amount white on a black block slanted on the left.
 * Paid orders read PAID / Collect nothing; a pending online payment never reads PAID. */
function Cod({ view }: { view: LabelView }) {
  const due = view.cod > 0;
  const settled = view.order.paymentMethod === "COD" || view.order.paymentStatus === "PAID";
  return (
    <div className="flex items-stretch border-y-[length:var(--hair)] border-ink-900">
      <div className={`grid min-w-0 flex-1 items-center ${ICON_COL} py-[0.45em] pl-[var(--inset)]`}>
        <Icon name="wallet" className="justify-self-center text-[1.45em]" />
        <div className="min-w-0 leading-none">
          <p className="whitespace-nowrap text-[0.95em] font-bold uppercase tracking-[0.1em]">{due ? "Collect · COD" : "Payment"}</p>
          {!due && <p className="mt-[0.3em] text-[0.78em] font-medium leading-tight">{settled ? "Collect nothing" : view.paidCaption}</p>}
        </div>
      </div>
      {/* -my: the block covers the row's top and bottom rules, so it reads as one solid shape sitting on them. */}
      <div className={`-my-[var(--hair)] flex items-center rounded-r-[0.55em] bg-ink-900 pl-[calc(var(--slant)+0.6em)] pr-[0.75em] text-white ${LEFT_SLANT}`}>
        <span className="whitespace-nowrap text-[2.3em] font-extrabold leading-none tracking-[-0.01em] tabular-nums">{due ? formatPrice(view.cod) : settled ? "PAID" : "ONLINE"}</span>
      </div>
    </div>
  );
}

/** Name, then size (boxed) and colour kept together, so a wrap moves them as one and the next line starts flush. */
function ItemLine({ item }: { item: LabelView["order"]["items"][number] }) {
  const hasVariant = item.sizeSnapshot || item.colorSnapshot;
  return (
    <p lang="bn" className="pt-[0.14em]">
      <span className="font-semibold">{item.productNameSnapshot}</span>
      {hasVariant && (
        <>
          {" "}
          <span className="inline-flex items-baseline gap-x-[0.4em] whitespace-nowrap">
            {item.sizeSnapshot && <span className="rounded-[0.3em] border-[0.1em] border-ink-900 px-[0.35em] font-bold leading-[1.25]">{item.sizeSnapshot}</span>}
            {item.colorSnapshot && <span className="font-medium">{item.colorSnapshot}</span>}
          </span>
        </>
      )}
    </p>
  );
}

/** "In this parcel" tab + count; then one row per product (1-3), two columns (4+), or — when the fit engine needs the
 * room — every product in one run, or the bare count. */
function Items({ view, detail }: { view: LabelView; detail: DetailLevel }) {
  const { items } = view.order;
  if (items.length === 0) return null;
  const head = (
    <div className="flex items-end justify-between border-b-[length:var(--hair)] border-ink-900">
      <SlantTab tone="outline">In this parcel</SlantTab>
      <ParcelCount view={view} className="pb-[0.25em]" />
    </div>
  );
  if (detail.items === "summary") return head;
  if (detail.items === "inline") {
    return (
      <div>
        {head}
        <p lang="bn" className="mt-[0.35em] text-[0.88em] leading-[1.3]">
          {items.map((item, i) => (
            <span key={item.id}>
              {i > 0 && <span className="font-bold"> / </span>}
              <span className="font-bold tabular-nums">{item.quantity} pc</span> {item.productNameSnapshot}
              {variantOf(item) && <span className="font-bold"> · {variantOf(item)}</span>}
            </span>
          ))}
        </p>
      </div>
    );
  }
  const shown = items.slice(0, detail.items);
  const more = items.length - shown.length;
  return (
    <div>
      {head}
      <div className={`mt-[0.4em] grid gap-y-[0.32em] leading-[1.22] ${shown.length >= 4 ? "grid-cols-2 gap-x-[0.7em] text-[0.88em]" : "grid-cols-1 text-[1.05em]"}`}>
        {shown.map((item) => (
          <div key={item.id} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-[0.5em]">
            <QtyBadge qty={item.quantity} tone="solid" />
            <ItemLine item={item} />
          </div>
        ))}
        {more > 0 && <span className="col-span-full font-semibold">+{more} more item{more === 1 ? "" : "s"}</span>}
      </div>
    </div>
  );
}

/** 3×3": everything inside one rounded frame. */
export function SquareLabel({ view, detail, onBarcodeReady }: PartProps) {
  const link = detail.qr !== "none" ? view.order.courierTrackingLink : null;
  return (
    <div
      className="flex flex-1 flex-col gap-y-[0.5em] rounded-[0.9em] border-[0.15em] border-ink-900 px-[0.75em] py-[0.55em] [&>*]:shrink-0"
      style={vars({ "--hair": HAIR, "--inset": INSET, "--slant": SLANT })}
    >
      <Header view={view} detail={detail} />
      <div className="flex items-stretch gap-[0.55em]">
        <Deliver view={view} className="min-w-0 flex-1" />
        {link && (
          <>
            <span aria-hidden className="w-[var(--hair)] shrink-0 bg-ink-900" />
            <ParcelQr view={view} link={link} />
          </>
        )}
      </div>
      <Cod view={view} />
      <LargeNote order={view.order} className="-my-[0.05em]" />
      <Items view={view} detail={detail} />
      <div className="-mt-[0.5em] min-h-0 flex-1" aria-hidden />
      <Barcode view={view} heightEm={detail.slimBarcode ? 2.3 : 2.9} digitsEm={1.05} onReady={onBarcodeReady} className="-mt-[0.1em] px-[3%]" />
    </div>
  );
}
