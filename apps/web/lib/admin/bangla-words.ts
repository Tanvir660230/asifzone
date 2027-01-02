import { use, useEffect, useReducer, useState } from "react";
import type { UiWords } from "@/lib/ui-words";

let words: UiWords = null;
let coming: Promise<UiWords> | null = null;
let opening: Promise<UiWords> | null = null;

/** Fetches the Bangla list (about 270 KB packed) once. Call it before switching somebody to Bangla, so the words change in one go. */
export function loadBanglaWords(): Promise<UiWords> {
  coming ??= import("./bn").then(
    (m) => (words = m.BN),
    (err: unknown) => {
      coming = null; // a dropped connection: the next try fetches again
      throw err;
    },
  );
  return coming;
}

/** The words for this person's language; null for English. The list is only fetched for who reads Bangla.
 * A page that opens in Bangla waits for it (the server has written it in Bangla already, so nothing flickers). When the
 * language changes on an open page, that page stays as it is until the words are here: a half-filled form keeps what was typed. */
export function useBanglaWords(language: string | null | undefined): UiWords {
  const wanted = language === "bn";
  const [openedInBangla] = useState(wanted);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (wanted && !words) loadBanglaWords().then(redraw, () => undefined);
  }, [wanted]);
  if (!wanted) return null;
  // No connection just then: English rather than an error page; the effect above asks again.
  return words ?? (openedInBangla ? use((opening ??= loadBanglaWords().catch(() => null))) : null);
}
