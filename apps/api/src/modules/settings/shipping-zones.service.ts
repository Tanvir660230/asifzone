import type { Prisma } from "@prisma/client";
import { createShippingZoneSchema, updateShippingZoneSchema, type CreateShippingZoneInput, type ShippingZoneRow, type UpdateShippingZoneInput } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { AppError } from "../../lib/app-error";
import { LEGACY_ZONE_KEYS, insertShippingZone, removeShippingZone, writeShippingZone } from "../../domain/pricing/pricing-config";
import { invalidateSettingsCache, mirrorLegacyShippingFee } from "./settings.service";
import { diffConfig, getConfigRevision, recordConfigRevision } from "../../domain/config/config-revisions";

/** Who saved a zone change, and (for a put-back) which change it undoes — recorded in the zone history (ERP OS W2). */
export interface ZoneActor { adminId: string | null; restoredFromId?: string | null }
const NO_ACTOR: ZoneActor = { adminId: null };

/** The zone fields the history tracks (and a put-back restores). */
export const ZONE_HISTORY_FIELDS = ["name", "priority", "isActive", "matches", "fee", "freeOverAmount"] as const;
function zoneSnapshot(row: ShippingZoneRow | null): Record<string, unknown> {
  if (!row) return {};
  return { name: row.name, priority: row.priority, isActive: row.isActive, matches: row.matches.map((m) => `${m.field}:${m.value}`), fee: row.fee, freeOverAmount: row.freeOverAmount };
}
async function recordZoneChange(tx: Prisma.TransactionClient, zoneId: string, before: ShippingZoneRow | null, after: ShippingZoneRow | null, actor: ZoneActor) {
  await recordConfigRevision(tx, { scope: "shipping-zones", entityId: zoneId, changes: diffConfig(zoneSnapshot(before), zoneSnapshot(after), ZONE_HISTORY_FIELDS), adminId: actor.adminId, restoredFromId: actor.restoredFromId ?? null });
}

/**
 * Admin V2 DR-17 (owner, 2026-10-08): delivery zones are edited directly. The engine (resolveZone) picks the matching
 * active zone with the highest priority, then the most specific rule; the default zone is the fallback.
 *
 * Invariants kept here:
 *  - the default zone stays: it can't be deleted, deactivated or given match rules (it is "everywhere else");
 *  - the two seeded zones can't be deleted, and their fee is mirrored to StoreSetting.shippingFeeDhaka / OutsideDhaka
 *    in the same transaction (legacy mirrors until the contract phase — pricingConfigDrift stays empty).
 */
const LEGACY_MIRROR: Record<string, "shippingFeeDhaka" | "shippingFeeOutsideDhaka"> = {
  [LEGACY_ZONE_KEYS.insideDhaka]: "shippingFeeDhaka",
  [LEGACY_ZONE_KEYS.outside]: "shippingFeeOutsideDhaka",
};
const INCLUDE = { matches: true, rate: true } as const;
type ZoneWithRate = Prisma.ShippingZoneGetPayload<{ include: typeof INCLUDE }>;

function toRow(z: ZoneWithRate): ShippingZoneRow {
  return {
    id: z.id,
    key: z.key,
    name: z.name,
    priority: z.priority,
    isDefault: z.isDefault,
    isActive: z.isActive,
    matches: z.matches.map((m) => ({ field: m.field, value: m.value })).sort((a, b) => a.field.localeCompare(b.field) || a.value.localeCompare(b.value)),
    fee: z.rate ? Number(z.rate.fee) : 0,
    freeOverAmount: z.rate?.freeOverAmount ? Number(z.rate.freeOverAmount) : null,
    protected: z.key in LEGACY_MIRROR,
  };
}

/** Default zone last; the rest by priority (highest first), then name. */
export async function listShippingZones(): Promise<ShippingZoneRow[]> {
  const zones = await prisma.shippingZone.findMany({ include: INCLUDE });
  return zones.map(toRow).sort((a, b) => Number(a.isDefault) - Number(b.isDefault) || b.priority - a.priority || a.name.localeCompare(b.name));
}

function slug(name: string) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "zone";
}

async function uniqueKey(tx: Prisma.TransactionClient, name: string) {
  const base = slug(name);
  for (let i = 1; ; i++) {
    const key = i === 1 ? base : `${base}-${i}`;
    if (!(await tx.shippingZone.findUnique({ where: { key }, select: { id: true } }))) return key;
  }
}

function dedupe(matches: CreateShippingZoneInput["matches"]) {
  const seen = new Set<string>();
  return matches.filter((m) => {
    const k = `${m.field}:${m.value.toLowerCase()}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

async function mirrorLegacyFee(tx: Prisma.TransactionClient, key: string, fee: number) {
  const field = LEGACY_MIRROR[key];
  if (field) await mirrorLegacyShippingFee(tx, field, fee);
}

export async function createShippingZone(input: CreateShippingZoneInput, actor: ZoneActor = NO_ACTOR): Promise<ShippingZoneRow> {
  if (input.matches.length === 0) throw AppError.badRequest("Add at least one district, division or postcode", { code: "ZONE_NEEDS_RULE" });
  const zone = await prisma.$transaction(async (tx) => {
    const { id } = await insertShippingZone(tx, {
      key: await uniqueKey(tx, input.name),
      name: input.name,
      priority: input.priority,
      isActive: input.isActive,
      matches: dedupe(input.matches),
      fee: input.fee,
      freeOverAmount: input.freeOverAmount,
    });
    const created = await tx.shippingZone.findUniqueOrThrow({ where: { id }, include: INCLUDE });
    await recordZoneChange(tx, id, null, toRow(created), actor);
    return created;
  });
  return toRow(zone);
}

export async function updateShippingZone(id: string, input: UpdateShippingZoneInput, actor: ZoneActor = NO_ACTOR): Promise<ShippingZoneRow> {
  const zone = await prisma.$transaction(async (tx) => {
    const current = await tx.shippingZone.findUnique({ where: { id }, include: INCLUDE });
    if (!current) throw AppError.notFound("Zone not found");
    if (current.isDefault && input.isActive === false) throw AppError.badRequest("The default zone covers every address no other zone matches — it can't be switched off", { code: "ZONE_DEFAULT_LOCKED" });
    if (current.isDefault && input.matches && input.matches.length > 0) throw AppError.badRequest("The default zone covers everywhere else — it has no rules", { code: "ZONE_DEFAULT_LOCKED" });
    if (!current.isDefault && input.matches && input.matches.length === 0) throw AppError.badRequest("Add at least one district, division or postcode", { code: "ZONE_NEEDS_RULE" });

    await writeShippingZone(tx, id, {
      name: input.name,
      priority: input.priority,
      isActive: input.isActive,
      matches: input.matches ? dedupe(input.matches) : undefined,
      rate:
        input.fee !== undefined
          ? { fee: input.fee, freeOverAmount: input.freeOverAmount }
          : input.freeOverAmount !== undefined
            ? { freeOverAmount: input.freeOverAmount }
            : undefined,
    });
    if (input.fee !== undefined) await mirrorLegacyFee(tx, current.key, input.fee);
    const updated = await tx.shippingZone.findUniqueOrThrow({ where: { id }, include: INCLUDE });
    await recordZoneChange(tx, id, toRow(current), toRow(updated), actor);
    return updated;
  });
  if (input.fee !== undefined && zone.key in LEGACY_MIRROR) await invalidateSettingsCache();
  return toRow(zone);
}

export async function deleteShippingZone(id: string, actor: ZoneActor = NO_ACTOR) {
  const zone = await prisma.shippingZone.findUnique({ where: { id }, include: INCLUDE });
  if (!zone) throw AppError.notFound("Zone not found");
  if (zone.isDefault || zone.key in LEGACY_MIRROR) throw AppError.badRequest("This zone came with the store and can't be deleted — switch it off or change its fee instead", { code: "ZONE_PROTECTED" });
  await prisma.$transaction(async (tx) => {
    await removeShippingZone(tx, id);
    await recordZoneChange(tx, id, toRow(zone), null, actor);
  });
}

/**
 * Puts back what one zone change replaced, through the normal create / update (every rule above applies). A change to a
 * zone is undone on that zone; a removed zone comes back as a new zone with its old name, areas and fee. Undoing the
 * creation of a zone isn't a put-back — remove the zone instead.
 */
export async function restoreZoneRevision(revisionId: string, adminId: string | null): Promise<{ zone: ShippingZoneRow }> {
  const revision = await getConfigRevision(revisionId);
  if (!revision || revision.scope !== "shipping-zones") throw AppError.notFound("Change not found");
  const before = Object.fromEntries(revision.changes.map((c) => [c.field, c.before]));
  if (revision.changes.every((c) => c.before === null)) throw new AppError(409, "This change added the zone. To undo it, remove the zone.", { code: "NOTHING_TO_RESTORE" });
  const matches = (v: unknown) => (Array.isArray(v) ? v.map(String).map((s) => ({ field: s.slice(0, s.indexOf(":")), value: s.slice(s.indexOf(":") + 1) })) : undefined);
  const actor: ZoneActor = { adminId, restoredFromId: revisionId };
  const exists = await prisma.shippingZone.findUnique({ where: { id: revision.entityId }, select: { id: true } });
  if (exists) {
    const input: Record<string, unknown> = {};
    for (const c of revision.changes) input[c.field] = c.field === "matches" ? matches(c.before) : c.before;
    const parsed = updateShippingZoneSchema.safeParse(input);
    if (!parsed.success) throw new AppError(409, "Those values can't be put back as they are now", { code: "RESTORE_INVALID" });
    return { zone: await updateShippingZone(exists.id, parsed.data, actor) };
  }
  const parsed = createShippingZoneSchema.safeParse({ name: before.name, priority: before.priority ?? 0, isActive: before.isActive ?? true, matches: matches(before.matches) ?? [], fee: before.fee ?? 0, freeOverAmount: before.freeOverAmount ?? null });
  if (!parsed.success) throw new AppError(409, "That zone can't be brought back as it was", { code: "RESTORE_INVALID" });
  return { zone: await createShippingZone(parsed.data, actor) };
}
