import { createElement } from "react";
import { renderToPipeableStream } from "react-dom/server";
import { PassThrough } from "node:stream";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { useBanglaWords } from "./bangla-words";

const Home = ({ language }: { language: string | null }) => createElement("p", null, useBanglaWords(language)?.Home ?? "Home");

/** The page as the server sends it, once its words have come. */
const html = (language: string | null) =>
  new Promise<string>((resolve, reject) => {
    let out = "";
    const sink = new PassThrough();
    sink.on("data", (x) => (out += String(x)));
    sink.on("end", () => resolve(out));
    const page = renderToPipeableStream(createElement(Home, { language }), { onAllReady: () => page.pipe(sink), onError: reject });
  });

describe("the Bangla words, fetched only for who reads Bangla", () => {
  it("is not part of what everybody downloads", () => {
    for (const f of ["components/admin/admin-language.tsx", "lib/admin/bangla-words.ts"]) expect(readFileSync(f, "utf8"), f).not.toMatch(/^import (?!type).*\/bn"/m);
  });
  it("gives English nothing to look up", async () => expect(await html(null)).toBe("<p>Home</p>"));
  it("has the server write the first page in Bangla already", async () => expect(await html("bn")).toMatch(/^<p>[ঀ-৿]+<\/p>$/));
});
