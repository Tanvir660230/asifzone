import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { colors } from "@clothing-brand/ui-tokens";

// Central UI programme (2026-12-17): Tailwind silently drops a class whose colour step is not in the palette
// (`border-warning-300` drew no border at all). Every status-colour class in the web app must name a step or a role
// that packages/ui-tokens defines.

const ROOT = join(import.meta.dirname, "..", "..");
const DIRS = ["app", "components", "lib"];
const TONES = ["danger", "warning", "success", "info"] as const;

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path));
    else if (/\.(tsx?|css)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(path);
  }
  return out;
}

describe("status colour classes", () => {
  it("only use steps and roles the palette defines", () => {
    const palette = colors as unknown as Record<string, Record<string, string>>;
    const known = new Set(TONES.flatMap((tone) => Object.keys(palette[tone] ?? {}).map((step) => `${tone}-${step}`)));
    const use = new RegExp(`(?<![\\w-])(?:text|bg|border|ring|fill|stroke|divide|from|to|via|outline|decoration)-((?:${TONES.join("|")})-[a-z0-9]+)(?![\\w-])`, "g");
    const bad: string[] = [];
    for (const dir of DIRS) {
      for (const file of sourceFiles(join(ROOT, dir))) {
        for (const m of readFileSync(file, "utf8").matchAll(use)) {
          if (!known.has(m[1]!)) bad.push(`${relative(ROOT, file)}: ${m[0]}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });
});
