/** English phrase → the phrase to show instead. Null: show what the code says. */
export type UiWords = Readonly<Record<string, string>> | null;

/** A number, an amount of money, a date or a month, as the console writes them: "1,204", "-$12,500" (any currency sign), "2 Jan 2027", "January". */
const FIGURE =
  /\d{1,2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b(?: \d{4})?|\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\b(?: \d{4})?|(?<![\p{L}\p{N}])[-−]?\p{Sc}?\d+(?:[.,]\d+)*|\d+(?:[.,]\d+)*/gu;

const own = (words: NonNullable<UiWords>, key: string) => (Object.hasOwn(words, key) ? words[key] : undefined);

function find(words: NonNullable<UiWords>, key: string): string | undefined {
  const exact = own(words, key);
  if (exact !== undefined) return exact;
  // "5 on orders" is looked up as "{n} on orders"; a second figure in the sentence is {n2}, a third {n3}.
  const figures: string[] = [];
  const pattern = key.replace(FIGURE, (figure) => `{n${figures.push(figure) > 1 ? figures.length : ""}}`);
  const sentence = figures.length ? own(words, pattern) : undefined;
  if (sentence !== undefined) return sentence.replace(/\{n(\d*)\}/g, (_, at: string) => figures[at ? Number(at) - 1 : 0] ?? "");
  // "Last counted 2 Jan · 5 on orders", "Settings › Papers": separate parts on one line, each looked up on its own.
  const between = [" · ", " › "].find((x) => key.includes(x));
  if (!between) return undefined;
  const facts = key.split(between);
  const found = facts.map((fact) => find(words, fact));
  return found.some((x) => x !== undefined) ? facts.map((fact, i) => found[i] ?? fact).join(between) : undefined;
}

/** The words for one phrase, keeping the spaces around it; the phrase itself when there is no other. */
export function wordFor(words: UiWords, phrase: string): string {
  if (!words) return phrase;
  const key = phrase.trim().replace(/\s+/g, " ").replace(/’/g, "'");
  const other = find(words, key);
  return other === undefined ? phrase : phrase.replace(phrase.trim(), () => other);
}

/** A sentence with parts that aren't text (a bold figure, a link) in it: they are {a}, {b}… in the list, in the order they
 * stand in English. Null when the list doesn't have it. */
export function sentenceFor<T extends object>(words: UiWords, parts: ReadonlyArray<string | T>): Array<string | T> | null {
  const others: T[] = [];
  const english = parts.map((p) => (typeof p === "string" ? p : `{${String.fromCharCode(96 + others.push(p))}}`)).join("");
  const other = wordFor(words, english);
  if (other === english) return null;
  return other.split(/(\{[a-z]\})/).filter(Boolean).map((p) => (/^\{[a-z]\}$/.test(p) ? others[p.charCodeAt(1) - 97] ?? "" : p));
}
