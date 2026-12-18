import { prisma } from "../../config/prisma";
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
}

export async function storeCapabilities(): Promise<StoreCapabilities> {
  const [setting, material, fillToOrder, recipe, run] = await Promise.all([
    getSettings(),
    prisma.product.findFirst({ where: { kind: "MATERIAL", deletedAt: null }, select: { id: true } }),
    prisma.product.findFirst({ where: { fillToOrder: true, deletedAt: null }, select: { id: true } }),
    prisma.billOfMaterials.findFirst({ select: { id: true } }),
    prisma.productionOrder.findFirst({ select: { id: true } }),
  ]);
  return { production: Boolean(setting?.productionEnabled || material || fillToOrder || recipe || run) };
}
