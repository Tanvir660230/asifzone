import { Prisma } from "@prisma/client";
import {
  CHECKOUT_LEAD_KEEP_DAYS,
  CHECKOUT_LEAD_MAX_TRIES,
  CHECKOUT_LEAD_OPEN_DAYS,
  CHECKOUT_LEAD_QUIET_MINUTES,
  leadCallPriority,
  nextCallingMoment,
  normalizeBdPhone,
  sellsPastShelf,
  type CaptureCheckoutLeadInput,
  type CheckoutLeadDto,
  type CheckoutLeadItem,
  type CheckoutLeadOutcome,
  type CheckoutLeadReason,
  type CheckoutLeadSource,
  type CheckoutLeadStatus,
  type CheckoutLeadSummary,
  type LeadDeliveryScore,
  type RecordCheckoutLeadActionInput,
} from "@clothing-brand/shared";
import { getProviders } from "../../providers/registry";
import { logger } from "../../lib/observability/logger";
import { prisma, type Db } from "../../config/prisma";
import { countWords, pickReason } from "../reason-lists/reason-lists.service";
import { scorePhone } from "../courier/courier-score.service";
import { env } from "../../config/env";
import { AppError } from "../../lib/app-error";
import { getTimezone } from "../../domain/config/commerce-settings";
import { applyCapacity, fillCapacity } from "../../domain/stock/fill-capacity.service";
import { checkoutLeadCode, parseCheckoutLeadCode } from "./checkout-lead-code";
import { orderSourcesOrNothing } from "../orders/order-source";

/**
 * Incomplete orders (docs/INCOMPLETE_ORDERS.md). The storefront sends what the shopper has typed once the phone number is
 * valid; one OPEN lead per phone is kept up to date. Staff see it after 15 quiet minutes, inside calling hours, and call
 * at most twice. An order from that phone (online or entered by staff) converts it in the order's own transaction.
 * Nothing here holds stock, sends a message or changes a price.
 */

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
type LeadRow = Prisma.CheckoutLeadGetPayload<object>;
type StoredItem = { variantId: string; quantity: number };

const storeUrl = () => env.webOrigin.replace(/\/$/, "");

async function cartValue(items: StoredItem[]): Promise<number> {
  const variants = await prisma.productVariant.findMany({
    where: { id: { in: items.map((i) => i.variantId) } },
    select: { id: true, price: true, product: { select: { basePrice: true } } },
  });
  const price = new Map(variants.map((v) => [v.id, Number(v.price ?? v.product.basePrice)]));
  return items.reduce((sum, i) => sum + (price.get(i.variantId) ?? 0) * i.quantity, 0);
}

/** Saves what the shopper has typed. Silent by design: the storefront never shows an error for it, and a phone that
 * asked not to be contacted, or one that just ordered, is simply not recorded. */
export async function captureCheckoutLead(input: CaptureCheckoutLeadInput, ctx: { customerId?: string | null } = {}): Promise<{ ok: true }> {
  const phone = normalizeBdPhone(input.phone);
  const now = new Date();
  const [optedOut, justOrdered, blocked] = await Promise.all([
    prisma.checkoutLead.count({ where: { phone, outcome: "DO_NOT_CONTACT" } }),
    prisma.order.count({ where: { customerPhone: phone, createdAt: { gte: new Date(now.getTime() - 10 * MINUTE) } } }),
    prisma.customer.count({ where: { phone, isBlocked: true } }),
  ]);
  if (optedOut || justOrdered || blocked) return { ok: true };

  const items: StoredItem[] = input.items.map((i) => ({ variantId: i.variantId, quantity: i.quantity }));
  const value = await cartValue(items);
  if (value <= 0) return { ok: true }; // nothing real in the cart (unknown variants)
  const timeZone = await getTimezone();
  const nextCallAt = nextCallingMoment(new Date(now.getTime() + CHECKOUT_LEAD_QUIET_MINUTES * MINUTE), timeZone);
  const data = {
    name: input.name ?? null,
    email: input.email ?? null,
    shippingDistrict: input.shippingDistrict ?? null,
    shippingArea: input.shippingArea ?? null,
    shippingAddressLine: input.shippingAddressLine ?? null,
    items: items as unknown as Prisma.InputJsonValue,
    value,
    source: input.source,
    landingSlug: input.landingSlug ?? null,
    sessionId: input.sessionId ?? null,
    lastActivityAt: now,
    nextCallAt,
  };
  // Fields the shopper cleared keep what they typed before (a half-filled form is still worth the call).
  const keep = <T,>(v: T | null) => (v === null ? undefined : v);
  const update = {
    name: keep(data.name),
    email: keep(data.email),
    shippingDistrict: keep(data.shippingDistrict),
    shippingArea: keep(data.shippingArea),
    shippingAddressLine: keep(data.shippingAddressLine),
    items: data.items,
    value,
    source: data.source,
    landingSlug: keep(data.landingSlug),
    sessionId: keep(data.sessionId),
    lastActivityAt: now,
    // Activity pushes the first call back; once someone has called, their own schedule stands.
    ...(ctx.customerId ? { customerId: ctx.customerId } : {}),
  };
  const open = await prisma.checkoutLead.findFirst({ where: { phone, status: "OPEN" }, select: { id: true, attempts: true } });
  if (open) {
    await prisma.checkoutLead.update({ where: { id: open.id }, data: { ...update, ...(open.attempts === 0 ? { nextCallAt } : {}) } });
    return { ok: true };
  }
  try {
    await prisma.checkoutLead.create({ data: { ...data, phone, customerId: ctx.customerId ?? null } });
  } catch (err) {
    // Two captures racing for the same phone: the partial unique index lets one create; the other updates it.
    if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")) throw err;
    await prisma.checkoutLead.updateMany({ where: { phone, status: "OPEN" }, data: update });
  }
  return { ok: true };
}

/** In the order's own transaction (insertOrderRecord): the phone's open lead became this order. */
export async function convertLeadsForOrder(tx: Db, order: { id: string; customerPhone: string; sessionId?: string | null }, byStaff: boolean) {
  // A staff-entered order (incomplete order called back, or the same shopper phoning in) has no website visit of its own;
  // the lead's browsing session is where the customer actually came from (TikTok ad, Facebook ad…). Credit the order to it
  // so channel / campaign reports count the sale where the shopper was found.
  if (byStaff && !order.sessionId) {
    const lead = await tx.checkoutLead.findFirst({ where: { phone: normalizeBdPhone(order.customerPhone), status: "OPEN", sessionId: { not: null } }, orderBy: { lastActivityAt: "desc" }, select: { sessionId: true } });
    if (lead?.sessionId) await tx.order.update({ where: { id: order.id }, data: { sessionId: lead.sessionId } });
  }
  await tx.checkoutLead.updateMany({
    where: { phone: normalizeBdPhone(order.customerPhone), status: "OPEN" },
    data: { status: "CONVERTED", outcome: byStaff ? "ORDERED_BY_STAFF" : "ORDERED_ONLINE", orderId: order.id, closedAt: new Date() },
  });
}

async function enrichItems(stored: StoredItem[]): Promise<CheckoutLeadItem[]> {
  const variants = await prisma.productVariant.findMany({
    where: { id: { in: stored.map((i) => i.variantId) } },
    select: {
      id: true,
      size: true,
      color: true,
      price: true,
      stock: true,
      isActive: true,
      markedSoldOut: true,
      image: { select: { url: true } },
      product: {
        select: { id: true, name: true, basePrice: true, trackInventory: true, fillToOrder: true, stockPolicy: true, isActive: true, deletedAt: true, markedSoldOut: true, images: { select: { url: true }, take: 1, orderBy: { sortOrder: "asc" } } },
      },
    },
  });
  // Stock as the shop sells it: a fill-to-order or bought-to-order product (UNLIMITED / BACKORDER) sells past its shelf,
  // so its raw shelf count of 0 is not "sold out" (withFillToOrder's rule, batched in one capacity read).
  const pastShelf = variants.filter((v) => sellsPastShelf(v.product));
  const made = pastShelf.length ? await fillCapacity(prisma, { variantIds: pastShelf.map((v) => v.id), cached: true }) : new Map<string, number>();
  const shopStock = new Map(applyCapacity(made, pastShelf).map((v) => [v.id, v.stock]));
  const byId = new Map(variants.map((v) => [v.id, { ...v, stock: shopStock.get(v.id) ?? v.stock }]));
  return stored.map((i) => {
    const v = byId.get(i.variantId);
    if (!v) return { variantId: i.variantId, quantity: i.quantity, productId: null, productName: "Removed product", size: "", color: "", price: 0, imageUrl: null, available: false, maxQuantity: 0 };
    const live = v.isActive && !v.markedSoldOut && v.product.isActive && !v.product.deletedAt && !v.product.markedSoldOut;
    return {
      variantId: v.id,
      quantity: i.quantity,
      productId: v.product.id,
      productName: v.product.name,
      size: v.size,
      color: v.color,
      price: Number(v.price ?? v.product.basePrice),
      imageUrl: v.image?.url ?? v.product.images[0]?.url ?? null,
      available: live && (!v.product.trackInventory || v.stock >= i.quantity),
      maxQuantity: !live ? 0 : v.product.trackInventory ? Math.max(0, v.stock) : 99,
    };
  });
}

async function toDtos(rows: LeadRow[]): Promise<CheckoutLeadDto[]> {
  const phones = [...new Set(rows.map((r) => r.phone))];
  const [customers, orderCounts, sources] = await Promise.all([
    // The courier score of the customer behind this phone's earlier orders (read-only context for the call — never identity).
    prisma.order.findMany({
      where: { customerPhone: { in: phones }, customerId: { not: null }, customer: { deliveryScoreCheckedAt: { not: null } } },
      distinct: ["customerPhone"],
      orderBy: { createdAt: "desc" },
      select: {
        customerPhone: true,
        customer: {
          select: { deliverySuccessRate: true, deliveryCancellationRate: true, deliveryTotalParcels: true, deliveryVolumeRange: true, deliveryFraudReports: true, deliveryScoreCheckedAt: true },
        },
      },
    }),
    prisma.order.groupBy({ by: ["customerPhone", "status"], where: { customerPhone: { in: phones }, deletedAt: null }, _count: { _all: true } }),
    // The shopper's website visit, credited the way an order's source is (Facebook ad, TikTok, Google…).
    orderSourcesOrNothing(rows.map((r) => ({ id: r.id, sessionId: r.sessionId, heardFrom: null, conversationId: null }))),
  ]);
  const score = new Map(
    customers.map((o) => {
      const c = o.customer!;
      return [
        o.customerPhone,
        {
          successRate: c.deliverySuccessRate,
          cancellationRate: c.deliveryCancellationRate,
          total: c.deliveryTotalParcels ?? 0,
          volumeRange: c.deliveryVolumeRange,
          fraudReports: c.deliveryFraudReports ?? 0,
          checkedAt: c.deliveryScoreCheckedAt?.toISOString() ?? null,
        } satisfies LeadDeliveryScore,
      ];
    }),
  );
  const history = new Map<string, CheckoutLeadDto["history"]>();
  for (const g of orderCounts) {
    const h = history.get(g.customerPhone) ?? { delivered: 0, returned: 0, cancelled: 0, open: 0 };
    const n = g._count._all;
    if (g.status === "DELIVERED" || g.status === "PARTIALLY_DELIVERED") h.delivered += n;
    else if (g.status === "RETURNED" || g.status === "REFUNDED") h.returned += n;
    else if (g.status === "CANCELLED") h.cancelled += n;
    else h.open += n;
    history.set(g.customerPhone, h);
  }
  const own = (r: LeadRow): LeadDeliveryScore | null =>
    r.deliveryScoreCheckedAt
      ? {
          successRate: r.deliverySuccessRate,
          cancellationRate: r.deliveryCancellationRate,
          total: parseInt(r.deliveryVolumeRange ?? "", 10) || 0,
          volumeRange: r.deliveryVolumeRange,
          fraudReports: r.deliveryFraudReports ?? 0,
          checkedAt: r.deliveryScoreCheckedAt.toISOString(),
        }
      : null;
  // The newer of the lead's own check and the one an earlier order got.
  const scoreOf = (r: LeadRow): LeadDeliveryScore | null => {
    const a = own(r);
    const b = score.get(r.phone) ?? null;
    if (!a || !b) return a ?? b;
    return (a.checkedAt ?? "") >= (b.checkedAt ?? "") ? a : b;
  };
  return Promise.all(
    rows.map(async (r) => {
      const items = await enrichItems(r.items as unknown as StoredItem[]);
      return {
        id: r.id,
        phone: r.phone,
        name: r.name,
        email: r.email,
        shippingDistrict: r.shippingDistrict,
        shippingArea: r.shippingArea,
        shippingAddressLine: r.shippingAddressLine,
        complete: Boolean(r.name && r.shippingDistrict && r.shippingArea && r.shippingAddressLine),
        items,
        value: Number(r.value),
        source: r.source as CheckoutLeadSource,
        landingSlug: r.landingSlug,
        status: r.status as CheckoutLeadStatus,
        outcome: (r.outcome as CheckoutLeadOutcome | null) ?? null,
        reason: (r.reason as CheckoutLeadReason | null) ?? null,
        reasonLabel: r.reasonLabel,
        attempts: r.attempts,
        note: r.note,
        nextCallAt: r.nextCallAt.toISOString(),
        lastActivityAt: r.lastActivityAt.toISOString(),
        createdAt: r.createdAt.toISOString(),
        closedAt: r.closedAt?.toISOString() ?? null,
        orderId: r.orderId,
        deliveryScore: scoreOf(r),
        earlierOrders: (() => {
          const h = history.get(r.phone);
          return h ? h.delivered + h.returned + h.cancelled + h.open : 0;
        })(),
        history: history.get(r.phone) ?? { delivered: 0, returned: 0, cancelled: 0, open: 0 },
        resumeUrl: `${storeUrl()}/checkout/resume/${checkoutLeadCode(r.id)}`,
        ...(sources ? { trafficSource: sources.get(r.id) ?? null } : {}),
      };
    }),
  );
}

/** The open leads staff can work: quiet for 15 minutes, not older than 3 days, and no order from that phone since.
 * Due to call first (a lead captured at night waits for 10:00), then the ones that reached the address step, then value. */
export async function listCheckoutLeads(view: "open" | "closed", now: Date = new Date()): Promise<CheckoutLeadDto[]> {
  if (view === "closed") {
    const rows = await prisma.checkoutLead.findMany({ where: { status: { not: "OPEN" }, outcome: { not: null } }, orderBy: { closedAt: "desc" }, take: 100 });
    return toDtos(rows);
  }
  const rows = await prisma.checkoutLead.findMany({
    where: {
      status: "OPEN",
      lastActivityAt: { lte: new Date(now.getTime() - CHECKOUT_LEAD_QUIET_MINUTES * MINUTE) },
      createdAt: { gte: new Date(now.getTime() - CHECKOUT_LEAD_OPEN_DAYS * DAY) },
    },
    orderBy: [{ nextCallAt: "asc" }],
    take: 300,
  });
  // A phone that ordered since (another device, the phone line, the inbox) needs no call.
  const ordered = rows.length
    ? await prisma.order.findMany({
        where: { customerPhone: { in: rows.map((r) => r.phone) }, createdAt: { gte: new Date(Math.min(...rows.map((r) => r.createdAt.getTime())) - DAY) } },
        select: { customerPhone: true, createdAt: true },
      })
    : [];
  const live = rows.filter((r) => !ordered.some((o) => o.customerPhone === r.phone && o.createdAt.getTime() >= r.createdAt.getTime() - DAY));
  const dtos = await toDtos(live);
  const due = (d: CheckoutLeadDto) => (new Date(d.nextCallAt).getTime() <= now.getTime() ? 0 : 1);
  // Due first, best first (leadCallPriority: address step, freshness, worth, courier record); the rest by when they're due.
  return dtos.sort((a, b) => due(a) - due(b) || (due(a) === 0 ? leadCallPriority(b, now) - leadCallPriority(a, now) : 0) || a.nextCallAt.localeCompare(b.nextCallAt));
}

export async function getCheckoutLead(id: string): Promise<CheckoutLeadDto> {
  const row = await prisma.checkoutLead.findUnique({ where: { id } });
  if (!row) throw AppError.notFound("This incomplete order no longer exists");
  return (await toDtos([row]))[0]!;
}

/** Asks the courier (Steadfast fraud check) about this lead's phone and keeps the answer on every open lead of that phone.
 * The same check an order gets right after checkout; nothing about the shopper changes. Throws when the courier is not set
 * up or refuses (rate limit) — the button shows that message. */
export async function checkLeadDeliveryScore(id: string): Promise<CheckoutLeadDto> {
  const row = await prisma.checkoutLead.findUnique({ where: { id }, select: { phone: true } });
  if (!row) throw AppError.notFound("This incomplete order no longer exists");
  await scoreLeadPhone(row.phone);
  return getCheckoutLead(id);
}

async function scoreLeadPhone(phone: string) {
  const result = await scorePhone(phone, { source: "lead" });
  await prisma.checkoutLead.updateMany({
    where: { phone, status: "OPEN" },
    data: {
      deliverySuccessRate: result.successRate,
      deliveryCancellationRate: result.cancellationRate,
      deliveryVolumeRange: result.volumeRange ?? (result.totalParcels > 0 ? String(result.totalParcels) : null),
      deliveryFraudReports: result.fraudReports,
      deliveryScoreCheckedAt: new Date(),
    },
  });
}

/** Background: every open lead gets its courier score before anyone calls, a few at a time (Steadfast answers a burst with
 * HTTP 429). A phone an earlier order already scored in the last 30 days is skipped — that score is shown instead. */
export async function scoreNewLeads(limit = 5, spacingMs = 3000, now: Date = new Date()): Promise<number> {
  const rows = await prisma.checkoutLead.findMany({
    where: { status: "OPEN", deliveryScoreCheckedAt: null, createdAt: { gte: new Date(now.getTime() - CHECKOUT_LEAD_OPEN_DAYS * DAY) } },
    orderBy: { createdAt: "desc" },
    distinct: ["phone"],
    select: { phone: true },
    take: limit * 3,
  });
  if (!rows.length) return 0;
  const recent = await prisma.order.findMany({
    where: { customerPhone: { in: rows.map((r) => r.phone) }, customer: { deliveryScoreCheckedAt: { gte: new Date(now.getTime() - 30 * DAY) } } },
    select: { customerPhone: true },
    distinct: ["customerPhone"],
  });
  const known = new Set(recent.map((o) => o.customerPhone));
  let done = 0;
  for (const { phone } of rows.filter((r) => !known.has(r.phone)).slice(0, limit)) {
    if (done > 0) await new Promise((resolve) => setTimeout(resolve, spacingMs));
    try {
      await scoreLeadPhone(phone);
      done++;
    } catch (err) {
      // Not set up, or Steadfast is limiting us: try again on the next run.
      logger.info("[checkout-leads] courier score skipped", { detail: err instanceof Error ? err.message : String(err) });
      break;
    }
  }
  return done;
}

/** The bell: once per lead, when it is ready to call (15 quiet minutes, inside calling hours, nobody ordered from that
 * phone since). One notification per run, naming who to call — never at night. Returns how many leads it named. */
export async function notifyDueLeads(now: Date = new Date()): Promise<number> {
  const timeZone = await getTimezone();
  if (nextCallingMoment(now, timeZone).getTime() !== now.getTime()) return 0;
  const due = (await listCheckoutLeads("open", now)).filter((l) => new Date(l.nextCallAt).getTime() <= now.getTime());
  if (!due.length) return 0;
  const told = new Set(
    (await prisma.checkoutLead.findMany({ where: { id: { in: due.map((l) => l.id) }, dueNotifiedAt: { not: null } }, select: { id: true } })).map((r) => r.id),
  );
  const fresh = due.filter((l) => !told.has(l.id));
  if (!fresh.length) return 0;
  const names = fresh.slice(0, 3).map((l) => l.name || l.phone).join(", ") + (fresh.length > 3 ? ` and ${fresh.length - 3} more` : "");
  await prisma.$transaction([
    prisma.notification.create({
      data: {
        type: "order.incomplete_due",
        title: fresh.length === 1 ? "1 incomplete order to call" : `${fresh.length} incomplete orders to call`,
        body: names,
        link: "/admin/orders/incomplete",
      },
    }),
    prisma.checkoutLead.updateMany({ where: { id: { in: fresh.map((l) => l.id) } }, data: { dueNotifiedAt: now } }),
  ]);
  return fresh.length;
}

/** A call, a WhatsApp message or a decision on an open lead. */
export async function recordCheckoutLeadAction(id: string, input: RecordCheckoutLeadActionInput, adminId: string): Promise<CheckoutLeadDto> {
  const now = new Date();
  const timeZone = await getTimezone();
  const picked = input.action === "NOT_INTERESTED" ? await pickReason("lead", input.reasonId, input.reason ?? "OTHER") : null;
  await prisma.$transaction(async (tx) => {
    const [row] = await tx.$queryRaw<Array<{ status: string; attempts: number; note: string | null }>>`
      SELECT status, attempts, note FROM "CheckoutLead" WHERE id = ${id} FOR UPDATE
    `;
    if (!row) throw AppError.notFound("This incomplete order no longer exists");
    if (row.status !== "OPEN") throw new AppError(409, "This incomplete order is already closed", { code: "LEAD_CLOSED" });
    const stamp = (text: string) => [row.note, `${now.toISOString().slice(0, 10)} ${text}${input.note ? `: ${input.note}` : ""}`].filter(Boolean).join("\n").slice(-2000);
    const close = (outcome: CheckoutLeadOutcome, extra: Prisma.CheckoutLeadUpdateInput = {}) =>
      tx.checkoutLead.update({ where: { id }, data: { status: "CLOSED", outcome, closedAt: now, closedById: adminId, ...extra } });

    switch (input.action) {
      case "NO_ANSWER": {
        const attempts = row.attempts + 1;
        if (attempts >= CHECKOUT_LEAD_MAX_TRIES) await close("NO_ANSWER_LIMIT", { attempts, note: stamp("No answer") });
        else {
          // Three tries (owner, 2026-12-20): the second three hours on, while the shopper still remembers the bag; the
          // last the next day at the start of calling hours. Then the lead closes by itself.
          const wait = attempts === 1 ? 3 * 60 * MINUTE : 13 * 60 * MINUTE;
          await tx.checkoutLead.update({ where: { id }, data: { attempts, nextCallAt: nextCallingMoment(new Date(now.getTime() + wait), timeZone), note: stamp("No answer") } });
        }
        return;
      }
      case "CALL_LATER":
        await tx.checkoutLead.update({ where: { id }, data: { nextCallAt: nextCallingMoment(input.callAt!, timeZone), note: stamp("Call later") } });
        return;
      case "WHATSAPP_SENT":
        await tx.checkoutLead.update({ where: { id }, data: { note: stamp("WhatsApp sent") } });
        return;
      case "NOT_INTERESTED":
        await close("NOT_INTERESTED", { reason: picked!.meaning, reasonLabel: picked!.label, note: stamp("Not interested") });
        return;
      case "DO_NOT_CONTACT":
        await close("DO_NOT_CONTACT", { note: stamp("Asked not to be contacted") });
        return;
    }
  });
  return getCheckoutLead(id);
}

/** Staff entered the order from this lead (admin new-order with `checkoutLeadId`). Runs after the order exists; the
 * order's own transaction has normally converted it already (same phone) — this covers a corrected phone number. */
export async function markLeadOrderedByStaff(leadId: string, orderId: string, adminId: string) {
  // Same attribution as convertLeadsForOrder, for a lead whose phone staff corrected (no phone match in the insert).
  const lead = await prisma.checkoutLead.findUnique({ where: { id: leadId }, select: { sessionId: true } });
  if (lead?.sessionId) await prisma.order.updateMany({ where: { id: orderId, sessionId: null }, data: { sessionId: lead.sessionId } });
  await prisma.checkoutLead.updateMany({
    where: { id: leadId, status: "OPEN" },
    data: { status: "CONVERTED", outcome: "ORDERED_BY_STAFF", orderId, closedAt: new Date(), closedById: adminId },
  });
}

/** The cart and details behind a resume link, for the storefront to put back. Null when the link is wrong or the lead
 * is gone (deleted after 30 days, or asked not to be contacted). */
export async function resumeCheckoutLead(code: string) {
  const id = parseCheckoutLeadCode(code);
  if (!id) return null;
  const row = await prisma.checkoutLead.findUnique({ where: { id } });
  if (!row || row.outcome === "DO_NOT_CONTACT") return null;
  const items = (await enrichItems(row.items as unknown as StoredItem[])).filter((i) => i.available && i.productId);
  const slugs = await prisma.product.findMany({ where: { id: { in: items.map((i) => i.productId!) } }, select: { id: true, slug: true } });
  const slug = new Map(slugs.map((p) => [p.id, p.slug]));
  const variants = await prisma.productVariant.findMany({ where: { id: { in: items.map((i) => i.variantId) } }, select: { id: true, sku: true } });
  const vById = new Map(variants.map((v) => [v.id, v]));
  return {
    name: row.name,
    phone: row.phone,
    email: row.email,
    shippingDistrict: row.shippingDistrict,
    shippingArea: row.shippingArea,
    shippingAddressLine: row.shippingAddressLine,
    items: items.map((i) => ({
      variantId: i.variantId,
      productId: i.productId!,
      productSlug: slug.get(i.productId!) ?? "",
      productName: i.productName,
      sku: vById.get(i.variantId)?.sku ?? "",
      size: i.size,
      color: i.color,
      price: i.price,
      imageUrl: i.imageUrl,
      quantity: i.quantity,
      maxStock: i.maxQuantity,
    })),
  };
}

/** The last `days`: how many leads came in and how they ended. */
export async function checkoutLeadSummary(days = 30, now: Date = new Date()): Promise<CheckoutLeadSummary> {
  const since = new Date(now.getTime() - days * DAY);
  const rows = await prisma.checkoutLead.findMany({
    where: { createdAt: { gte: since } },
    select: { id: true, sessionId: true, status: true, outcome: true, reason: true, reasonLabel: true, orderId: true, source: true, landingSlug: true },
  });
  const orderIds = rows.map((r) => r.orderId).filter((id): id is string => Boolean(id));
  const visited = rows.filter((r) => r.sessionId).map((r) => ({ id: r.id, sessionId: r.sessionId, heardFrom: null, conversationId: null }));
  const [orders, visitSources] = await Promise.all([
    orderIds.length ? prisma.order.findMany({ where: { id: { in: orderIds } }, select: { id: true, total: true } }) : Promise.resolve([]),
    orderSourcesOrNothing(visited),
  ]);
  const totalOf = new Map(orders.map((o) => [o.id, Number(o.total)]));
  const ordered = (r: (typeof rows)[number]) => r.outcome === "ORDERED_ONLINE" || r.outcome === "ORDERED_BY_STAFF";
  type ChannelRow = NonNullable<CheckoutLeadSummary["byChannel"]>[number];
  const channels = new Map<ChannelRow["channel"], ChannelRow>();
  if (visitSources) {
    for (const r of rows) {
      const channel = visitSources.get(r.id)?.channel ?? "unknown";
      const c = channels.get(channel) ?? { channel, captured: 0, ordered: 0, orderedValue: 0 };
      c.captured++;
      if (ordered(r)) {
        c.ordered++;
        c.orderedValue += r.orderId ? totalOf.get(r.orderId) ?? 0 : 0;
      }
      channels.set(channel, c);
    }
  }
  const sources = new Map<string, CheckoutLeadSummary["bySource"][number]>();
  for (const r of rows) {
    const slug = r.source === "LANDING" ? r.landingSlug : null;
    const key = `${r.source}:${slug ?? ""}`;
    const s = sources.get(key) ?? { source: r.source as CheckoutLeadSource, landingSlug: slug, captured: 0, ordered: 0, orderedValue: 0 };
    s.captured++;
    if (r.outcome === "ORDERED_ONLINE" || r.outcome === "ORDERED_BY_STAFF") {
      s.ordered++;
      s.orderedValue += r.orderId ? totalOf.get(r.orderId) ?? 0 : 0;
    }
    sources.set(key, s);
  }
  const reasons = new Map<CheckoutLeadReason, number>();
  for (const r of rows) if (r.reason) reasons.set(r.reason as CheckoutLeadReason, (reasons.get(r.reason as CheckoutLeadReason) ?? 0) + 1);
  const count = (o: CheckoutLeadOutcome) => rows.filter((r) => r.outcome === o).length;
  return {
    days,
    captured: rows.length,
    ordered: count("ORDERED_ONLINE") + count("ORDERED_BY_STAFF"),
    orderedValue: orders.reduce((s, o) => s + Number(o.total), 0),
    orderedByStaff: count("ORDERED_BY_STAFF"),
    notInterested: count("NOT_INTERESTED"),
    unreached: count("NO_ANSWER_LIMIT") + count("EXPIRED"),
    open: rows.filter((r) => r.status === "OPEN").length,
    reasons: [...reasons.entries()].map(([reason, n]) => ({ reason, count: n, own: countWords(rows.filter((r) => r.reason === reason).map((r) => r.reasonLabel)) })).sort((a, b) => b.count - a.count),
    bySource: [...sources.values()].sort((a, b) => b.captured - a.captured),
    ...(visitSources ? { byChannel: [...channels.values()].sort((a, b) => (a.channel === "unknown" ? 1 : b.channel === "unknown" ? -1 : b.captured - a.captured)) } : {}),
  };
}

/** Daily: open leads older than 3 days close as EXPIRED; leads older than 30 days are deleted — a do-not-contact one is
 * kept with only its phone number, so that number is never called again. */
export async function sweepCheckoutLeads(now: Date = new Date()) {
  const expired = await prisma.checkoutLead.updateMany({
    where: { status: "OPEN", createdAt: { lt: new Date(now.getTime() - CHECKOUT_LEAD_OPEN_DAYS * DAY) } },
    data: { status: "CLOSED", outcome: "EXPIRED", closedAt: now },
  });
  const cutoff = new Date(now.getTime() - CHECKOUT_LEAD_KEEP_DAYS * DAY);
  const deleted = await prisma.checkoutLead.deleteMany({ where: { createdAt: { lt: cutoff }, NOT: { outcome: "DO_NOT_CONTACT" } } });
  await prisma.checkoutLead.updateMany({
    where: { createdAt: { lt: cutoff }, outcome: "DO_NOT_CONTACT", name: { not: null } },
    data: { name: null, email: null, shippingDistrict: null, shippingArea: null, shippingAddressLine: null, items: [], note: null, sessionId: null },
  });
  return { expired: expired.count, deleted: deleted.count };
}
