import { Prisma } from "@prisma/client";
import { defaultTypeCode, renderSkuPattern, sanitizeSkuPart, skuSettingsSchema, type SkuSettingsInput } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { AppError } from "../../lib/app-error";
import { diffConfig, getConfigRevision, recordConfigRevision } from "../../domain/config/config-revisions";

const SINGLETON = "singleton";

/** Created on first read, like StoreSetting — an empty install already has the default pattern. */
export async function getSkuSettings() {
  return prisma.catalogSetting.upsert({ where: { id: SINGLETON }, update: {}, create: { id: SINGLETON } });
}

const SKU_HISTORY_FIELDS = ["skuPrefix", "skuPattern"] as const;

/** Saves the pattern and records what changed in the settings history (ERP OS W2), in one transaction. */
export async function updateSkuSettings(input: SkuSettingsInput, actor: { adminId: string | null; restoredFromId?: string | null } = { adminId: null }) {
  return prisma.$transaction(async (tx) => {
    await tx.catalogSetting.createMany({ data: [{ id: SINGLETON }], skipDuplicates: true });
    const before = await tx.catalogSetting.findUniqueOrThrow({ where: { id: SINGLETON } });
    const after = await tx.catalogSetting.update({ where: { id: SINGLETON }, data: input });
    await recordConfigRevision(tx, {
      scope: "catalog-settings",
      changes: diffConfig(before as unknown as Record<string, unknown>, after as unknown as Record<string, unknown>, SKU_HISTORY_FIELDS),
      adminId: actor.adminId,
      restoredFromId: actor.restoredFromId ?? null,
    });
    return after;
  });
}

/** Puts back what one SKU-settings change replaced, through the normal save and its checks. SKUs already given out
 * never change; only new ones follow the pattern. */
export async function restoreSkuSettingsRevision(revisionId: string, adminId: string | null) {
  const revision = await getConfigRevision(revisionId);
  if (!revision || revision.scope !== "catalog-settings") throw AppError.notFound("Change not found");
  const current = await getSkuSettings();
  const parsed = skuSettingsSchema.safeParse({
    skuPrefix: current.skuPrefix,
    skuPattern: current.skuPattern,
    ...Object.fromEntries(revision.changes.map((c) => [c.field, c.before])),
  });
  if (!parsed.success) throw new AppError(409, "Those values can't be put back as they are now", { code: "RESTORE_INVALID" });
  return updateSkuSettings(parsed.data, { adminId, restoredFromId: revisionId });
}

/** Takes the next number for a scope. The upsert is a single atomic statement per attempt, so two admins generating
 * at once can never be handed the same number; the rare race on *creating* the counter row is retried. */
async function nextSequence(scope: string): Promise<number> {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const row = await prisma.skuCounter.upsert({
        where: { scope },
        create: { scope, next: 2 },
        update: { next: { increment: 1 } },
      });
      return row.next - 1;
    } catch (err) {
      if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")) throw err;
    }
  }
  throw AppError.conflict("Couldn't reserve a SKU number — try again");
}

export interface SkuRequest {
  typeId: string;
  color?: string | null;
  size?: string | null;
  /** SKUs already chosen in the form (not saved yet), so two new variants can't collide with each other. */
  taken?: string[];
}

/** Generates a SKU from the configured pattern that is unique in the database and among `taken`.
 * Numbers are never reused, even if the admin discards the SKU — a gap is harmless, a duplicate is not. */
export async function generateSku(input: SkuRequest): Promise<string> {
  const [settings, type] = await Promise.all([
    getSkuSettings(),
    prisma.productTypeDef.findUnique({ where: { id: input.typeId }, select: { name: true, skuCode: true } }),
  ]);
  if (!type) throw AppError.badRequest("Product type does not exist");
  const typeCode = sanitizeSkuPart(type.skuCode) || defaultTypeCode(type.name);
  const taken = new Set((input.taken ?? []).map((s) => s.toUpperCase()));

  for (let attempt = 0; attempt < 25; attempt++) {
    const seq = await nextSequence(typeCode);
    const sku = renderSkuPattern(settings.skuPattern, { prefix: settings.skuPrefix, typeCode, color: input.color, size: input.size, seq });
    if (taken.has(sku.toUpperCase())) continue;
    if (!(await prisma.productVariant.findUnique({ where: { sku }, select: { id: true } }))) return sku;
  }
  throw AppError.conflict("Couldn't find a free SKU — check the pattern includes {SEQ}");
}
