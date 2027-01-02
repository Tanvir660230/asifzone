/** English phrase → the phrase to show instead. Null: show what the code says. */
export type UiWords = Readonly<Record<string, string>> | null;

/** A number, an amount of money, a date or a month, as the console writes them: "1,204", "-$12,500" (any currency sign), "2 Jan 2027", "January"; also a money field's own "(৳)". */
const FIGURE =
  /\d{1,2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b(?: \d{4})?|\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\b(?: \d{4})?|(?<![\p{L}\p{N}])[-−]?\p{Sc}?\d+(?:[.,]\d+)*|\d+(?:[.,]\d+)*|(?<=\()\p{Sc}(?=\))/gu;

const own = (words: NonNullable<UiWords>, key: string) => (Object.hasOwn(words, key) ? words[key] : undefined);

function find(words: NonNullable<UiWords>, key: string, whole = false): string | undefined {
  const exact = own(words, key);
  if (exact !== undefined) return exact;
  // "5 on orders" is looked up as "{n} on orders"; a second figure in the sentence is {n2}, a third {n3}.
  const figures: string[] = [];
  const pattern = key.replace(FIGURE, (figure) => `{n${figures.push(figure) > 1 ? figures.length : ""}}`);
  const sentence = figures.length ? own(words, pattern) : undefined;
  if (sentence !== undefined) return sentence.replace(/\{n(\d*)\}/g, (_, at: string) => figures[at ? Number(at) - 1 : 0] ?? "");
  if (whole) return undefined;
  // "Last counted 2 Jan · 5 on orders", "Settings › Papers": separate parts on one line, each looked up on its own.
  const between = [" · ", " › "].find((x) => key.includes(x));
  if (!between) return undefined;
  const facts = key.split(between);
  const found = facts.map((fact) => find(words, fact));
  return found.some((x) => x !== undefined) ? facts.map((fact, i) => found[i] ?? fact).join(between) : undefined;
}

/** The words for one phrase, keeping the spaces around it; the phrase itself when there is no other. */
export function wordFor(words: UiWords, phrase: string, whole = false): string {
  if (!words) return phrase;
  const key = phrase.trim().replace(/\s+/g, " ").replace(/’/g, "'");
  const other = find(words, key, whole);
  return other === undefined ? phrase : phrase.replace(phrase.trim(), () => other);
}

/** A sentence with names in it: `fill(t("{order} moved to {status}"), { order, status })`. The sentence is looked up first, so a
 * name is never read as a word. */
export const fill = (sentence: string, names: Readonly<Record<string, string | number>>): string =>
  sentence.replace(/\{(\w+)\}/g, (slot, name: string) => (Object.hasOwn(names, name) ? String(names[name]) : slot));

/** A list put together from fixed phrases ("cash on delivery, outside Dhaka"): each on its own, in the other language. */
export const listWords = (t: (phrase: string) => string, text: string): string => text.split(", ").map(t).join(", ");

/** A sentence with parts that aren't text (a bold figure, a link) in it: they are {a}, {b}… in the list, in the order they
 * stand in English. Null when the list doesn't have it. `whole`: only as one sentence, not its " · " parts each on their own. */
export function sentenceFor<T extends object>(words: UiWords, parts: ReadonlyArray<string | T>, whole = false): Array<string | T> | null {
  const others: T[] = [];
  const english = parts.map((p) => (typeof p === "string" ? p : `{${String.fromCharCode(96 + others.push(p))}}`)).join("");
  const other = wordFor(words, english, whole);
  if (other === english) return null;
  return other.split(/(\{[a-z]\})/).filter(Boolean).map((p) => (/^\{[a-z]\}$/.test(p) ? others[p.charCodeAt(1) - 97] ?? "" : p));
}

/** Text with parts that aren't text around or inside it, in the other language. An icon beside one text isn't part of it:
 * "[icon] New stock · 152 pcs" is looked up as the text alone, unless the whole is a sentence in the list. */
export function partsFor<T extends object>(words: UiWords, parts: ReadonlyArray<string | T>): Array<string | T> {
  const texts = parts.filter((p) => typeof p === "string" && p.trim() !== "");
  const sentence = sentenceFor(words, parts, texts.length === 1);
  if (sentence) return sentence;
  return texts.length === 1 ? parts.map((p) => (typeof p === "string" ? wordFor(words, p) : p)) : [...parts];
}
