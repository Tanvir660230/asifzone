import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// Premium UI programme (docs/superpowers/plans/2026-11-12-erp-premium-ui.md, Phase 7): the admin's look lives in the
// tokens, the globals.css recipes and the primitives. Three habits pull it apart again — a hand-picked font size
// (`text-[11px]`), shouting labels (`uppercase`) and a raw colour (`bg-[#f5f5f7]`). Hundreds of old uses remain and are
// cleared page by page, so this is a ratchet: each file may keep at most the count in the baseline below, a file not in
// the baseline may have none, and when a file improves the baseline must be lowered with it so it can't creep back.
//
// Lowered the baseline after cleaning files? Regenerate it: UPDATE_STYLE_BASELINE=1 pnpm --filter web test admin-style
// (never to raise a count — use a token, a recipe or a primitive instead).

const ROOT = join(import.meta.dirname, "..", "..");
const DIRS = ["app/admin", "components/admin"];
const BASELINE_FILE = join(import.meta.dirname, "admin-style-baseline.json");

const RULES = {
  fontSize: { re: /\btext-\[\d+(?:\.\d+)?(?:px|rem)\]/g, fix: "use the type scale (text-xs, text-sm, text-caption …)" },
  uppercase: { re: /\buppercase\b/g, fix: "labels are sentence case; drop `uppercase tracking-*`" },
  rawColour: { re: /-\[#[0-9a-fA-F]{3,8}\]/g, fix: "use a colour token (bg-surface, text-fg-muted …)" },
  // Alignment pass (2026-12-04): every page starts at the shell's left edge under its title, so a page column is never
  // centred on its own, and the way back is the breadcrumb / phone navigation bar, not a "Back to …" link on the page.
  centredColumn: {
    re: /className="[^"]*\b(?:mx-auto\b[^"]*\bmax-w-|max-w-[^\s"]+[^"]*\bmx-auto\b)/g,
    fix: "page columns sit on the shell's left edge; drop `mx-auto` (the shell sets the width)",
  },
  backLink: { re: /<BackLink\b/g, fix: "the breadcrumb and the phone navigation bar lead back; pass `back` to RecordPage instead" },
  // Central UI programme (2026-12-17): colours by role, boxes by recipe, numbers in one locale.
  paletteGrey: {
    re: /\b(?:text|bg|border|ring|divide|fill|stroke|outline)-(?:ink|cream|brass)-\d{2,3}\b/g,
    fix: "use a role: text-fg / text-fg-muted / text-fg-subtle, bg-surface / bg-surface-muted / bg-surface-hover, border-line*",
  },
  statusStep: {
    re: /\b(?:text|bg|border|ring|divide|fill|stroke)-(?:danger|warning|success|info)-(?:50|200|500|600|700|800|900)\b/g,
    fix: "use the status roles: text-danger-fg, bg-danger-soft, border-danger-line, bg-danger-solid (same for warning, success, info)",
  },
  handCard: {
    re: /className="[^"]*\brounded-(?:lg|xl|2xl)\b[^"]*\bborder\b[^"]*\bborder-line(?:-subtle)?\b[^"]*"/g,
    fix: "a box is ui-card (a white card) or ui-inset (a box inside a card), or <Card>",
  },
  localeLess: {
    re: /\.toLocale(?:Date|Time)?String\((?:\)|undefined\b)/g,
    fix: "pass DISPLAY_LOCALE (@clothing-brand/shared) so a phone in another language shows the same digits",
  },
} as const;
type Rule = keyof typeof RULES;
type Counts = Partial<Record<Rule, number>>;

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path));
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(path);
  }
  return out;
}

function scan(): Record<string, Counts> {
  const result: Record<string, Counts> = {};
  for (const dir of DIRS) {
    for (const file of sourceFiles(join(ROOT, dir))) {
      const text = readFileSync(file, "utf8");
      const counts: Counts = {};
      for (const rule of Object.keys(RULES) as Rule[]) {
        const n = text.match(RULES[rule].re)?.length ?? 0;
        if (n) counts[rule] = n;
      }
      if (Object.keys(counts).length) result[relative(ROOT, file).replace(/\\/g, "/")] = counts;
    }
  }
  return Object.fromEntries(Object.entries(result).sort(([a], [b]) => a.localeCompare(b)));
}

describe("admin style drift (ratchet)", () => {
  const current = scan();

  if (process.env.UPDATE_STYLE_BASELINE) {
    writeFileSync(BASELINE_FILE, `${JSON.stringify(current, null, 2)}\n`);
  }
  const baseline = JSON.parse(readFileSync(BASELINE_FILE, "utf8")) as Record<string, Counts>;

  it("no admin file gains hand-picked font sizes, capitals, raw colours, palette greys, status steps, hand-made cards, locale-less numbers, centred columns or back links", () => {
    const grew: string[] = [];
    for (const [file, counts] of Object.entries(current)) {
      for (const rule of Object.keys(counts) as Rule[]) {
        const allowed = baseline[file]?.[rule] ?? 0;
        if ((counts[rule] ?? 0) > allowed) grew.push(`${file}: ${rule} ${counts[rule]} > ${allowed} — ${RULES[rule].fix}`);
      }
    }
    expect(grew).toEqual([]);
  });

  it("the baseline follows every improvement down", () => {
    const stale: string[] = [];
    for (const [file, counts] of Object.entries(baseline)) {
      for (const rule of Object.keys(counts) as Rule[]) {
        const now = current[file]?.[rule] ?? 0;
        if (now < (counts[rule] ?? 0)) stale.push(`${file}: ${rule} baseline ${counts[rule]}, now ${now}`);
      }
    }
    expect(stale, "lower the baseline: UPDATE_STYLE_BASELINE=1 pnpm --filter web test admin-style").toEqual([]);
  });
});
