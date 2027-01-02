/** English phrase → the phrase to show instead. Null: show what the code says. */
export type UiWords = Readonly<Record<string, string>> | null;

/** A number, an amount of money or a date, as the console writes them: "1,204", "$12,500" (any currency sign), "2 Jan 2027". */
const FIGURE = /\d{1,2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b(?: \d{4})?|\p{Sc}?\d+(?:[.,]\d+)*/gu;

const own = (words: NonNullable<UiWords>, key: string) => (Object.hasOwn(words, key) ? words[key] : undefined);

function find(words: NonNullable<UiWords>, key: string): string | undefined {
  const exact = own(words, key);
  if (exact !== undefined) return exact;
  // "5 on orders" is looked up as "{n} on orders"; a second figure in the sentence is {n2}, a third {n3}.
  const figures: string[] = [];
  const pattern = key.replace(FIGURE, (figure) => `{n${figures.push(figure) > 1 ? figures.length : ""}}`);
  const sentence = figures.length ? own(words, pattern) : undefined;
  if (sentence !== undefined) return sentence.replace(/\{n(\d*)\}/g, (_, at: string) => figures[at ? Number(at) - 1 : 0] ?? "");
  // "Last counted 2 Jan · 5 on orders": separate facts on one line, each looked up on its own.
  const facts = key.split(" · ");
  if (facts.length < 2) return undefined;
  const found = facts.map((fact) => find(words, fact));
  return found.some((x) => x !== undefined) ? facts.map((fact, i) => found[i] ?? fact).join(" · ") : undefined;
}

/** The words for one phrase, keeping the spaces around it; the phrase itself when there is no other. */
export function wordFor(words: UiWords, phrase: string): string {
  if (!words) return phrase;
  const key = phrase.trim().replace(/\s+/g, " ").replace(/’/g, "'");
  const other = find(words, key);
  return other === undefined ? phrase : phrase.replace(phrase.trim(), () => other);
}
