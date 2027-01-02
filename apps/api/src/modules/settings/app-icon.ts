import path from "node:path";
import fs from "node:fs/promises";
import sharp from "sharp";
import { mediaStorageKey } from "@clothing-brand/shared";
import { env } from "../../config/env";

/**
 * The store's icon as phones want it, made from the one favicon the owner uploads (Settings › Store & branding).
 *
 *   touch     iPhone home screen: no see-through corners (iOS paints them black), 180px
 *   any       the icon as uploaded, at its true size
 *   maskable  Android home screen: fills the whole square, with the mark inside the circle Android may cut it to
 */
export const APP_ICONS = {
  "touch-180.png": { kind: "touch", size: 180 },
  "any-192.png": { kind: "any", size: 192 },
  "maskable-192.png": { kind: "maskable", size: 192 },
  "maskable-512.png": { kind: "maskable", size: 512 },
} as const;
export type AppIconName = keyof typeof APP_ICONS;

export const isAppIconName = (name: string): name is AppIconName => Object.hasOwn(APP_ICONS, name);

/** Android keeps a circle of 40% radius whatever shape the phone uses. */
const SAFE_RADIUS = 0.4;
/** How far a colour may be from the tile's (0-255 per channel) and still count as the tile. */
const SAME_COLOUR = 24;

export async function renderAppIcon(source: Buffer, name: AppIconName): Promise<Buffer> {
  const { kind, size } = APP_ICONS[name];
  const icon = sharp(source).resize({ width: size, height: size, fit: "cover" }).ensureAlpha();
  if (kind === "any") return icon.png().toBuffer();

  const { data } = await icon.raw().toBuffer({ resolveWithObject: true });
  const at = (x: number, y: number) => (y * size + x) * 4;
  // The tile's colour, read at the middle of the top edge: rounded corners are see-through, that spot is not. An icon
  // with no tile (a bare mark on nothing) gets white.
  const edge = at(size >> 1, Math.round(size * 0.02));
  const background = data[edge + 3]! > 200 ? { r: data[edge]!, g: data[edge + 1]!, b: data[edge + 2]! } : { r: 255, g: 255, b: 255 };
  const flat = await sharp(data, { raw: { width: size, height: size, channels: 4 } }).flatten({ background }).png().toBuffer();
  if (kind === "touch") return flat;

  // How far the mark reaches from the centre; it is made smaller only when that is outside the safe circle.
  let reach = 0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = at(x, y);
      if (data[i + 3]! < 128) continue;
      const differs = Math.abs(data[i]! - background.r) > SAME_COLOUR || Math.abs(data[i + 1]! - background.g) > SAME_COLOUR || Math.abs(data[i + 2]! - background.b) > SAME_COLOUR;
      if (differs) reach = Math.max(reach, Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2));
    }
  }
  const scale = reach > 0 ? Math.min(1, (SAFE_RADIUS * size) / reach) : 1;
  if (scale === 1) return flat;
  const inner = Math.max(1, Math.floor(size * scale));
  const mark = await sharp(flat).resize(inner, inner).toBuffer();
  return sharp({ create: { width: size, height: size, channels: 3, background } }).composite([{ input: mark, gravity: "centre" }]).png().toBuffer();
}

/** The uploaded favicon's bytes, or null when there is none of ours on disk. */
export async function readStoredFavicon(faviconUrl: string | null): Promise<Buffer | null> {
  const key = mediaStorageKey(faviconUrl);
  if (!key) return null;
  const root = path.resolve(process.cwd(), env.uploadsDir);
  const file = path.resolve(root, key);
  if (!file.startsWith(root + path.sep)) return null;
  return fs.readFile(file).catch(() => null);
}

// A handful of small files per favicon; a new favicon starts again.
let cache: { source: string; icons: Map<AppIconName, Buffer> } | null = null;

export async function getAppIcon(faviconUrl: string | null, name: AppIconName): Promise<Buffer | null> {
  if (!faviconUrl) return null;
  if (cache?.source !== faviconUrl) cache = { source: faviconUrl, icons: new Map() };
  const { icons } = cache;
  const made = icons.get(name);
  if (made) return made;
  const source = await readStoredFavicon(faviconUrl);
  if (!source) return null;
  const icon = await renderAppIcon(source, name);
  icons.set(name, icon);
  return icon;
}
