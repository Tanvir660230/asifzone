"use client";

import { ArrowDown, ArrowUp } from "lucide-react";
import {
  isEmptyOverride,
  resolveSections,
  type SectionLayer,
  type SectionOverrideInput,
  type SectionSource,
} from "@clothing-brand/shared";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { JumpChips } from "@/components/admin/jump-chips";
import { cn } from "@/lib/utils";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

export type SectionLevel = "store" | "template" | "product";

interface SectionSettingsEditorProps {
  level: SectionLevel;
  /** The levels *below* this one, so the editor can show what a blank field inherits. */
  base: { global?: SectionLayer; template?: SectionLayer };
  /** This level's own overrides. */
  value: SectionOverrideInput[];
  onChange: (rows: SectionOverrideInput[]) => void;
  /** A pinned row of chips, one per section, for the page where the editor is the whole page (Page sections). */
  jumpChips?: boolean;
}

const LEVEL_KEY = { store: "global", template: "template", product: "product" } as const;
const AREA_LABEL = { accordion: "Beside the photos", block: "Full-width block", control: "Small control" } as const;
const SOURCE_LABEL: Record<SectionSource, string> = { product: "this product", template: "the template", global: "the store settings", default: "the default" };

export const layerOf = (rows: SectionOverrideInput[]): SectionLayer =>
  Object.fromEntries(rows.map((r) => [r.sectionKey, { enabled: r.enabled, sortOrder: r.sortOrder, title: r.title, content: r.content }]));

const CONTENT_HELP = {
  text: "Text customers see. Line breaks are kept; basic formatting is allowed.",
  lines: "One item per line.",
  video: "A YouTube or Vimeo link, or a direct https link to an .mp4 / .webm file.",
  none: "",
} as const;

/** Turn sections on or off, reorder them, retitle them and (for text sections) write their words — at one level of the
 * store → template → product cascade. Anything left blank inherits from the level below and says so. */
export function SectionSettingsEditor({ level, base, value, onChange, jumpChips }: SectionSettingsEditorProps) {
  const t = useUiWords();
  const layerKey = LEVEL_KEY[level];
  // What the page would do without this level's choices (to label "inherited from …"), and with them (the display order).
  const inherited = new Map(resolveSections(base).map((s) => [s.key, s]));
  const effective = resolveSections({ ...base, [layerKey]: layerOf(value) });
  const rowOf = (key: string) => value.find((r) => r.sectionKey === key);
  const hasOrder = value.some((r) => r.sortOrder != null);

  function patch(key: string, change: Partial<SectionOverrideInput>) {
    const current = rowOf(key) ?? { sectionKey: key as SectionOverrideInput["sectionKey"] };
    const next = { ...current, ...change } as SectionOverrideInput;
    const rest = value.filter((r) => r.sectionKey !== key);
    // A row that overrides nothing is dropped, so clearing every field really does mean "inherit".
    onChange(isEmptyOverride(next) ? rest : [...rest, next]);
  }

  function move(index: number, delta: number) {
    const order = effective.map((s) => s.key);
    const target = index + delta;
    if (target < 0 || target >= order.length) return;
    [order[index], order[target]] = [order[target]!, order[index]!];
    // Moving pins the whole order at this level (10, 20, …) — a single swap can't be expressed against inherited numbers.
    const rows = new Map(value.map((r) => [r.sectionKey as string, r]));
    order.forEach((key, i) => rows.set(key, { ...(rows.get(key) ?? { sectionKey: key as SectionOverrideInput["sectionKey"] }), sortOrder: (i + 1) * 10 } as SectionOverrideInput));
    onChange([...rows.values()]);
  }

  return (
    <div className="space-y-2" data-testid="section-settings">
      {jumpChips && <JumpChips aria-label={t("Sections")} sections={effective.map((s) => ({ id: `page-section-${s.key}`, label: t(s.label) }))} />}
      {hasOrder && (
        <button type="button" className="text-xs text-fg-muted underline hover:text-fg" onClick={() => onChange(value.map((r) => ({ ...r, sortOrder: null })).filter((r) => !isEmptyOverride(r)))}>
          <UiText>{level === "store" ? "Reset the order to the default" : "Reset the order to what it inherits"}</UiText>
        </button>
      )}
      <ol className="space-y-2">
        {effective.map((s, i) => {
          const row = rowOf(s.key);
          const base = inherited.get(s.key)!;
          const visibility = row?.enabled == null ? "" : String(row.enabled);
          const setHere = row != null && !isEmptyOverride(row);
          return (
            <li key={s.key} id={jumpChips ? `page-section-${s.key}` : undefined} className={cn("ui-jump-section rounded-lg border p-3", s.enabled ? "border-line-subtle bg-surface" : "border-dashed border-line bg-surface-muted/40")} data-section={s.key}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="flex flex-col">
                    <button type="button" onClick={() => move(i, -1)} disabled={i === 0} className="rounded text-fg-subtle hover:text-fg disabled:opacity-25 [@media(pointer:coarse)]:p-[15px]" aria-label={fill(t("Move {name} up"), { name: t(s.label) })}>
                      <ArrowUp size={14} />
                    </button>
                    <button type="button" onClick={() => move(i, 1)} disabled={i === effective.length - 1} className="rounded text-fg-subtle hover:text-fg disabled:opacity-25 [@media(pointer:coarse)]:p-[15px]" aria-label={fill(t("Move {name} down"), { name: t(s.label) })}>
                      <ArrowDown size={14} />
                    </button>
                  </div>
                  <div>
                    <p className={cn("text-sm font-medium", s.enabled ? "text-fg" : "text-fg-muted")}><UiText>{s.label}</UiText></p>
                    <p className="text-xs text-fg-subtle">
                      <UiText>{AREA_LABEL[s.area]}
                      {setHere ? " · set here" : ""}
                      {!setHere && level !== "store" && base.source.enabled !== "default" ? ` · from ${SOURCE_LABEL[base.source.enabled]}` : ""}</UiText>
                    </p>
                  </div>
                </div>
                <Select
                  value={visibility}
                  onChange={(e) => patch(s.key, { enabled: e.target.value === "" ? null : e.target.value === "true" })}
                  className="h-8 w-44 text-xs"
                  aria-label={fill(t("{name} visibility"), { name: t(s.label) })}
                >
                  <option value=""><UiText>{level === "store" ? (base.enabled ? "Default (shown)" : "Default (hidden)") : base.enabled ? "Inherit (shown)" : "Inherit (hidden)"}</UiText></option>
                  <option value="true"><UiText>Show</UiText></option>
                  <option value="false"><UiText>Hide</UiText></option>
                </Select>
              </div>

              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                <Input
                  value={row?.title ?? ""}
                  onChange={(e) => patch(s.key, { title: e.target.value })}
                  placeholder={`${t("Title")} — ${base.title}`}
                  className="h-8 text-xs"
                  aria-label={fill(t("{name} title"), { name: t(s.label) })}
                  maxLength={80}
                />
              </div>

              {s.contentType !== "none" && (
                <div className="mt-2">
                  {s.contentType === "video" ? (
                    <Input value={row?.content ?? ""} onChange={(e) => patch(s.key, { content: e.target.value })} placeholder="https://www.youtube.com/watch?v=…" className="h-8 text-xs" aria-label={fill(t("{name} link"), { name: t(s.label) })} />
                  ) : (
                    <Textarea
                      value={row?.content ?? ""}
                      onChange={(e) => patch(s.key, { content: e.target.value })}
                      rows={s.contentType === "lines" ? 3 : 2}
                      placeholder={base.content ? `${base.content.slice(0, 140)}${base.content.length > 140 ? "…" : ""}` : s.contentType === "lines" ? "One per line" : "Text"}
                      className="text-xs"
                      aria-label={fill(t("{name} text"), { name: t(s.label) })}
                    />
                  )}
                  <p className="mt-0.5 text-xs text-fg-subtle"><UiText>{CONTENT_HELP[s.contentType]}</UiText></p>
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
