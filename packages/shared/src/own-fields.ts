import { z } from "zod";

/**
 * The store's own fields on orders, customers, suppliers and employees (docs/OWN_FIELDS.md): Settings › Your fields. A field's kind and where it
 * belongs are fixed once saved, so what was filled in always still fits it. Nothing is deleted: a field or a choice is
 * switched off, no longer offered, and what was filled in stays readable.
 */
export const OWN_FIELD_TYPES = ["text", "number", "date", "choice", "yesno"] as const;
export type OwnFieldType = (typeof OWN_FIELD_TYPES)[number];
export const OWN_FIELD_PLACES = ["orders", "customers", "suppliers", "employees"] as const;
export type OwnFieldPlace = (typeof OWN_FIELD_PLACES)[number];
/** The places whose list can show a field on its rows and be filtered by it. */
export const ownFieldListed = (place: OwnFieldPlace): boolean => place === "orders" || place === "customers";

/** Whether New order asks for an order field: not at all, asked, or the order can't be made without it. */
export const OWN_FIELD_NEW_ORDER = ["no", "ask", "must"] as const;
export type OwnFieldNewOrder = (typeof OWN_FIELD_NEW_ORDER)[number];

export const OWN_FIELD_NAME_MAX = 40;
export const OWN_FIELD_TEXT_MAX = 300;
export const OWN_FIELDS_MAX = 30;
export const OWN_FIELD_CHOICES_MAX = 25;

export interface OwnFieldChoice {
  id: string;
  label: string;
  hidden: boolean;
}
export interface OwnField {
  id: string;
  name: string;
  type: OwnFieldType;
  place: OwnFieldPlace;
  /** Only for `choice`; empty otherwise. */
  choices: OwnFieldChoice[];
  /** Also shown on the row in the list. Orders and customers only. */
  inList: boolean;
  /** Orders only; "no" on any other place. */
  newOrder: OwnFieldNewOrder;
  /** Orders only: also printed on the packing sheet. */
  onPacking: boolean;
  /** Orders only: also printed on the invoice, which the customer sees too. */
  onInvoice: boolean;
  hidden: boolean;
}
/** `version` changes with every save: a page opened before someone else's change can't overwrite it. */
export interface OwnFieldList {
  fields: OwnField[];
  version: string;
}
/** One filled-in field as an invoice prints it, and all a customer ever gets of one. */
export type InvoiceField = Pick<OwnFieldShown, "name" | "text">;
/** One filled-in field as staff read it: `value` is what is stored, `text` what is shown. */
export interface OwnFieldShown {
  id: string;
  name: string;
  value: string;
  text: string;
}

const fieldId = z.string().regex(/^fld_[a-z0-9]{6,32}$/);
const ownFieldSchema = z.object({
  id: fieldId,
  name: z.string().trim().min(2, "Write each field's name in at least 2 letters").max(OWN_FIELD_NAME_MAX),
  type: z.enum(OWN_FIELD_TYPES),
  place: z.enum(OWN_FIELD_PLACES),
  choices: z.array(z.object({ id: z.string().regex(/^opt_[a-z0-9]{6,32}$/), label: z.string().trim().min(1, "Write something for each choice").max(OWN_FIELD_NAME_MAX), hidden: z.boolean() })).max(OWN_FIELD_CHOICES_MAX),
  inList: z.boolean(),
  newOrder: z.enum(OWN_FIELD_NEW_ORDER).default("no"),
  onPacking: z.boolean().default(false),
  onInvoice: z.boolean().default(false),
  hidden: z.boolean(),
});
export const updateOwnFieldsSchema = z.object({ fields: z.array(ownFieldSchema).max(OWN_FIELDS_MAX), version: z.string().max(64) });
export type UpdateOwnFieldsInput = z.infer<typeof updateOwnFieldsSchema>;

/** Field id → new value; null or "" empties it. Fields left out are not touched. */
export const ownFieldValuesSchema = z.object({
  values: z.record(fieldId, z.string().max(2000).nullable()).refine((v) => Object.keys(v).length > 0 && Object.keys(v).length <= OWN_FIELDS_MAX, "Nothing to save"),
});
/** The fields filled in on New order: field id → what was typed. */
export const newOrderFieldsSchema = z.record(fieldId, z.string().max(2000)).refine((v) => Object.keys(v).length <= OWN_FIELDS_MAX, "Too many fields");
export type OwnFieldValuesInput = z.infer<typeof ownFieldValuesSchema>;

const tidy = (s: string) => s.trim().replace(/\s+/g, " ");
const same = (s: string) => tidy(s).toLowerCase();

/** The list after an edit, in the order sent. A field or choice the edit leaves out is switched off, never lost. */
export function mergeOwnFields(current: readonly OwnField[], next: readonly OwnField[]): { fields: OwnField[] } | { problem: string } {
  const before = new Map(current.map((f) => [f.id, f]));
  const fields: OwnField[] = [];
  for (const f of next) {
    const old = before.get(f.id);
    if (old && (old.type !== f.type || old.place !== f.place)) return { problem: `What kind of field "${old.name}" is can't change. Switch it off and add a new one` };
    const choices = f.type === "choice" ? f.choices.map((c) => ({ ...c, label: tidy(c.label) })) : [];
    const kept = new Set(choices.map((c) => c.id));
    choices.push(...(old?.choices ?? []).filter((c) => !kept.has(c.id)).map((c) => ({ ...c, hidden: true })));
    // An older saved list (put back from the history) has no word on New order, the packing sheet or the invoice.
    const order = f.place === "orders" ? { newOrder: f.newOrder ?? "no", onPacking: f.onPacking ?? false, onInvoice: f.onInvoice ?? false } : { newOrder: "no" as const, onPacking: false, onInvoice: false };
    fields.push({ ...f, ...order, inList: ownFieldListed(f.place) && f.inList, name: tidy(f.name), choices });
  }
  const ids = new Set(fields.map((f) => f.id));
  if (ids.size !== fields.length) return { problem: "The same field is in the list twice" };
  fields.push(...current.filter((f) => !ids.has(f.id)).map((f) => ({ ...f, hidden: true })));
  if (fields.length > OWN_FIELDS_MAX) return { problem: `A store can have ${OWN_FIELDS_MAX} fields at most` };

  const names = new Map<string, OwnField>();
  for (const f of fields) {
    const key = `${f.place}:${same(f.name)}`;
    const twin = names.get(key);
    if (twin) return { problem: twin.hidden || f.hidden ? `"${f.name}" is already in the list, switched off. Switch it on instead` : `"${f.name}" is in the list twice` };
    names.set(key, f);
    if (f.type !== "choice") continue;
    if (!f.hidden && !f.choices.some((c) => !c.hidden)) return { problem: `Add at least one choice to "${f.name}"` };
    if (f.choices.length > OWN_FIELD_CHOICES_MAX) return { problem: `"${f.name}" can have ${OWN_FIELD_CHOICES_MAX} choices at most` };
    if (new Set(f.choices.map((c) => same(c.label))).size !== f.choices.length) return { problem: `"${f.name}" has the same choice twice` };
  }
  return { fields };
}

export const offeredOwnFields = <T extends Pick<OwnField, "hidden" | "place">>(fields: readonly T[], place: OwnFieldPlace): T[] =>
  fields.filter((f) => !f.hidden && f.place === place);

const isDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);

/** What is typed, as it is stored; `value: null` empties the field. `kept` is what it holds now: a choice switched off since
 * may stay. */
export function parseOwnFieldValue(field: Pick<OwnField, "type" | "choices">, raw: string | null, kept?: string | null): { value: string | null } | { problem: string } {
  const v = (raw ?? "").trim();
  if (!v) return { value: null };
  switch (field.type) {
    case "text":
      return v.length > OWN_FIELD_TEXT_MAX ? { problem: `At most ${OWN_FIELD_TEXT_MAX} letters` } : { value: v };
    case "number": {
      const n = v.replace(/,/g, "");
      return /^-?\d{1,12}(\.\d{1,4})?$/.test(n) ? { value: String(Number(n)) } : { problem: "A number, such as 12 or 12.5" };
    }
    case "date":
      return isDay(v) ? { value: v } : { problem: "A date" };
    case "yesno":
      return v === "yes" || v === "no" ? { value: v } : { problem: "Yes or no" };
    case "choice":
      return field.choices.some((c) => c.id === v && (!c.hidden || v === kept)) ? { value: v } : { problem: "Pick one of the choices" };
  }
}

/** What New order filled in, ready to store. A field that must be filled in and isn't is a problem. */
export function readNewOrderFields(fields: readonly OwnField[], typed: Record<string, string> = {}): { values: Record<string, string> } | { problem: string; fieldId: string } {
  const offered = offeredOwnFields(fields, "orders");
  const gone = Object.keys(typed).find((id) => typed[id]!.trim() && !offered.some((f) => f.id === id));
  if (gone) return { problem: "One of your fields was switched off just now. Check the form and save again", fieldId: gone };
  const values: Record<string, string> = {};
  for (const f of offered) {
    const parsed = parseOwnFieldValue(f, typed[f.id] ?? null);
    if ("problem" in parsed) return { problem: `${f.name}: ${parsed.problem}`, fieldId: f.id };
    if (parsed.value !== null) values[f.id] = parsed.value;
    else if (f.newOrder === "must") return { problem: `Fill in ${f.name}`, fieldId: f.id };
  }
  return { values };
}

/** A stored value as staff read it. */
export function ownFieldText(field: Pick<OwnField, "type" | "choices">, value: string): string {
  if (field.type === "choice") return field.choices.find((c) => c.id === value)?.label ?? "";
  if (field.type === "yesno") return value === "yes" ? "Yes" : "No";
  if (field.type === "number") return Number(value).toLocaleString("en-US", { maximumFractionDigits: 4 });
  if (field.type === "date") return new Date(`${value}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  return value;
}

/** A list's filter: "fld_x" (filled in) or "fld_x~value". */
export const ownFieldFilterSchema = z.string().max(400).regex(/^fld_[a-z0-9]{6,32}(~[\s\S]*)?$/);
export function readOwnFieldFilter(raw: string): { id: string; value: string } {
  const at = raw.indexOf("~");
  return at < 0 ? { id: raw, value: "" } : { id: raw.slice(0, at), value: raw.slice(at + 1).trim() };
}
