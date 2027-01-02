import { Prisma } from "@prisma/client";
import { updateSettingsSchema, type UpdateSettingsInput } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { cacheDel, cacheGet, cacheSet } from "../../config/redis";
import { AppError } from "../../lib/app-error";
import { deleteSiteImageFile } from "../uploads/upload.service";
import { applySettingsToPricingConfig } from "../../domain/pricing/pricing-config";
import { revalidateStorefrontTags, SETTINGS_CACHE_TAG } from "../../lib/storefront-revalidate";
import { captureError } from "../../lib/observability/error-capture";
import { diffConfig, getConfigRevision, recordConfigRevision } from "../../domain/config/config-revisions";
import { TAX_SETTING_ID } from "../../domain/pricing/pricing-config";

const CACHE_KEY = "settings:singleton";
const CACHE_TTL_SECONDS = 300;
export const SINGLETON_ID = "singleton";
// Single-file image fields where a new upload fully replaces the old one — the old file has no
// other referrer once overwritten, so it should be cleaned up rather than left on disk forever.
const REPLACEABLE_IMAGE_FIELDS = ["logoUrl", "faviconUrl", "ogImageUrl", "paymentMethodsImageUrl"] as const;

/** P6-4 / Phase 7: the store currency may be set freely until the first order exists; after that every recorded amount is in
 * it, so a change is refused. Saving the same currency is never a change. */
export function currencyChangeBlocked(requested: string | undefined, current: string, ordersExist: boolean): boolean {
  return requested !== undefined && requested !== current && ordersExist;
}

/** Lazily creates the one settings row on first read — no seed step required for a fresh database. */
/** DR-17: a seeded zone's fee changed on Settings › Delivery zones — keep its legacy StoreSetting mirror equal, in the
 * zone's own transaction (pricingConfigDrift stays empty). Call invalidateSettingsCache() after the commit. */
export async function mirrorLegacyShippingFee(tx: Prisma.TransactionClient, field: "shippingFeeDhaka" | "shippingFeeOutsideDhaka", fee: number) {
  await tx.storeSetting.update({ where: { id: SINGLETON_ID }, data: { [field]: fee } });
}

/** Storefront Studio: the site design goes live in the publish's own transaction, alongside the homepage sections. Call
 * invalidateSettingsCache() after the commit. */
export async function writeStorefrontDesign(tx: Prisma.TransactionClient, design: Prisma.InputJsonValue) {
  await tx.storeSetting.upsert({
    where: { id: SINGLETON_ID },
    create: { id: SINGLETON_ID, storefrontDesign: design },
    update: { storefrontDesign: design },
  });
}

/** The published site design as this transaction sees it (Studio's revision snapshot); null when never set. */
export async function readStorefrontDesign(tx: Prisma.TransactionClient) {
  const row = await tx.storeSetting.findUnique({ where: { id: SINGLETON_ID }, select: { storefrontDesign: true } });
  return row?.storefrontDesign ?? null;
}

/** The shop's default print settings, as { [print page]: settings } (print preferences, admin-home); null when never set. */
export async function readPrintDefaults() {
  const row = await prisma.storeSetting.findUnique({ where: { id: SINGLETON_ID }, select: { printDefaults: true } });
  return row?.printDefaults ?? null;
}

/** Saves the shop's default print settings (the caller checks each page's settings) and drops the cached settings. */
export async function writePrintDefaults(defaults: Prisma.InputJsonObject) {
  await prisma.storeSetting.upsert({ where: { id: SINGLETON_ID }, create: { id: SINGLETON_ID, printDefaults: defaults }, update: { printDefaults: defaults } });
  await invalidateSettingsCache();
}

/** Courier bridge (docs/COURIER_BRIDGE.md): where Steadfast picks parcels up. */
export async function readPickupSettings() {
  return prisma.storeSetting.findUnique({
    where: { id: SINGLETON_ID },
    select: { steadfastPickupAddress: true, steadfastPickupPhone: true, steadfastPickupStationId: true, steadfastPickupStationName: true, steadfastPickupAddressId: true },
  });
}

export async function writePickupSettings(data: {
  steadfastPickupAddress: string;
  steadfastPickupPhone: string;
  steadfastPickupStationId: number;
  steadfastPickupStationName: string;
  steadfastPickupAddressId: number | null;
}) {
  await prisma.storeSetting.upsert({ where: { id: SINGLETON_ID }, create: { id: SINGLETON_ID, ...data }, update: data });
  await invalidateSettingsCache();
}

/** Drops the cached settings (API + the storefront's tagged copy) after a write that changes them. */
export async function invalidateSettingsCache() {
  await cacheDel(CACHE_KEY);
  void revalidateStorefrontTags([SETTINGS_CACHE_TAG]);
}

export async function getSettings() {
  const cached = await cacheGet<Awaited<ReturnType<typeof fetchOrCreate>>>(CACHE_KEY);
  if (cached) return cached;

  const settings = await fetchOrCreate();
  await cacheSet(CACHE_KEY, settings, CACHE_TTL_SECONDS);
  return settings;
}

async function fetchOrCreate() {
  const existing = await prisma.storeSetting.findUnique({ where: { id: SINGLETON_ID } });
  if (existing) return existing;
  // ON CONFLICT DO NOTHING: requests racing on a fresh database all end up reading the one row instead of one of them
  // failing on the primary key.
  await prisma.storeSetting.createMany({ data: [{ id: SINGLETON_ID }], skipDuplicates: true });
  return prisma.storeSetting.findUniqueOrThrow({ where: { id: SINGLETON_ID } });
}

/** Who saved, for the change history (docs/modules/configuration). `restoredFromId`: this save puts back that revision. */
export interface SettingsActor {
  adminId: string | null;
  restoredFromId?: string | null;
}

/** The StoreSetting row plus the one setting stored in TaxSetting, as this transaction sees them — the "before" and
 * "after" of a revision. */
async function settingsSnapshot(tx: Prisma.TransactionClient): Promise<Record<string, unknown>> {
  const [store, tax] = await Promise.all([
    tx.storeSetting.findUniqueOrThrow({ where: { id: SINGLETON_ID } }),
    tx.taxSetting.findUnique({ where: { id: TAX_SETTING_ID }, select: { shippingTaxable: true } }),
  ]);
  return { ...store, shippingTaxable: tax?.shippingTaxable ?? null };
}

export async function updateSettings(input: UpdateSettingsInput, actor: SettingsActor = { adminId: null }) {
  const previous = await fetchOrCreate();

  const codEnabled = input.codEnabled ?? previous.codEnabled;
  const onlinePaymentEnabled = input.onlinePaymentEnabled ?? previous.onlinePaymentEnabled;
  if (!codEnabled && !onlinePaymentEnabled) {
    throw AppError.badRequest("At least one payment method (Cash on Delivery or Online Payment) must stay enabled");
  }

  // Tax and shipping fields also land in their authoritative tables (TaxSetting, ShippingRate) in the same
  // transaction — the StoreSetting columns are legacy mirrors (docs/SSOT_REGISTRY.md). shippingTaxable has no mirror.
  // A JSON column is cleared with DbNull, not null.
  const { shippingTaxable, labelWording, paperDesign, newOrderForm, orderStatusWords, ...plainFields } = input;
  const storeFields = {
    ...plainFields,
    ...(labelWording === undefined ? {} : { labelWording: labelWording ?? Prisma.DbNull }),
    ...(paperDesign === undefined ? {} : { paperDesign: paperDesign ?? Prisma.DbNull }),
    ...(newOrderForm === undefined ? {} : { newOrderForm: newOrderForm ?? Prisma.DbNull }),
    ...(orderStatusWords === undefined ? {} : { orderStatusWords: orderStatusWords ?? Prisma.DbNull }),
  };
  const settings = await prisma.$transaction(async (tx) => {
    // P6-4: orders record no currency — every money snapshot means "the store currency". Once any order exists,
    // changing it would silently reinterpret all history, so it is locked (docs/history/PHASE_6_AUDIT.md G5).
    if (currencyChangeBlocked(input.currency, previous.currency, (await tx.order.count({ take: 1 })) > 0)) {
      throw new AppError(409, "The store currency can't be changed once orders exist — every recorded amount is in it", { code: "CURRENCY_LOCKED" });
    }
    const before = await settingsSnapshot(tx);
    const updated = await tx.storeSetting.update({ where: { id: SINGLETON_ID }, data: storeFields });
    await applySettingsToPricingConfig(tx, {
      taxEnabled: input.taxEnabled,
      defaultTaxRate: input.defaultTaxRate,
      shippingTaxable,
      shippingFeeDhaka: input.shippingFeeDhaka,
      shippingFeeOutsideDhaka: input.shippingFeeOutsideDhaka,
    });
    // Only the fields this save sent can have changed; record each one that did (nothing when none did).
    const sent = Object.keys(input).filter((k) => (input as Record<string, unknown>)[k] !== undefined);
    await recordConfigRevision(tx, {
      scope: "store-settings",
      changes: diffConfig(before, await settingsSnapshot(tx), sent),
      adminId: actor.adminId,
      restoredFromId: actor.restoredFromId ?? null,
    });
    return updated;
  });
  await cacheDel(CACHE_KEY);
  // The storefront's own copy (Next fetch cache, tag "settings") must not outlive the save either (Phase 7 D-7).
  void revalidateStorefrontTags([SETTINGS_CACHE_TAG]);

  // Fire-and-forget, after the DB write succeeds: never let disk cleanup fail or slow down the
  // admin's save, and never delete the old file before the new URL is safely persisted.
  for (const field of REPLACEABLE_IMAGE_FIELDS) {
    const oldUrl = previous[field];
    const newUrl = settings[field];
    if (oldUrl && oldUrl !== newUrl) {
      deleteSiteImageFile(oldUrl).catch((err) => captureError(err, { msg: `[settings] failed to delete old ${field}:` }));
    }
  }

  return settings;
}

/** Image fields can't be put back: the old file is deleted from disk when it is replaced (above). */
export const NOT_RESTORABLE_SETTINGS: ReadonlySet<string> = new Set(REPLACEABLE_IMAGE_FIELDS);

/**
 * Puts back the values a store-settings revision replaced, through the same validation and save as a person's edit (the
 * currency lock, "one payment method stays on", the tax/zone authorities). The history is not rewritten: the put-back is
 * a new revision naming this one. Image fields are skipped (their old file is gone) and listed in `skipped`.
 */
export async function restoreSettingsRevision(revisionId: string, adminId: string | null) {
  const revision = await getConfigRevision(revisionId);
  if (!revision || revision.scope !== "store-settings") throw AppError.notFound("That change was not found");
  const restorable = revision.changes.filter((c) => !NOT_RESTORABLE_SETTINGS.has(c.field));
  const skipped = revision.changes.filter((c) => NOT_RESTORABLE_SETTINGS.has(c.field)).map((c) => c.field);
  if (restorable.length === 0) {
    throw new AppError(409, "Nothing in this change can be put back — upload the old image again instead", { code: "NOTHING_TO_RESTORE" });
  }
  const parsed = updateSettingsSchema.safeParse(Object.fromEntries(restorable.map((c) => [c.field, c.before])));
  if (!parsed.success) {
    throw new AppError(409, `The old value is no longer allowed: ${parsed.error.issues[0]?.message ?? "invalid"}`, { code: "RESTORE_INVALID" });
  }
  const settings = await updateSettings(parsed.data, { adminId, restoredFromId: revision.id });
  return { settings, skipped };
}
