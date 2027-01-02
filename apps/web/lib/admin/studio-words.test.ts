import { describe, expect, it } from "vitest";
import { DESIGN_FIELDS } from "@/components/admin/studio/design-fields";
import { DESIGN_META } from "@/components/admin/studio/design-meta";
import { SECTION_FIELDS, SHOW_ON_FIELD, SPACING_FIELD, type FieldDef } from "@/components/admin/studio/section-fields";
import { SECTION_META } from "@/components/admin/studio/section-meta";
import { wordFor } from "@/lib/ui-words";
import { BN } from "./bn";
import { studioCheckText } from "./sentence-words";

const t = (phrase: string) => wordFor(BN, phrase);

/** Every word of a field the editor shows; a placeholder is the store's own sample text and stays as it is. */
const wordsOf = (field: FieldDef): string[] => [
  field.label,
  field.hint ?? "",
  ...(field.kind === "choice" ? field.options.map((o) => o.label) : []),
  ...(field.kind === "image" ? [field.aspectHint ?? ""] : []),
  ...(field.kind === "items" ? [field.itemLabel, field.summary({}), ...field.fields.flatMap(wordsOf)] : []),
];

describe("the homepage editor in Bangla", () => {
  it("has a word for every section, field and choice", () => {
    const fields = [SPACING_FIELD, SHOW_ON_FIELD, ...Object.values(SECTION_FIELDS).flatMap((s) => [...s.content, ...s.style]), ...Object.values(DESIGN_FIELDS).flat()];
    const english = [
      ...Object.values(SECTION_META).flatMap((m) => [m.label, m.description, m.managedElsewhere?.label ?? ""]),
      ...Object.values(DESIGN_META).flatMap((m) => [m.label, m.description]),
      ...fields.flatMap(wordsOf),
    ];
    expect([...new Set(english.filter((phrase) => /[A-Za-z]{2}/.test(phrase) && t(phrase) === phrase))]).toEqual([]);
  });

  it("gives a check's message with or without the field it is about", () => {
    expect(studioCheckText(t, "Its schedule has ended, so shoppers never see it.")).toBe(t("Its schedule has ended, so shoppers never see it."));
    expect(studioCheckText(t, "heading: Add a heading")).toBe(`${t("Heading")}: ${t("Add a heading")}`);
    expect(studioCheckText(t, "items #2 image url: Required")).toBe(`items #2 image url: ${t("Required")}`);
    expect(studioCheckText((phrase) => phrase, "heading: Add a heading")).toBe("heading: Add a heading");
  });
});
