"use client";

import { createContext, useContext } from "react";

/**
 * Words that differ between a stock count and a goods in (a supplier's delivery counted in — kind RECEIPT): a count
 * compares with what the books say and asks for a second look when far off; a goods in compares with what was asked
 * for, where a big difference is normal (short or extra) and damaged pieces go back to the supplier.
 */
export interface CountWords {
  receipt: boolean;
  /** The figure a count is compared with: "Books" or "Asked". */
  expected: string;
}

const CountWordsContext = createContext<CountWords>({ receipt: false, expected: "Books" });
export const CountWordsProvider = CountWordsContext.Provider;
export const useCountWords = () => useContext(CountWordsContext);
