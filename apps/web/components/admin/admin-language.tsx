"use client";

import type { ReactNode } from "react";
import { UiWordsProvider } from "@/components/ui/ui-text";
import { useCurrentAdmin } from "@/hooks/use-current-admin";
import { useBanglaWords } from "@/lib/admin/bangla-words";
import { setOwnStatusNames } from "@/lib/status";

const NO_NAMES = {};

/** The console in this person's own language (docs/ADMIN_LANGUAGE.md); English, as the code has it, for everybody else.
 * The server writes the page in the right language, and switching changes the words in place, so a half-filled form keeps
 * what was typed. Only who reads Bangla downloads the list (lib/admin/bangla-words.ts). */
export function AdminLanguage({ children }: { children: ReactNode }) {
  const me = useCurrentAdmin().data;
  const words = useBanglaWords(me?.admin.language);
  // The store's own status names (docs/STATUS_NAMES.md), set before the pages below are drawn.
  setOwnStatusNames(me?.orderStatusWords ?? NO_NAMES);
  return <UiWordsProvider value={words}>{children}</UiWordsProvider>;
}
