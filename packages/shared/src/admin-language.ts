import { z } from "zod";

/** The languages a person can read the Store Console in (docs/ADMIN_LANGUAGE.md). English is the built-in one: whatever has no translation stays in it. */
export const ADMIN_LANGUAGES = ["en", "bn"] as const;
export type AdminLanguage = (typeof ADMIN_LANGUAGES)[number];

export const updateAdminLanguageSchema = z.object({ language: z.enum(ADMIN_LANGUAGES) });

/** What is stored, or English when nothing is or when it is a language this version doesn't know. */
export const adminLanguageOf = (stored: string | null | undefined): AdminLanguage => ADMIN_LANGUAGES.find((l) => l === stored) ?? "en";
