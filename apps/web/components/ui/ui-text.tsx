"use client";

import { Children, createContext, useCallback, useContext, type ReactNode } from "react";
import { sentenceFor, wordFor, type UiWords } from "@/lib/ui-words";

/** The words of another language for the interface's own phrases. Only the Store Console sets it, for a person who picked
 * one (components/admin/admin-language.tsx); everywhere else nothing changes. */
const WordsContext = createContext<UiWords>(null);

export const UiWordsProvider = WordsContext.Provider;

/** `t("Save")` — for attributes and text put together in code. */
export function useUiWords(): (phrase: string) => string {
  const words = useContext(WordsContext);
  return useCallback((phrase: string) => wordFor(words, phrase), [words]);
}

/**
 * Interface text in the reader's language. The shared building blocks (Button, Label, TableHeaderCell, PageHeader, Field…)
 * put their text through it, so a page gets most of its translation without doing anything; wrap other fixed text in it.
 * A sentence with figures in it ("5 on orders", `{n} on orders`) is looked up as "{n} on orders". A bold figure or a link in it is {a}. One with a name in it
 * stays as it is: half a sentence translated reads worse than none.
 */
export function UiText({ children }: { children?: ReactNode }) {
  const words = useContext(WordsContext);
  if (!words) return <>{children}</>;
  if (typeof children === "string") return <>{wordFor(words, children)}</>;
  if (!Array.isArray(children)) return <>{children}</>;
  // JSX hands "{n} on orders" over in pieces: put the sentence back together before looking it up.
  if (children.every((c) => typeof c === "string" || typeof c === "number")) return <>{wordFor(words, children.join(""))}</>;
  // A bold figure or a link inside the sentence: "from {a} in sales".
  const parts = (children as ReactNode[]).filter((c) => c !== null && c !== undefined && typeof c !== "boolean").map((c) => (typeof c === "object" ? c : String(c)));
  const sentence = sentenceFor<Exclude<ReactNode, string | number | bigint | boolean | null | undefined>>(words, parts);
  if (sentence) return <>{Children.toArray(sentence)}</>;
  const isText = (c: ReactNode) => typeof c === "number" || (typeof c === "string" && c.trim() !== "");
  if (children.filter(isText).length !== 1) return <>{children}</>;
  return <>{Children.map(children as ReactNode[], (c) => (typeof c === "string" ? wordFor(words, c) : c))}</>;
}
