import {
  PRINT_DEVICE_LIMIT,
  PRINT_RECENT_LIMIT,
  sanitizePrintPrefs,
  type PrintPrefs,
  type PrintPrefsView,
  type PrintSurface,
} from "@clothing-brand/shared";
import type { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { SINGLETON_ID, invalidateSettingsCache } from "../settings/settings.service";

/**
 * Print settings that follow the person who prints (docs/superpowers/plans/2026-12-11-print-settings-sync.md).
 * Stored per admin in AdminUser.printPreferences as { [surface]: { last, devices: { [key]: { prefs, at } }, recent } }
 * and per shop in StoreSetting.printDefaults as { [surface]: prefs }. Every read is re-checked field by field, so a
 * value an older page version stored (or a template since removed) falls back alone.
 */

interface SurfaceEntry {
  last?: unknown;
  devices?: Record<string, { prefs?: unknown; at?: string }>;
  recent?: unknown[];
}

type JsonObject = Record<string, unknown>;

const asObject = (v: unknown): JsonObject => (v && typeof v === "object" && !Array.isArray(v) ? (v as JsonObject) : {});
const isEmpty = (o: object) => Object.keys(o).length === 0;
/** Same setup regardless of key order. */
const sameSetup = (x: object, y: object) => {
  const kx = Object.keys(x).sort();
  return kx.length === Object.keys(y).length && kx.every((k) => (x as JsonObject)[k] === (y as JsonObject)[k]);
};

async function readAdmin(adminId: string): Promise<JsonObject> {
  const row = await prisma.adminUser.findUnique({ where: { id: adminId }, select: { printPreferences: true } });
  return asObject(row?.printPreferences);
}

async function readStoreDefaults(): Promise<JsonObject> {
  const row = await prisma.storeSetting.findUnique({ where: { id: SINGLETON_ID }, select: { printDefaults: true } });
  return asObject(row?.printDefaults);
}

function entryOf(all: JsonObject, surface: PrintSurface): SurfaceEntry {
  const e = asObject(all[surface]);
  return { last: e.last, devices: asObject(e.devices) as SurfaceEntry["devices"], recent: Array.isArray(e.recent) ? e.recent : [] };
}

function view<S extends PrintSurface>(surface: S, entry: SurfaceEntry, storeRaw: unknown, device?: string): PrintPrefsView<S> {
  const storeDefault = sanitizePrintPrefs(surface, storeRaw);
  const recent = (entry.recent ?? []).map((r) => sanitizePrintPrefs(surface, r)).filter((r) => !isEmpty(r));
  const base = { recent, storeDefault: isEmpty(storeDefault) ? null : storeDefault };

  const onDevice = device ? sanitizePrintPrefs(surface, entry.devices?.[device]?.prefs) : ({} as PrintPrefs<S>);
  if (!isEmpty(onDevice)) return { prefs: onDevice, source: "device", ...base };
  const last = sanitizePrintPrefs(surface, entry.last);
  if (!isEmpty(last)) return { prefs: last, source: "account", ...base };
  if (base.storeDefault) return { prefs: base.storeDefault, source: "store", ...base };
  return { prefs: {} as PrintPrefs<S>, source: "none", ...base };
}

/** Changes one page's entry under a lock on the admin's row: a save and a "used" mark sent by the same print land at the
 * same moment, and each rewrites the whole JSON — without the lock the later write would put back what the earlier one
 * read before the other changed it. */
async function updateEntry(adminId: string, surface: PrintSurface, change: (entry: SurfaceEntry) => SurfaceEntry): Promise<SurfaceEntry> {
  return prisma.$transaction(async (tx) => {
    const [row] = await tx.$queryRaw<Array<{ printPreferences: unknown }>>`SELECT "printPreferences" FROM "AdminUser" WHERE id = ${adminId} FOR UPDATE`;
    const all = asObject(row?.printPreferences);
    const next = change(entryOf(all, surface));
    await tx.adminUser.update({ where: { id: adminId }, data: { printPreferences: { ...all, [surface]: next } as Prisma.InputJsonObject } });
    return next;
  });
}

/** What this page should open with for this admin on this device, plus their recent setups and the shop default. */
export async function getPrintPreferences<S extends PrintSurface>(adminId: string, surface: S, device?: string): Promise<PrintPrefsView<S>> {
  const [all, defaults] = await Promise.all([readAdmin(adminId), readStoreDefaults()]);
  return view(surface, entryOf(all, surface), defaults[surface], device);
}

/** The page's current settings on this device; they also become this admin's last settings anywhere. */
export async function savePrintPreferences<S extends PrintSurface>(adminId: string, surface: S, device: string, raw: unknown): Promise<PrintPrefsView<S>> {
  const prefs = sanitizePrintPrefs(surface, raw);
  const next = await updateEntry(adminId, surface, (entry) => {
    const devices = { ...entry.devices, [device]: { prefs, at: new Date().toISOString() } };
    // Keep the devices used most recently; an old phone or a cleared browser drops out on its own.
    const kept = Object.entries(devices)
      .sort(([, x], [, y]) => String(y.at ?? "").localeCompare(String(x.at ?? "")))
      .slice(0, PRINT_DEVICE_LIMIT);
    return { ...entry, last: prefs, devices: Object.fromEntries(kept) };
  });
  return view(surface, next, (await readStoreDefaults())[surface], device);
}

/** A print started with these settings: they go to the front of this admin's recent setups. */
export async function markPrintPreferencesUsed<S extends PrintSurface>(adminId: string, surface: S, raw: unknown): Promise<PrintPrefsView<S>> {
  const prefs = sanitizePrintPrefs(surface, raw);
  const next = await updateEntry(adminId, surface, (entry) => {
    const older = (entry.recent ?? []).map((r) => sanitizePrintPrefs(surface, r)).filter((r) => !isEmpty(r) && !sameSetup(r, prefs));
    return { ...entry, recent: isEmpty(prefs) ? older.slice(0, PRINT_RECENT_LIMIT) : [prefs, ...older].slice(0, PRINT_RECENT_LIMIT) };
  });
  return view(surface, next, (await readStoreDefaults())[surface]);
}

/** The shop's default for a page (settings.manage only — checked by the route). Empty settings clear it. */
export async function setStorePrintDefault<S extends PrintSurface>(surface: S, raw: unknown): Promise<{ storeDefault: PrintPrefs<S> | null }> {
  const prefs = sanitizePrintPrefs(surface, raw);
  const defaults = await readStoreDefaults();
  const next = { ...defaults, [surface]: prefs } as Prisma.InputJsonObject;
  await prisma.storeSetting.upsert({ where: { id: SINGLETON_ID }, create: { id: SINGLETON_ID, printDefaults: next }, update: { printDefaults: next } });
  await invalidateSettingsCache();
  return { storeDefault: isEmpty(prefs) ? null : prefs };
}
