import type { Prisma } from "@prisma/client";
import { phoneSearchDigits, searchTextForms } from "@clothing-brand/shared";

/**
 * What a staff member typed into a search box, as the store keeps it. Phones match however they are written (+88…,
 * 01711-000000, spaces, Bangla digits); names and numbers match in either spelling of য় / ড় / ঢ়.
 */

/** Conditions matching one text column, any case. */
export const textMatches = (search: string) => searchTextForms(search).map((contains) => ({ contains, mode: "insensitive" as const }));

/** Conditions matching one phone column; empty when the search isn't part of a phone number. */
export const phoneMatches = (search: string) => phoneSearchDigits(search).map((contains) => ({ contains }));

/** An order by its number, its customer's name, or either of its phone numbers. */
export function orderSearchOr(search: string): Prisma.OrderWhereInput[] {
  return [
    ...textMatches(search).flatMap((text) => [{ orderNumber: text }, { customerName: text }]),
    ...phoneMatches(search).flatMap((phone) => [{ customerPhone: phone }, { altPhone: phone }]),
  ];
}
