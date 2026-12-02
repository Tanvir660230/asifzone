/**
 * Expiry lots (stock page phase 6, owner 2026-12-02): food (Nasihamart's honey, dates, oil), attar oil — anything that goes
 * off. A lot is "this many came in, they expire on this day". Nothing here moves stock: what is left of each lot is worked
 * out from the size's stock, assuming the earliest-expiring were sold first (FEFO) — so what is on the shelf sits in the
 * latest-expiring lots. The page lists what expires soon so it is sold, moved or written off in time.
 */
import { addDays } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { AppError } from "../../lib/app-error";
import { businessToday, getFinanceContext } from "../finance/finance-context";

export interface LotView { id: string; quantity: number; left: number; expiresOn: string; receivedOn: string; note: string | null; daysLeft: number }

const day = (d: Date) => d.toISOString().slice(0, 10);
const between = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** FEFO: the stock fills the latest-expiring lots first (the earlier ones were sold first). */
export function lotsLeft<T extends { quantity: number; expiresOn: string }>(lots: T[], stock: number): Array<T & { left: number }> {
  let rest = Math.max(0, stock);
  const sorted = [...lots].sort((a, b) => b.expiresOn.localeCompare(a.expiresOn));
  const left = new Map<T, number>();
  for (const l of sorted) {
    const take = Math.min(l.quantity, rest);
    left.set(l, take);
    rest -= take;
  }
  return [...lots].sort((a, b) => a.expiresOn.localeCompare(b.expiresOn)).map((l) => ({ ...l, left: left.get(l) ?? 0 }));
}

export async function listLots(variantId: string): Promise<{ lots: LotView[]; inLots: number; stock: number }> {
  const { business } = await getFinanceContext();
  const today = businessToday(business);
  const v = await prisma.productVariant.findUnique({ where: { id: variantId }, select: { stock: true, lots: { select: { id: true, quantity: true, expiresOn: true, receivedOn: true, note: true } } } });
  if (!v) throw AppError.notFound("Item not found");
  const lots = lotsLeft(v.lots.map((l) => ({ id: l.id, quantity: l.quantity, expiresOn: day(l.expiresOn), receivedOn: day(l.receivedOn), note: l.note })), v.stock);
  return { stock: v.stock, inLots: lots.reduce((s, l) => s + l.left, 0), lots: lots.map((l) => ({ ...l, daysLeft: between(today, l.expiresOn) })) };
}

export async function addLot(input: { variantId: string; quantity: number; expiresOn: string; receivedOn?: string; note?: string }, actor: { adminId: string }) {
  const { business } = await getFinanceContext();
  if (input.quantity <= 0) throw AppError.badRequest("Enter how many came in");
  const exists = await prisma.productVariant.findUnique({ where: { id: input.variantId }, select: { id: true } });
  if (!exists) throw AppError.notFound("Item not found");
  return prisma.stockLot.create({
    data: {
      variantId: input.variantId,
      quantity: input.quantity,
      expiresOn: new Date(`${input.expiresOn}T00:00:00Z`),
      receivedOn: new Date(`${input.receivedOn ?? businessToday(business)}T00:00:00Z`),
      note: input.note?.trim() || null,
      createdById: actor.adminId,
    },
    select: { id: true },
  });
}

export async function deleteLot(id: string) {
  await prisma.stockLot.delete({ where: { id } }).catch(() => {
    throw AppError.notFound("Lot not found");
  });
}

/** Lots with pieces still on the shelf that expire within `withinDays` (or already have), soonest first. */
export async function expiringSoon(withinDays = 30): Promise<Array<{ variantId: string; name: string; expiresOn: string; left: number; daysLeft: number }>> {
  const { business } = await getFinanceContext();
  const today = businessToday(business);
  const until = addDays(today, withinDays);
  const variants = await prisma.productVariant.findMany({
    where: { lots: { some: {} }, product: { deletedAt: null } },
    select: { id: true, stock: true, size: true, color: true, product: { select: { name: true } }, lots: { select: { quantity: true, expiresOn: true } } },
  });
  const out: Array<{ variantId: string; name: string; expiresOn: string; left: number; daysLeft: number }> = [];
  for (const v of variants) {
    for (const l of lotsLeft(v.lots.map((x) => ({ quantity: x.quantity, expiresOn: day(x.expiresOn) })), v.stock)) {
      if (l.left > 0 && l.expiresOn <= until) out.push({ variantId: v.id, name: [v.product.name, v.size, v.color].filter((x) => x && !/^(-|standard|default)$/i.test(x)).join(" · "), expiresOn: l.expiresOn, left: l.left, daysLeft: between(today, l.expiresOn) });
    }
  }
  return out.sort((a, b) => a.expiresOn.localeCompare(b.expiresOn));
}
