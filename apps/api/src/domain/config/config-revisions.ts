import { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";

/**
 * Configuration change history (docs/modules/configuration/ARCHITECTURE.md).
 *
 * Every save of a setting writes one ConfigRevision holding only the fields that changed, each with its value before and
 * after. The history is append-only: putting an old value back is itself a new revision that names the one it undid, so
 * nothing anyone saw is ever rewritten (D28 keeps audit rows forever; this follows it).
 */

/**
 * store-settings: the StoreSetting singleton (+ TaxSetting.shippingTaxable). sms-settings: the SmsNotificationSetting
 * singleton. catalog-settings: the CatalogSetting singleton (SKU prefix and pattern). shipping-zones / automation-rules:
 * one entity per row (entityId = the row's id). reason-lists: one per list (entityId = the list's key). Finance business settings are not here: the finance audit log (D28) keeps
 * their before/after, shown in Money › Activity.
 */
export const CONFIG_SCOPES = ["store-settings", "shipping-zones", "sms-settings", "automation-rules", "catalog-settings", "approval-policy", "reason-lists", "own-tags", "own-fields"] as const;
const SINGLETON_SCOPES: ReadonlySet<string> = new Set(["store-settings", "sms-settings", "catalog-settings", "approval-policy"]);
export type ConfigScope = (typeof CONFIG_SCOPES)[number];

export type ConfigValue = string | number | boolean | null | ConfigValue[] | { [key: string]: ConfigValue };

export interface ConfigChange {
  field: string;
  before: ConfigValue;
  after: ConfigValue;
}

/** A stored value as plain JSON: Decimal → number, Date → ISO string, undefined → null. */
export function toConfigValue(value: unknown): ConfigValue {
  if (value === undefined || value === null) return null;
  if (value instanceof Prisma.Decimal) return value.toNumber();
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (Array.isArray(value)) return value.map(toConfigValue);
  if (typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, toConfigValue(v)]));
  }
  return String(value);
}

function sameValue(a: ConfigValue, b: ConfigValue): boolean {
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) < 1e-9;
  return JSON.stringify(a) === JSON.stringify(b);
}

/** The fields among `fields` whose value differs between the two snapshots, in the order given. Pure. */
export function diffConfig(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  fields: readonly string[],
): ConfigChange[] {
  const changes: ConfigChange[] = [];
  for (const field of fields) {
    const b = toConfigValue(before[field]);
    const a = toConfigValue(after[field]);
    if (!sameValue(a, b)) changes.push({ field, before: b, after: a });
  }
  return changes;
}

/** Writes the revision in the caller's transaction; nothing when nothing changed. Returns the new row's id. */
export async function recordConfigRevision(
  tx: Prisma.TransactionClient,
  input: { scope: ConfigScope; entityId?: string; changes: ConfigChange[]; adminId: string | null; restoredFromId?: string | null },
): Promise<string | null> {
  if (input.changes.length === 0) return null;
  const row = await tx.configRevision.create({
    data: {
      scope: input.scope,
      entityId: input.entityId ?? "singleton",
      changes: input.changes as unknown as Prisma.InputJsonValue,
      adminId: input.adminId,
      restoredFromId: input.restoredFromId ?? null,
    },
    select: { id: true },
  });
  return row.id;
}

export interface ConfigRevisionView {
  id: string;
  scope: string;
  entityId: string;
  changes: ConfigChange[];
  adminId: string | null;
  adminName: string | null;
  restoredFromId: string | null;
  createdAt: string;
}

/** Newest first, `limit` at a time; `before` is the id of the last row of the previous page. */
export async function listConfigRevisions(
  scope: ConfigScope,
  opts: { limit?: number; before?: string | null; entityId?: string } = {},
): Promise<{ items: ConfigRevisionView[]; nextCursor: string | null }> {
  const limit = Math.min(Math.max(opts.limit ?? 30, 1), 100);
  const rows = await prisma.configRevision.findMany({
    // A singleton scope has one entity; a per-row scope (zones) lists every row's changes unless one is asked for.
    where: { scope, ...(opts.entityId !== undefined ? { entityId: opts.entityId } : SINGLETON_SCOPES.has(scope) ? { entityId: "singleton" } : {}) },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    ...(opts.before ? { cursor: { id: opts.before }, skip: 1 } : {}),
    include: { admin: { select: { name: true } } },
  });
  const page = rows.slice(0, limit);
  return {
    items: page.map((r) => ({
      id: r.id,
      scope: r.scope,
      entityId: r.entityId,
      changes: r.changes as unknown as ConfigChange[],
      adminId: r.adminId,
      adminName: r.admin?.name ?? null,
      restoredFromId: r.restoredFromId,
      createdAt: r.createdAt.toISOString(),
    })),
    nextCursor: rows.length > limit ? (page[page.length - 1]?.id ?? null) : null,
  };
}

export async function getConfigRevision(id: string) {
  const row = await prisma.configRevision.findUnique({ where: { id } });
  if (!row) return null;
  return { ...row, changes: row.changes as unknown as ConfigChange[] };
}
