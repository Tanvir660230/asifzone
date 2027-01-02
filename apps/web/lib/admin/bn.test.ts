import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ORDER_QUEUE_LABELS } from "@/components/admin/orders/order-filters";
import { STATUS_REGISTRY } from "@/lib/status";
import { BN } from "./bn";
import { NAV_DOMAINS, NAV_NODES } from "./navigation";

// docs/ADMIN_LANGUAGE.md: what must always be there in Bangla, and that the list doesn't fall behind the code.

const WEB = join(__dirname, "..", "..");
const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) && e.name !== "bn.ts" ? [join(dir, e.name)] : [],
  );
/** One spelling for what JSX wraps over lines or writes as an entity. */
const plain = (s: string) => s.replace(/\s+/g, " ").replace(/&apos;|&rsquo;|’/g, "'").replace(/&amp;/g, "&").replace(/&ldquo;/g, "“").replace(/&rdquo;/g, "”").replace(/&quot;/g, "\"");
/** Names that are the same in both languages. */
const SAME = new Set(["SKUs", "COD"]);
const missing = (words: Array<string | null | undefined>) => [...new Set(words)].filter((w): w is string => !!w && !SAME.has(w) && !Object.hasOwn(BN, w));

describe("the console in Bangla", () => {
  it("has every menu entry, tab and create command", () => {
    expect(missing([...NAV_DOMAINS.map((d) => d.label), ...NAV_NODES.flatMap((n) => [n.label, n.shortLabel, n.breadcrumb, ...(n.commands ?? []).map((c) => c.label)])])).toEqual([]);
  });
  it("has every order, payment and courier status, and every work list on Orders", () => {
    const { order, payment, courier } = STATUS_REGISTRY;
    expect(missing([order, payment, courier].flatMap((d) => Object.values(d).flatMap((s) => [s.label, s.short])))).toEqual([]);
    expect(missing(Object.values(ORDER_QUEUE_LABELS))).toEqual([]);
  });
  it("is in Bangla, with a looked-up key and plain digits", () => {
    for (const [en, bn] of Object.entries(BN)) {
      expect(en, en).toBe(plain(en).trim());
      expect(bn, en).toMatch(/[\u0980-\u09FF]/);
      // Numbers stay as the rest of the console writes them.
      expect(bn, en).not.toMatch(/[০-৯]/);
    }
  });
  it("keeps no phrase the code no longer says", () => {
    const texts = [join(WEB, "app", "admin"), join(WEB, "components"), join(WEB, "lib"), join(WEB, "..", "..", "packages", "shared", "src"), join(WEB, "..", "api", "src")]
      .flatMap(files)
      .map((f) => plain(readFileSync(f, "utf8")).replace(/\\"/g, '"'));
    const code = texts.join("\n");
    // Thousands of phrases in 14 MB of code: look first only in the files that hold the phrase's rarest word.
    const wordsOf = (x: string) => x.match(/[A-Za-z0-9]+/g) ?? [];
    const holding = new Map<string, string[]>();
    for (const text of texts)
      for (const w of new Set(wordsOf(text))) {
        const list = holding.get(w);
        if (list) list.push(text);
        else holding.set(w, [text]);
      }
    const inCode = (k: string) => {
      const rarest = wordsOf(k).map((w) => holding.get(w) ?? []).sort((a, b) => a.length - b.length)[0] ?? [];
      return rarest.some((text) => text.includes(k)) || code.includes(k);
    };
    // A sentence with figures is put together in code (`${plural(n, "item")} waiting`), so only its words can be looked for.
    const has = (w: string) => inCode(w) || (w.endsWith("s") && inCode(w.slice(0, -1)));
    const said = (k: string) => (/\{(?:n\d*|[a-z])\}/.test(k) ? k.replace(/\{(?:n\d*|[a-z])\}/g, " ").split(/[\s,:]+/).every(has) : inCode(k));
    expect(Object.keys(BN).filter((k) => !said(k))).toEqual([]);
  });
  it("keeps every figure of a sentence", () => {
    const figures = (x: string) => (x.match(/\{(?:n\d*|[a-z])\}/g) ?? []).sort();
    for (const [en, bn] of Object.entries(BN)) expect(figures(bn), en).toEqual(figures(en));
  });
});
