/** English phrase → the phrase to show instead. Null: show what the code says. */
export type UiWords = Readonly<Record<string, string>> | null;

/** The words for one phrase, keeping the spaces around it; the phrase itself when there is no other. */
export function wordFor(words: UiWords, phrase: string): string {
  if (!words) return phrase;
  const key = phrase.trim().replace(/\s+/g, " ").replace(/’/g, "'");
  const other = Object.hasOwn(words, key) ? words[key] : undefined;
  return other === undefined ? phrase : phrase.replace(phrase.trim(), () => other);
}
