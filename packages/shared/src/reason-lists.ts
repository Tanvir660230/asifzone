import { z } from "zod";
import { CANCEL_REASON_CHOICES, CANCEL_REASON_LABELS, cancelReasonNote, classifyCancelNote, type CancelReason } from "./cancellation-reasons";
import { CHECKOUT_LEAD_REASONS, CHECKOUT_LEAD_REASON_LABELS } from "./checkout-lead";
import { ORDER_HOLD_REASONS, ORDER_HOLD_REASON_LABELS } from "./order-hold";

/**
 * The reasons staff pick from, made the store's own (docs/REASON_LISTS.md). Settings › Reasons adds, renames, reorders and
 * hides them. On a list that reports count by, each own reason "counts as" one of the built-in meanings, so the reports and
 * rules that read the meaning keep working whatever the words are. Nothing is ever deleted: a reason no longer wanted is
 * hidden, and orders that carry it still say it. A store that changes nothing sees the built-in lists.
 */
export const REASON_LISTS = ["cancel", "hold", "lead", "callback", "price", "not_delivered"] as const;
export type ReasonListKey = (typeof REASON_LISTS)[number];

export interface StaffReason {
  /** A built-in reason's own code, or "own_…" for one the store added. */
  id: string;
  label: string;
  /** What it counts as (a built-in code); null on lists that only write words. */
  meaning: string | null;
  hidden: boolean;
  /** What it was called before: notes written then are still understood. */
  pastLabels?: string[];
}

export interface ReasonListDef {
  title: string;
  /** Where staff see it. */
  where: string;
  meanings: ReadonlyArray<{ value: string; label: string }> | null;
  builtIn: readonly StaffReason[];
  /** The built-in reason that asks for a written note: always offered. */
  locked?: string;
}

const coded = <T extends string>(codes: readonly T[], labels: Record<T, string>, hidden: readonly T[] = []): StaffReason[] =>
  codes.map((c) => ({ id: c, label: labels[c], meaning: c, hidden: hidden.includes(c) }));
const options = <T extends string>(codes: readonly T[], labels: Record<T, string>) => codes.map((value) => ({ value, label: labels[value] }));
const words = (rows: Record<string, string>): StaffReason[] => Object.entries(rows).map(([id, label]) => ({ id, label, meaning: null, hidden: false }));

export const REASON_LIST_DEFS: Record<ReasonListKey, ReasonListDef> = {
  cancel: {
    title: "Cancelling an order",
    where: "When an order is cancelled, and when a customer says no on a call",
    meanings: options([...CANCEL_REASON_CHOICES, "other"] as const, CANCEL_REASON_LABELS),
    builtIn: coded(CANCEL_REASON_CHOICES, CANCEL_REASON_LABELS),
  },
  hold: {
    title: "Scheduling for later",
    where: "When an order waits for a date the customer gave",
    meanings: options(ORDER_HOLD_REASONS, ORDER_HOLD_REASON_LABELS),
    builtIn: coded(["ON_A_DATE", "AFTER_PAYDAY", "AWAY", "DECIDING", "STOCK_COMING", "ADDRESS_PENDING", "OTHER"] as const, ORDER_HOLD_REASON_LABELS, ["STOCK_COMING", "ADDRESS_PENDING"]),
    locked: "OTHER",
  },
  lead: {
    title: "Incomplete order, not interested",
    where: "When someone who left the checkout doesn't want to order",
    meanings: options(CHECKOUT_LEAD_REASONS, CHECKOUT_LEAD_REASON_LABELS),
    builtIn: coded(CHECKOUT_LEAD_REASONS, CHECKOUT_LEAD_REASON_LABELS),
    locked: "OTHER",
  },
  callback: {
    title: "Call back later",
    where: "When a customer asks to be called another time",
    meanings: null,
    builtIn: words({ family: "Will ask family", busy: "Busy now", money: "Arranging the money", photos: "Wants photos on WhatsApp" }),
  },
  price: {
    title: "Changing the price",
    where: "When an order's price is lowered or raised by hand",
    meanings: null,
    builtIn: words({ bargained: "Customer bargained", regular: "Regular customer", delivery: "Delivery charge", product: "Product issue" }),
  },
  not_delivered: {
    title: "Parcel came back",
    where: "When a returned parcel is received",
    meanings: null,
    builtIn: words({ refused: "Customer refused at the door", cod_zero: "Rider set the COD to 0", unreached: "Customer couldn't be reached", address: "Wrong or incomplete address" }),
  },
};

export const REASON_LIST_MAX = 20;
export const REASON_LABEL_MAX = 40;
const PAST_LABELS_MAX = 20;

const itemSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9_]{2,40}$/),
  label: z.string().trim().min(2, "Write at least 2 letters").max(REASON_LABEL_MAX, `At most ${REASON_LABEL_MAX} letters`),
  meaning: z.string().max(40).nullable(),
  hidden: z.boolean(),
});
const storedSchema = z.array(itemSchema.extend({ pastLabels: z.array(z.string()).optional() }));

/** A save: the whole list in order, and the version it was changed from (null: never changed before). */
export const updateReasonListSchema = z.object({ items: z.array(itemSchema).min(1).max(REASON_LIST_MAX), version: z.string().max(40).nullable() }).strict();
export type UpdateReasonListInput = z.infer<typeof updateReasonListSchema>;

export type ReasonLists = Record<ReasonListKey, { items: StaffReason[]; version: string | null }>;

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const isOwn = (r: StaffReason) => r.id.startsWith("own_");

/** The list as saved, or the built-in one. A built-in reason the saved list doesn't know yet is added at the end. */
export function readReasonList(list: ReasonListKey, saved: unknown): StaffReason[] {
  const { builtIn } = REASON_LIST_DEFS[list];
  const parsed = storedSchema.safeParse(saved);
  if (!parsed.success || parsed.data.length === 0) return builtIn.map((r) => ({ ...r }));
  const known = new Set(parsed.data.map((r) => r.id));
  return [...parsed.data, ...builtIn.filter((r) => !known.has(r.id)).map((r) => ({ ...r }))];
}

/** What staff are offered, in order. */
export function offeredReasons(items: readonly StaffReason[]): StaffReason[] {
  return items.filter((r) => !r.hidden);
}

/**
 * Checks a save against the list as it stands and returns what to store; `problem` says what to fix. Reasons the save leaves
 * out are kept, hidden. Renaming keeps the old words, so notes that used them still count.
 */
export function mergeReasonList(list: ReasonListKey, current: readonly StaffReason[], next: UpdateReasonListInput["items"]): { items: StaffReason[] } | { problem: string } {
  const def = REASON_LIST_DEFS[list];
  const before = new Map(current.map((r) => [r.id, r]));
  const builtIn = new Map(def.builtIn.map((r) => [r.id, r]));
  const seen = new Set<string>();
  const items: StaffReason[] = [];
  for (const r of next) {
    if (seen.has(r.id)) return { problem: "The same reason is in the list twice" };
    seen.add(r.id);
    const base = builtIn.get(r.id);
    if (!base && !/^own_[a-z0-9]{6,24}$/.test(r.id)) return { problem: "That reason isn't known" };
    const meaning = base ? base.meaning : r.meaning;
    if (def.meanings ? !def.meanings.some((m) => m.value === meaning) : meaning !== null) return { problem: `Choose what "${r.label}" counts as` };
    const old = before.get(r.id);
    const past = [...(old?.pastLabels ?? []), ...(old && !same(old.label, r.label) ? [old.label] : [])].filter((p) => !same(p, r.label));
    items.push({ id: r.id, label: r.label, meaning, hidden: r.id === def.locked ? false : r.hidden, ...(past.length ? { pastLabels: past.slice(-PAST_LABELS_MAX) } : {}) });
  }
  for (const r of current) if (!seen.has(r.id)) items.push({ ...r, hidden: r.id !== def.locked });
  if (items.length > REASON_LIST_MAX) return { problem: `At most ${REASON_LIST_MAX} reasons, hidden ones included. Rename a hidden one instead` };
  for (const [i, r] of items.entries()) if (items.some((o, j) => j < i && same(o.label, r.label))) return { problem: `"${r.label}" is in the list twice` };
  if (offeredReasons(items).length === 0) return { problem: "Show at least one reason" };
  return { items };
}

/** The words to keep on a record for a picked reason: null when they are the built-in ones. */
export function reasonWords(list: ReasonListKey, reason: StaffReason): string | null {
  const base = REASON_LIST_DEFS[list].builtIn.find((r) => r.id === reason.id);
  return base && base.label === reason.label ? null : reason.label;
}

/** The note a cancel reason writes. A built-in one keeps its fuller sentence until the store renames it. */
export function cancelNoteFor(reason: StaffReason): string {
  return reasonWords("cancel", reason) === null ? cancelReasonNote(reason.id as CancelReason) : reason.label;
}

function startsWithWords(note: string, phrase: string): boolean {
  if (!note.toLowerCase().startsWith(phrase.toLowerCase())) return false;
  const next = note.slice(phrase.length);
  return next === "" || /^[\s:.,;—-]/.test(next);
}

function longestMatch(note: string, rows: Array<{ reason: StaffReason; phrase: string }>): StaffReason | null {
  return rows.filter((r) => startsWithWords(note, r.phrase)).sort((a, b) => b.phrase.length - a.phrase.length)[0]?.reason ?? null;
}

/** The offered reason a note begins with. */
export function pickedCancelReason(note: string, items: readonly StaffReason[]): StaffReason | null {
  return longestMatch(note.trim(), items.map((reason) => ({ reason, phrase: cancelNoteFor(reason) })));
}

/** Why an order was cancelled: the store's own words first (today's, then earlier ones), then the built-in reading. */
export function readCancelNote(note: string | null | undefined, items: readonly StaffReason[]): { reason: CancelReason; own: string | null } {
  const text = (note ?? "").trim().replace(/^declined on call:?\s*/i, "");
  const changed = items.filter((r) => reasonWords("cancel", r) !== null);
  const hit =
    longestMatch(text, changed.map((reason) => ({ reason, phrase: reason.label }))) ??
    longestMatch(text, items.filter(isOwn).flatMap((reason) => (reason.pastLabels ?? []).map((phrase) => ({ reason, phrase })))) ??
    longestMatch(text, items.filter((r) => !isOwn(r)).flatMap((reason) => (reason.pastLabels ?? []).filter((p) => p !== REASON_LIST_DEFS.cancel.builtIn.find((b) => b.id === reason.id)?.label).map((phrase) => ({ reason, phrase }))));
  if (hit) return { reason: hit.meaning as CancelReason, own: isOwn(hit) ? hit.label : null };
  return { reason: classifyCancelNote(note), own: null };
}
