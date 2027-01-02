import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// One look for one job (owner, 2026-12-04): a button that narrows a list is FilterChip (components/admin/filters), and
// switching views in place is SegmentedControl. A pressed button dressed by hand as a filled pill is a seventh look.
const ROOT = join(import.meta.dirname, "..", "..");
/** Answers in a form, not filters: what is picked is saved or printed. */
const FORM_CHOICES = new Map([
  ["app/admin/(shell)/orders/product-labels/page.tsx", "the sticker size to print"],
  ["app/admin/(shell)/settings/delivery-zones/page.tsx", "the divisions in a zone"],
]);
const HAND_PILL = /<button\b(?:(?!<\/button>)[\s\S])*?aria-pressed(?:(?!<\/button>)[\s\S])*?rounded-full border(?:(?!<\/button>)[\s\S])*?bg-accent text-(?:accent-fg|white)/;

function pages(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? pages(path) : name === "page.tsx" ? [path] : [];
  });
}

describe("filters on admin pages", () => {
  it("are FilterChip, not pills made by hand", () => {
    const found = pages(join(ROOT, "app/admin"))
      .filter((f) => HAND_PILL.test(readFileSync(f, "utf8")))
      .map((f) => relative(ROOT, f).replaceAll("\\", "/"));
    expect(found.filter((f) => !FORM_CHOICES.has(f))).toEqual([]);
    // An exception that no longer needs to be one leaves the list.
    expect([...FORM_CHOICES.keys()].filter((f) => !found.includes(f))).toEqual([]);
  });
});
