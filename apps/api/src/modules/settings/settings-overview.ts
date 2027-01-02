import { Prisma } from "@prisma/client";
import { updateSettingsSchema, type SettingsOverview } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { CONFIG_SCOPES, toConfigValue, type ConfigValue } from "../../domain/config/config-revisions";

/** What each setting the save accepts starts as: the column's own default, so this can't drift from what a new store gets. */
export function originalSettings(): Record<string, ConfigValue> {
  const columns = (model: string) => Prisma.dmmf.datamodel.models.find((m) => m.name === model)!.fields;
  const byName = new Map([...columns("TaxSetting").filter((f) => f.name === "shippingTaxable"), ...columns("StoreSetting")].map((f) => [f.name, f]));
  return Object.fromEntries(
    Object.keys(updateSettingsSchema.innerType().shape).flatMap((name) => {
      const column = byName.get(name);
      if (!column) return [];
      const start = column.default;
      if (start === undefined) return [[name, null]];
      return [[name, column.type === "Json" ? (JSON.parse(String(start)) as ConfigValue) : column.type === "Decimal" ? Number(start) : toConfigValue(start)]];
    }),
  );
}

/** Settings › All rules (docs/ALL_RULES.md): what every setting started as, and who changed it last. The values now come from the settings themselves. */
export async function settingsOverview(): Promise<SettingsOverview> {
  const [fields, places] = await Promise.all([
    prisma.$queryRaw<Array<{ key: string; by: string | null; at: Date }>>`
      SELECT DISTINCT ON (c->>'field') c->>'field' AS key, a."name" AS by, r."createdAt" AS at
      FROM "ConfigRevision" r CROSS JOIN LATERAL jsonb_array_elements(r."changes") c LEFT JOIN "AdminUser" a ON a."id" = r."adminId"
      WHERE r."scope" = 'store-settings' ORDER BY c->>'field', r."createdAt" DESC, r."id" DESC`,
    prisma.$queryRaw<Array<{ key: string; by: string | null; at: Date }>>`
      SELECT DISTINCT ON (r."scope") r."scope" AS key, a."name" AS by, r."createdAt" AS at
      FROM "ConfigRevision" r LEFT JOIN "AdminUser" a ON a."id" = r."adminId"
      WHERE r."scope" = ANY(${CONFIG_SCOPES.filter((s) => s !== "store-settings")}) ORDER BY r."scope", r."createdAt" DESC, r."id" DESC`,
  ]);
  const byKey = (rows: typeof fields) => Object.fromEntries(rows.map((r) => [r.key, { by: r.by, at: r.at.toISOString() }]));
  return { originals: originalSettings(), lastChange: byKey(fields), places: byKey(places) };
}
