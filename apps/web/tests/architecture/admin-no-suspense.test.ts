import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// The console restores what an admin last saw in an effect right after its first render (lib/admin/query-persist.ts), so a
// page has to hydrate in that same first pass. A <Suspense> boundary (or a loading.tsx) around a page makes it hydrate a
// moment later, after the restore, and it then draws numbers the server never sent: React #418 on phones (Calls page,
// 2026-12-24 audit; ERP v2 2026-12-16). The admin layout is dynamic, so useSearchParams needs no boundary either.

const SHELL = join(import.meta.dirname, "..", "..", "app", "admin", "(shell)");

function pages(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return pages(path);
    return /^(page|layout|loading)\.tsx$/.test(name) ? [path] : [];
  });
}

describe("admin pages hydrate in the first pass", () => {
  it("no admin page, layout or loading file adds a Suspense boundary", () => {
    const offenders = pages(SHELL)
      .filter((file) => file.endsWith("loading.tsx") || /<Suspense\b/.test(readFileSync(file, "utf8")))
      .map((file) => relative(SHELL, file).replace(/\\/g, "/"));
    expect(offenders, "drop the boundary: render the page component directly").toEqual([]);
  });
});
