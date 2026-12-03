import { z } from "zod";
import { BD_PHONE_PROBLEM_MESSAGES, normalizeBdPhone, parseBdPhone, PHONE_REGEX } from "../country/bd";
import { MEDIA_MOUNT } from "../media";

export const slugSchema = z
  .string()
  .min(1)
  .max(160)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug must be lowercase, alphanumeric, hyphen-separated");

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

/** HTML forms submit blank optional fields as "" (or NaN for numbers) rather than omitting them — these normalize that to `null` so "cleared" is explicit and distinct from "field not sent" in a PATCH. */
export function blankToNull(value: unknown) {
  if (value === "") return null;
  if (typeof value === "number" && Number.isNaN(value)) return null;
  // react-hook-form's `valueAsDate` reads an empty date input as `new Date("")` (Invalid Date),
  // not null/undefined — normalize that the same way as any other "field left blank" case.
  if (value instanceof Date && Number.isNaN(value.getTime())) return null;
  return value;
}

export function nullableString(max = 500) {
  return z.preprocess(blankToNull, z.string().max(max).nullable().optional());
}

export function nullableUrl() {
  return z.preprocess(blankToNull, z.string().url().nullable().optional());
}

/** An image/media field: an absolute http(s) URL, or the domain-free stored reference an upload returns
 * (`/uploads/<storage key>`, Phase 1B — see media.ts). */
const ABSOLUTE_URL = /^https?:\/\/\S+$/i;

function isStoredMediaReference(value: string): boolean {
  const key = value.startsWith(`${MEDIA_MOUNT}/`) ? value.slice(MEDIA_MOUNT.length + 1) : "";
  return key !== "" && !/\s|\\|(^|\/)\.\.?(\/|$)/.test(key);
}

export const mediaUrlSchema = z
  .string()
  .max(1000)
  .refine((value) => ABSOLUTE_URL.test(value) || isStoredMediaReference(value), { message: "Invalid url" });

export function nullableMediaUrl() {
  return z.preprocess(blankToNull, mediaUrlSchema.nullable().optional());
}

export function nullableCuid() {
  return z.preprocess(blankToNull, z.string().cuid().nullable().optional());
}

export function nullableNumber() {
  return z.preprocess(blankToNull, z.number().positive().nullable().optional());
}

export function nullableEmail(message?: string) {
  return z.preprocess(blankToNull, z.string().email(message).nullable().optional());
}

export function nullableDate() {
  return z.preprocess(blankToNull, z.coerce.date().nullable().optional());
}

/** A BD mobile typed any way (country code, spaces, Bangla digits, a second number after it) → "01XXXXXXXXX".
 * A number that is not one is refused with what is wrong with it ("missing a digit", "starts with 013 to 019", …),
 * in `lang`; a fixed `message` replaces those. The rule itself is packages/shared/src/country/bd.ts. */
export function bdPhoneSchema(message?: string, lang: "en" | "bn" = "en") {
  const texts = BD_PHONE_PROBLEM_MESSAGES[lang];
  return z
    .string({ required_error: message ?? texts.empty, invalid_type_error: message ?? texts.invalid })
    .transform((raw, ctx) => {
      const local = normalizeBdPhone(raw);
      if (PHONE_REGEX.test(local)) return local;
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: message ?? texts[parseBdPhone(raw).problem ?? "invalid"] });
      return z.NEVER;
    });
}

/** Same as bdPhoneSchema, but blank/omitted (or only spaces) stays null instead of failing validation — for
 * optional fields like the customer's own account phone or the courier's second number. */
export function nullableBdPhone(message?: string, lang: "en" | "bn" = "en") {
  return z.preprocess((v) => {
    const cleaned = blankToNull(v);
    return typeof cleaned === "string" && !cleaned.trim() ? null : cleaned;
  }, bdPhoneSchema(message, lang).nullable().optional());
}

/** Catches well-formed-but-not-real numbers — the kind typed to get through a required field
 * without giving a real one (01111111111, 01712345678, 01700000000, 01717171717, ...). Doesn't
 * catch every fake number (a fake-but-random one is indistinguishable from a real one by shape
 * alone), just the common dummy patterns; treat it as a signal to review, not proof either way. */
export function looksLikeFakePhone(raw: string): boolean {
  const normalized = normalizeBdPhone(raw);
  if (!PHONE_REGEX.test(normalized)) return false;
  const suffix = normalized.slice(3); // digits after the "01X" prefix — 8 of them

  // All one digit (01711111111) or a short cycle repeated across the whole suffix (01712121212).
  if (/^(\d{1,2})\1{3,}$/.test(suffix)) return true;

  // Strictly ascending or descending run (01712345678, 01787654321).
  const digits = suffix.split("").map(Number);
  const ascending = digits.every((d, i) => i === 0 || d === digits[i - 1]! + 1);
  const descending = digits.every((d, i) => i === 0 || d === digits[i - 1]! - 1);
  return ascending || descending;
}

export function slugify(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
