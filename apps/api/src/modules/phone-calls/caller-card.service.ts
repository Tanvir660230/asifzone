import type { OrderStatus, Prisma } from "@prisma/client";
import {
  bdMobileOperator,
  businessDate,
  businessDayStartUtc,
  dialableNumber,
  isBdMobileLocal,
  orderItemLines,
  toBdInternationalDigits,
  toMajor,
  type CallerCard,
  type CallerItemLine,
  type CallerOrderSummary,
  type CallerReason,
  type PhoneCallResult,
} from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { AppError } from "../../lib/app-error";
import { getCurrency, getTimezone } from "../../domain/config/commerce-settings";
import { storeCreditBalance } from "../../domain/credit/customer-credit.service";
import { computeCustomerTags, computeRiskSignals } from "../customers/customer-tags";
import { courierRecordForPhone } from "../courier/courier-score.service";

/**
 * The caller card (2026-12-03 plan, PR 2): everything staff see the moment a number rings or is dialled — who it is
 * (customer, or staff / supplier / partner), how they have bought, what is open, why they are most likely calling,
 * and what happened on the last call. One read, no writes, nothing fetched from the courier during a call.
 *
 * Customer tags and risk signals are the ERP's own (customers/customer-tags.ts), so the card says what the customer
 * pages say. Supplier / partner / staff show by name only: no balances on a call card.
 */

const OPEN: OrderStatus[] = ["PENDING", "CONFIRMED", "PROCESSING", "PACKED", "SHIPPED"];
const DELIVERED: OrderStatus[] = ["DELIVERED", "PARTIALLY_DELIVERED"];
const RETURNED: OrderStatus[] = ["RETURNED", "REFUNDED"];
const DAY_MS = 86_400_000;

/** The order lines orderItemLines reads. */
export const CALL_ITEMS = { select: { variantId: true, productNameSnapshot: true, sizeSnapshot: true, colorSnapshot: true, quantity: true }, orderBy: { id: "asc" } } as const satisfies Prisma.Order$itemsArgs;

/** The picture of each variant (its own, else the product's first), with the product's name, size and colour as sold now. */
async function variantFacts(variantIds: string[]) {
  const ids = [...new Set(variantIds)];
  if (!ids.length) return new Map<string, { imageUrl: string | null; name: string; size: string; color: string; price: number }>();
  const variants = await prisma.productVariant.findMany({
    where: { id: { in: ids } },
    select: { id: true, size: true, color: true, price: true, image: { select: { url: true } }, product: { select: { name: true, basePrice: true, images: { select: { url: true }, take: 1, orderBy: { sortOrder: "asc" } } } } },
  });
  return new Map(
    variants.map((v) => [v.id, { imageUrl: v.image?.url ?? v.product.images[0]?.url ?? null, name: v.product.name, size: v.size, color: v.color, price: Number(v.price ?? v.product.basePrice) }]),
  );
}

/** The ways a local number may have been stored (orders before the phone rule folded every input). */
export function phoneVariants(local: string): string[] {
  if (!isBdMobileLocal(local)) return [local];
  const intl = toBdInternationalDigits(local);
  return [local, intl, `+${intl}`, local.slice(1)];
}

/**
 * The customer records on a number, oldest first. A phone proven by OTP has one owner (customer-identity.ts), and that record
 * is the customer; unverified phones are contact data that may repeat (guest checkouts, a number typed by someone else), so
 * they count only when nobody has proven the number.
 */
export async function customersOnNumber<S extends Prisma.CustomerSelect>(byPhone: { in: string[] }, select: S) {
  const owners = await prisma.customer.findMany({ where: { phone: byPhone, phoneVerifiedAt: { not: null } }, orderBy: { createdAt: "asc" }, select });
  if (owners.length) return owners;
  return prisma.customer.findMany({ where: { phone: byPhone, phoneVerifiedAt: null }, orderBy: { createdAt: "asc" }, select });
}

interface OrderRow {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  total: { toString(): string };
  createdAt: Date;
  updatedAt: Date;
  customerName: string;
  customerPhone: string;
  shippingDistrict: string;
  shippingArea: string;
  courierStatus: string | null;
  courierTrackingLink: string | null;
  shippingAddressLine: string;
  paymentMethod: string;
  items: Array<Parameters<typeof orderItemLines>[0][number] & { variantId: string }>;
}

function summary(o: OrderRow, variants: string[], facts: Awaited<ReturnType<typeof variantFacts>>): CallerOrderSummary {
  return {
    id: o.id,
    orderNumber: o.orderNumber,
    status: o.status,
    total: Number(o.total),
    createdAt: o.createdAt.toISOString(),
    customerName: o.customerName,
    courierStatus: o.courierStatus,
    courierTrackingLink: o.courierTrackingLink,
    viaAltPhone: !variants.includes(o.customerPhone),
    items: orderItemLines(o.items),
    lines: o.items.map((i): CallerItemLine => ({ name: i.productNameSnapshot, size: i.sizeSnapshot, color: i.colorSnapshot, quantity: i.quantity, price: null, imageUrl: facts.get(i.variantId)?.imageUrl ?? null })),
    address: { line: o.shippingAddressLine, area: o.shippingArea, district: o.shippingDistrict },
    paymentMethod: o.paymentMethod,
  };
}

/** Why the caller most likely calls. The newest open order decides first; then recent outcomes; then checkout and chat. */
export function callerReason(input: {
  orders: Array<Pick<OrderRow, "id" | "status" | "updatedAt">>;
  hasLead: boolean;
  hasChat: boolean;
  now?: Date;
}): { kind: CallerReason; orderId: string | null } {
  const now = (input.now ?? new Date()).getTime();
  const pick = (kind: CallerReason, o?: { id: string }) => (o ? { kind, orderId: o.id } : null);
  const within = (o: { updatedAt: Date }, days: number) => now - o.updatedAt.getTime() <= days * DAY_MS;
  return (
    pick("CONFIRM", input.orders.find((o) => o.status === "PENDING")) ??
    pick("WHERE_IS_PARCEL", input.orders.find((o) => o.status === "SHIPPED")) ??
    pick("CONFIRM", input.orders.find((o) => o.status === "CONFIRMED" || o.status === "PROCESSING" || o.status === "PACKED")) ??
    pick("AFTER_DELIVERY", input.orders.find((o) => DELIVERED.includes(o.status) && within(o, 7))) ??
    pick("RETURNED", input.orders.find((o) => RETURNED.includes(o.status) && within(o, 14))) ??
    (input.hasLead ? { kind: "FINISH_ORDER" as const, orderId: null } : null) ??
    (input.orders.length ? { kind: "REPEAT_BUYER" as const, orderId: null } : null) ??
    (input.hasChat ? { kind: "FROM_CHAT" as const, orderId: null } : null) ?? { kind: "NEW" as const, orderId: null }
  );
}

/** A number that belongs to the business's own people: staff first, then a supplier, then a partner. */
export function callerContact(found: {
  employee: { name: string } | null;
  supplier: { displayName: string } | null;
  partner: { name: string } | null;
}): CallerCard["contact"] {
  if (found.employee) return { kind: "STAFF", name: found.employee.name };
  if (found.supplier) return { kind: "SUPPLIER", name: found.supplier.displayName };
  if (found.partner) return { kind: "PARTNER", name: found.partner.name };
  return null;
}

export async function callerCard(raw: string): Promise<CallerCard> {
  const phone = dialableNumber(raw);
  if (!phone) throw AppError.badRequest("Not a phone number");
  const variants = phoneVariants(phone);
  const byPhone = { in: variants };
  const [timeZone, currency] = await Promise.all([getTimezone(), getCurrency()]);
  const todayStart = businessDayStartUtc(businessDate(new Date(), timeZone), timeZone);

  const [orders, customer, employee, supplier, partner, lead, conversation, callsToday, lastCall, courierScore] = await Promise.all([
    prisma.order.findMany({
      where: { deletedAt: null, OR: [{ customerPhone: byPhone }, { altPhone: byPhone }] },
      orderBy: { createdAt: "desc" },
      take: 200,
      select: {
        id: true, orderNumber: true, status: true, total: true, createdAt: true, updatedAt: true, customerName: true, customerPhone: true,
        shippingDistrict: true, shippingArea: true, shippingAddressLine: true, paymentMethod: true, courierStatus: true, courierTrackingLink: true, items: CALL_ITEMS,
      },
    }),
    customersOnNumber(byPhone, {
      id: true, name: true, phone: true, createdAt: true, isBlocked: true, codRisk: true, adminNotes: true,
      fact: { select: { tags: true, netSpend: true } },
    }).then((found) => found[0] ?? null),
    prisma.employee.findFirst({ where: { phone: byPhone }, select: { name: true } }),
    prisma.supplier.findFirst({ where: { phone: byPhone }, select: { displayName: true } }),
    prisma.partner.findFirst({ where: { phone: byPhone }, select: { name: true } }),
    prisma.checkoutLead.findFirst({
      where: { phone: byPhone, status: "OPEN" },
      orderBy: { lastActivityAt: "desc" },
      select: { id: true, value: true, lastActivityAt: true, name: true, items: true, shippingAddressLine: true, shippingArea: true, shippingDistrict: true },
    }),
    prisma.conversation.findFirst({ where: { phone: byPhone }, orderBy: { lastMessageAt: "desc" }, select: { id: true, channel: true, lastMessageAt: true } }),
    prisma.phoneCall.count({ where: { phone, startedAt: { gte: todayStart } } }),
    prisma.phoneCall.findFirst({
      where: { phone },
      orderBy: { startedAt: "desc" },
      select: { startedAt: true, direction: true, result: true, admin: { select: { name: true } } },
    }),
    // The number's own record: the same one the order list and the Incomplete list show, customer account or not.
    isBdMobileLocal(phone) ? courierRecordForPhone(phone) : Promise.resolve(null),
  ]);

  const open = orders.filter((o) => OPEN.includes(o.status));
  const delivered = orders.filter((o) => DELIVERED.includes(o.status));
  const returned = orders.filter((o) => RETURNED.includes(o.status));
  const cancelled = orders.filter((o) => o.status === "CANCELLED");
  const spent = delivered.reduce((sum, o) => sum + Number(o.total), 0);
  const firstOrder = orders[orders.length - 1] ?? null;
  const last = orders[0] ?? null;

  // The ERP's tags: the read model's for a customer account, otherwise worked out the same way from this number's orders.
  const riskSignals = computeRiskSignals({
    phone,
    totalOrders: orders.length,
    cancelledOrders: cancelled.length,
    holdOrders: orders.filter((o) => o.courierStatus === "hold").length,
  });
  const tags =
    customer?.fact?.tags ??
    computeCustomerTags({
      createdAt: customer?.createdAt ?? firstOrder?.createdAt ?? new Date(),
      totalOrders: delivered.length,
      totalSpent: spent,
      lastOrderAt: last?.createdAt ?? null,
      isBlocked: customer?.isBlocked ?? false,
      codRisk: customer?.codRisk ?? false,
      riskSignals,
    });

  const names = [...new Set(orders.map((o) => o.customerName.trim()).filter(Boolean))];
  const storeCredit = customer ? toMajor(await storeCreditBalance(customer.id, currency)) : 0;
  const contact = callerContact({ employee, supplier, partner });
  const shown = [...open.slice(0, 5), ...orders.filter((o) => !OPEN.includes(o.status)).slice(0, 3)];
  const bag: unknown = lead?.items;
  const leadItems = (Array.isArray(bag) ? (bag as Array<{ variantId?: unknown; quantity?: unknown }>) : [])
    .filter((i) => typeof i?.variantId === "string")
    .map((i) => ({ variantId: i.variantId as string, quantity: Number(i.quantity) || 1 }));
  const facts = await variantFacts([...shown.flatMap((o) => o.items.map((i) => i.variantId)), ...leadItems.map((i) => i.variantId)]);

  return {
    phone,
    customerName: last?.customerName ?? customer?.name ?? null,
    orderCount: orders.length,
    lastOrder: last ? { id: last.id, orderNumber: last.orderNumber, status: last.status, total: Number(last.total), createdAt: last.createdAt.toISOString() } : null,
    operator: bdMobileOperator(phone),
    contact,
    names,
    customerId: customer?.id ?? null,
    tags,
    riskSignals,
    stats: {
      delivered: delivered.length,
      returned: returned.length,
      cancelled: cancelled.length,
      open: open.length,
      spent,
      firstOrderAt: firstOrder?.createdAt.toISOString() ?? null,
    },
    courierScore,
    storeCredit,
    note: customer?.adminNotes?.trim() || null,
    lastPlace: last ? { district: last.shippingDistrict, area: last.shippingArea } : null,
    openOrders: open.slice(0, 5).map((o) => summary(o, variants, facts)),
    recentOrders: orders.filter((o) => !OPEN.includes(o.status)).slice(0, 3).map((o) => summary(o, variants, facts)),
    reason: callerReason({ orders, hasLead: Boolean(lead), hasChat: Boolean(conversation) }),
    lead: lead
      ? {
          id: lead.id,
          value: Number(lead.value),
          lastActivityAt: lead.lastActivityAt.toISOString(),
          name: lead.name,
          items: leadItems.map((i): CallerItemLine => {
            const v = facts.get(i.variantId);
            return { name: v?.name ?? "Removed product", size: v?.size ?? "", color: v?.color ?? "", quantity: i.quantity, price: v?.price ?? null, imageUrl: v?.imageUrl ?? null };
          }),
          address: { line: lead.shippingAddressLine, area: lead.shippingArea, district: lead.shippingDistrict },
        }
      : null,
    conversation: conversation ? { id: conversation.id, channel: conversation.channel, lastMessageAt: conversation.lastMessageAt?.toISOString() ?? null } : null,
    callsToday,
    lastCall: lastCall
      ? {
          startedAt: lastCall.startedAt.toISOString(),
          direction: lastCall.direction as "OUT" | "IN",
          result: lastCall.result as PhoneCallResult,
          adminName: lastCall.admin?.name ?? null,
        }
      : null,
  };
}
