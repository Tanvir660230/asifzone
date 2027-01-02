"use client";

import type { ReactNode } from "react";
import { UiWordsProvider } from "@/components/ui/ui-text";
import { useCurrentAdmin } from "@/hooks/use-current-admin";
import { BN } from "@/lib/admin/bn";

/** The console in this person's own language (docs/ADMIN_LANGUAGE.md); English, as the code has it, for everybody else.
 * The words come with the console (about 10 KB) rather than when asked for: the server then writes the page in the right
 * language, and switching changes the words in place, so a half-filled form keeps what was typed. */
export function AdminLanguage({ children }: { children: ReactNode }) {
  const language = useCurrentAdmin().data?.admin.language;
  return <UiWordsProvider value={language === "bn" ? BN : null}>{children}</UiWordsProvider>;
}
