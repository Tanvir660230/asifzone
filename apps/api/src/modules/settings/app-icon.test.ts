import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { isAppIconName, readStoredFavicon, renderAppIcon } from "./app-icon";

const GREEN = { r: 61, g: 74, b: 47 };
/** A rounded green tile with a white mark of the given size, as a store's favicon usually is. */
const tile = (mark: number) =>
  sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" rx="110" fill="rgb(61,74,47)"/><rect x="${(512 - mark) / 2}" y="${(512 - mark) / 2}" width="${mark}" height="${mark}" fill="#fff"/></svg>`,
    ),
  )
    .png()
    .toBuffer();

async function pixels(png: Buffer) {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const at = (x: number, y: number) => {
    const i = (y * info.width + x) * 4;
    return { r: data[i]!, g: data[i + 1]!, b: data[i + 2]!, a: data[i + 3]! };
  };
  return { info, at };
}

describe("app icons", () => {
  it("fills the see-through corners of the iPhone icon with the tile's own colour", async () => {
    const { info, at } = await pixels(await renderAppIcon(await tile(200), "touch-180.png"));
    expect([info.width, info.height]).toEqual([180, 180]);
    expect(at(0, 0)).toEqual({ ...GREEN, a: 255 });
  });

  it("keeps the uploaded look, corners included, for the plain icon", async () => {
    const { info, at } = await pixels(await renderAppIcon(await tile(200), "any-192.png"));
    expect(info.width).toBe(192);
    expect(at(0, 0).a).toBe(0);
  });

  it("leaves a mark that already fits Android's circle at its size", async () => {
    const { at } = await pixels(await renderAppIcon(await tile(260), "maskable-512.png"));
    expect(at(0, 0)).toEqual({ ...GREEN, a: 255 });
    expect(at(256 - 126, 256).r).toBe(255);
  });

  it("makes a mark that would be cut smaller, until its corners are inside the circle", async () => {
    const { info, at } = await pixels(await renderAppIcon(await tile(440), "maskable-512.png"));
    expect(info.width).toBe(512);
    for (let y = 0; y < 512; y += 4) {
      for (let x = 0; x < 512; x += 4) {
        if (at(x, y).r > 200) expect(Math.hypot(x - 256, y - 256)).toBeLessThanOrEqual(0.4 * 512 + 3);
      }
    }
    expect(at(256, 256).r).toBe(255);
  });

  it("puts a mark without a tile on white", async () => {
    const bare = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><circle cx="256" cy="256" r="120" fill="#123"/></svg>`)).png().toBuffer();
    expect((await pixels(await renderAppIcon(bare, "touch-180.png"))).at(0, 0)).toEqual({ r: 255, g: 255, b: 255, a: 255 });
  });

  it("knows its own names only, and never reads outside the uploads folder", async () => {
    expect(isAppIconName("touch-180.png")).toBe(true);
    expect(isAppIconName("toString")).toBe(false);
    expect(await readStoredFavicon("/uploads/../package.json")).toBeNull();
    expect(await readStoredFavicon("https://elsewhere.example/icon.png")).toBeNull();
  });
});
