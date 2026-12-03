import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { ZXING_WASM_URL, ZXING_WASM_VERSION } from "./detector";

const require = createRequire(import.meta.url);

/** A package's own folder (its exports may not list package.json; dist/ folders carry a nameless one). */
function packageDir(entry: string, name: string): string {
  let dir = dirname(entry);
  while (!(existsSync(join(dir, "package.json")) && JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).name === name)) {
    if (dirname(dir) === dir) throw new Error(`${name} not found`);
    dir = dirname(dir);
  }
  return dir;
}

describe("the iPhone barcode reader's WebAssembly", () => {
  it("is served by this site, at the version the barcode-detector package loads", () => {
    // zxing-wasm as barcode-detector resolves it (a pnpm dependency of a dependency).
    const pkgDir = packageDir(require.resolve("barcode-detector"), "barcode-detector");
    const zxingDir = packageDir(require.resolve("zxing-wasm/reader", { paths: [pkgDir] }), "zxing-wasm");
    const zxingPkg = JSON.parse(readFileSync(join(zxingDir, "package.json"), "utf8")) as { version: string };
    expect(ZXING_WASM_VERSION).toBe(zxingPkg.version);
    expect(existsSync(join(import.meta.dirname, "../../public", ZXING_WASM_URL))).toBe(true);
  });
});
