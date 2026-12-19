import { updateSmsSettingsSchema, type UpdateSmsSettingsInput } from "@clothing-brand/shared";
import { AppError } from "../../lib/app-error";
import { diffConfig, getConfigRevision, recordConfigRevision } from "../../domain/config/config-revisions";
import { prisma } from "../../config/prisma";
import { cacheDel, cacheGet, cacheSet } from "../../config/redis";

const CACHE_KEY = "sms-settings:singleton";
const CACHE_TTL_SECONDS = 300;
const SINGLETON_ID = "singleton";

/** Lazily creates the one settings row on first read — no seed step required for a fresh database. */
export async function getSmsSettings() {
  const cached = await cacheGet<Awaited<ReturnType<typeof fetchOrCreate>>>(CACHE_KEY);
  if (cached) return cached;

  const settings = await fetchOrCreate();
  await cacheSet(CACHE_KEY, settings, CACHE_TTL_SECONDS);
  return settings;
}

async function fetchOrCreate() {
  const existing = await prisma.smsNotificationSetting.findUnique({ where: { id: SINGLETON_ID } });
  if (existing) return existing;
  // ON CONFLICT DO NOTHING, like the store settings: concurrent first reads never fail on the primary key.
  await prisma.smsNotificationSetting.createMany({ data: [{ id: SINGLETON_ID }], skipDuplicates: true });
  return prisma.smsNotificationSetting.findUniqueOrThrow({ where: { id: SINGLETON_ID } });
}

/** Every field the owner edits here is tracked in the change history (ERP OS W2); nothing on this row is secret. */
const HISTORY_FIELDS = Object.keys(updateSmsSettingsSchema.shape);

export async function updateSmsSettings(input: UpdateSmsSettingsInput, actor: { adminId: string | null; restoredFromId?: string | null } = { adminId: null }) {
  const settings = await prisma.$transaction(async (tx) => {
    const before = await tx.smsNotificationSetting.findUnique({ where: { id: SINGLETON_ID } });
    // upsert, not update — on a fresh database the singleton row may not exist yet if this is the
    // very first call (e.g. PATCH before any GET), and a plain update() would 404 instead of applying.
    const after = await tx.smsNotificationSetting.upsert({
      where: { id: SINGLETON_ID },
      create: { id: SINGLETON_ID, ...input },
      update: input,
    });
    // A first save on a fresh row compares with the defaults the row was created with.
    const base = before ?? { ...after, ...Object.fromEntries(Object.keys(input).map((k) => [k, undefined])) };
    await recordConfigRevision(tx, { scope: "sms-settings", changes: diffConfig(base as Record<string, unknown>, after as unknown as Record<string, unknown>, HISTORY_FIELDS), adminId: actor.adminId, restoredFromId: actor.restoredFromId ?? null });
    return after;
  });
  await cacheDel(CACHE_KEY);
  return settings;
}

/** Puts back what one saved SMS change replaced, through the normal save (same checks); the put-back is a new change. */
export async function restoreSmsSettingsRevision(revisionId: string, adminId: string | null) {
  const revision = await getConfigRevision(revisionId);
  if (!revision || revision.scope !== "sms-settings") throw AppError.notFound("Change not found");
  const parsed = updateSmsSettingsSchema.safeParse(Object.fromEntries(revision.changes.map((c) => [c.field, c.before])));
  if (!parsed.success) throw new AppError(409, "Those values can't be put back as they are now", { code: "RESTORE_INVALID" });
  return updateSmsSettings(parsed.data, { adminId, restoredFromId: revisionId });
}
