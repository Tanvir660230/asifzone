import { prisma } from "../../config/prisma";
import { resolveFeatureFlags, type FeatureFlag } from "@clothing-brand/shared";
import { getSettings } from "../settings/settings.service";

/**
 * What this store actually does, read from its own data (owner decision Q-G, 27 Oct 2026): the admin shows Production only
 * when the admin has the permission AND the store has production — materials, a recipe, a production order or a
 * fill-to-order product. Data, not a store name, decides, so any store that starts making things gets the page and one
 * that never did (no recipes) doesn't. Visibility only: the manufacturing API enforces its own permissions either way,
 * and nothing is hidden from a store that has production records.
 *
 * ERP OS W1b: the owner can also turn Production on before there is any data (Settings › Orders & delivery), so a store
 * that is starting to make things can add its first material. The switch only adds; it never hides a store's records.
 */
export interface StoreCapabilities {
  production: boolean;
  /** ERP OS W3: the admin features switched on here (installation default, then the owner's choice in Settings). */
  features: FeatureFlag[];
}

/** The features switched on for this installation now. The API enforces these with requireFeature. */
export async function enabledFeatures(): Promise<ReadonlySet<FeatureFlag>> {
  const setting = await getSettings();
  return resolveFeatureFlags(process.env.ADMIN_FEATURES ?? "", (setting as { featureOverrides?: unknown }).featureOverrides);
}

export async function storeCapabilities(): Promise<StoreCapabilities> {
  const [setting, material, fillToOrder, recipe, run] = await Promise.all([
    getSettings(),
    prisma.product.findFirst({ where: { kind: "MATERIAL", deletedAt: null }, select: { id: true } }),
    prisma.product.findFirst({ where: { fillToOrder: true, deletedAt: null }, select: { id: true } }),
    prisma.billOfMaterials.findFirst({ select: { id: true } }),
    prisma.productionOrder.findFirst({ select: { id: true } }),
  ]);
  return {
    production: Boolean(setting?.productionEnabled || material || fillToOrder || recipe || run),
    features: [...resolveFeatureFlags(process.env.ADMIN_FEATURES ?? "", (setting as { featureOverrides?: unknown }).featureOverrides)],
  };
}
