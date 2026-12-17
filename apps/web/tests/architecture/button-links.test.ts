import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// Central UI programme (2026-12-17): a link drawn by hand to look like a button ends up a few pixels off the real
// buttons beside it (32 vs 34px in the inventory row). Links that look like buttons take `buttonVariants(...)` from
// components/ui/button. The two listed here are their own shapes on purpose (an icon-only circle, the live-visitors pill).

const ROOT = join(import.meta.dirname, "..", "..");
const DIRS = ["app/admin", "components/admin"];
const ALLOWED = new Set(["app/admin/(shell)/dashboard/page.tsx", "app/admin/(shell)/marketing/landing-pages/page.tsx"]);

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path));
    else if (/\.tsx$/.test(name)) out.push(path);
  }
  return out;
}

describe("links that look like buttons", () => {
  it("use buttonVariants, not a hand-made height and radius", () => {
    const hand = /<(?:Link|a)\b[^>]*?className="[^"]*\binline-flex\b[^"]*\bh-(?:7|8|9|10|11)\b[^"]*\brounded/gs;
    const bad: string[] = [];
    for (const dir of DIRS) {
      for (const file of sourceFiles(join(ROOT, dir))) {
        const rel = relative(ROOT, file).replace(/\\/g, "/");
        if (ALLOWED.has(rel)) continue;
        for (const m of readFileSync(file, "utf8").matchAll(hand)) bad.push(`${rel}: ${m[0].slice(0, 80)}…`);
      }
    }
    expect(bad).toEqual([]);
  });
});
