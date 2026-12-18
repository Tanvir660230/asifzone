import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// Central UI programme (2026-12-17): after an action, the lists and counts that show its result must refresh. A refresh
// is `invalidateQueries({ queryKey: ["root", …] })`; if no query is keyed under that root, nothing refreshes and the page
// keeps showing the old figure until a reload. This test reads every literal refresh in the web app and checks that some
// query (or a key factory in lib/api) uses its root.

const ROOT = join(import.meta.dirname, "..", "..");
const DIRS = ["app", "components", "lib", "hooks"];

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path));
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(path);
  }
  return out;
}

const REFRESH = /(?:invalidateQueries|refetchQueries|removeQueries|resetQueries)\(\s*\{\s*queryKey:\s*\[\s*"([^"]+)"/g;
const NOT_A_QUERY_LINE = /Queries\(|QueryData\(|QueriesData\(/;

describe("query refreshes", () => {
  const used = new Set<string>();
  const refreshes: { where: string; root: string }[] = [];
  for (const dir of DIRS) {
    for (const file of sourceFiles(join(ROOT, dir))) {
      const text = readFileSync(file, "utf8");
      const rel = relative(ROOT, file).replace(/\\/g, "/");
      text.split("\n").forEach((line, i) => {
        for (const m of line.matchAll(REFRESH)) refreshes.push({ where: `${rel}:${i + 1}`, root: m[1]! });
        if (NOT_A_QUERY_LINE.test(line)) return;
        for (const m of line.matchAll(/queryKey:\s*\[\s*"([^"]+)"/g)) used.add(m[1]!);
        // key factories and key constants: `list: (…) => ["orders", …]`, `const FOO_KEY = ["foo"]`
        for (const m of line.matchAll(/^\s*(?:export\s+)?(?:const\s+)?\w+\s*[:=]\s*(?:\([^)]*\)\s*(?::\s*[^=]+)?=>\s*)?\[\s*"([^"]+)"/g)) used.add(m[1]!);
      });
    }
  }

  it("every literal refresh names a key some query uses", () => {
    expect(refreshes.length).toBeGreaterThan(100);
    const dead = refreshes.filter((r) => !used.has(r.root)).map((r) => `${r.where} refreshes "${r.root}", which no query uses`);
    expect(dead).toEqual([]);
  });
});
