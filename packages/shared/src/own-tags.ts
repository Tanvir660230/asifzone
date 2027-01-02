import { z } from "zod";

/**
 * The store's own tags for orders and customers (docs/OWN_TAGS.md): one managed list in Settings › Tags, so "VIP" and
 * "vip " can't both exist. Separate from a customer's computed tags (customerTagEnum), which nobody sets by hand. A tag is
 * never deleted: switched off, it is no longer offered, and orders and customers that carry it still show it.
 */
export const OWN_TAG_COLOURS = ["grey", "blue", "green", "amber", "red"] as const;
export type OwnTagColour = (typeof OWN_TAG_COLOURS)[number];
export const OWN_TAG_USES = ["both", "orders", "customers"] as const;
export type OwnTagUse = (typeof OWN_TAG_USES)[number];
export type TaggedKind = Exclude<OwnTagUse, "both">;

export const OWN_TAG_NAME_MAX = 30;
export const OWN_TAGS_MAX = 40;

/** What an order or customer row carries. */
export interface OwnTagChip {
  id: string;
  name: string;
  colour: OwnTagColour;
}

export interface OwnTag extends OwnTagChip {
  usedOn: OwnTagUse;
  hidden: boolean;
}

/** `version` changes with every save: a page opened before someone else's change can't overwrite it. */
export interface OwnTagList {
  tags: OwnTag[];
  version: string;
}

const tagId = z.string().regex(/^own_[a-z0-9]{6,32}$/);
const ownTagSchema = z.object({
  id: tagId,
  name: z.string().trim().min(2, "Write each tag in at least 2 letters").max(OWN_TAG_NAME_MAX),
  colour: z.enum(OWN_TAG_COLOURS),
  usedOn: z.enum(OWN_TAG_USES),
  hidden: z.boolean(),
});
export const updateOwnTagsSchema = z.object({ tags: z.array(ownTagSchema).max(OWN_TAGS_MAX), version: z.string().max(64) });
export type UpdateOwnTagsInput = z.infer<typeof updateOwnTagsSchema>;

export const applyOwnTagsSchema = z
  .object({
    ids: z.array(z.string().min(1).max(64)).min(1).max(500),
    add: z.array(tagId).max(OWN_TAGS_MAX).default([]),
    remove: z.array(tagId).max(OWN_TAGS_MAX).default([]),
  })
  .refine((v) => v.add.length + v.remove.length > 0, "Choose a tag")
  .refine((v) => !v.add.some((id) => v.remove.includes(id)), "A tag can't be added and removed at once");
export type ApplyOwnTagsInput = z.infer<typeof applyOwnTagsSchema>;

const tidy = (name: string) => name.trim().replace(/\s+/g, " ");

/** The list after an edit, in the order sent. A tag the edit leaves out is switched off, never lost. */
export function mergeOwnTags(current: readonly OwnTag[], next: readonly OwnTag[]): { tags: OwnTag[] } | { problem: string } {
  const tags = next.map((t) => ({ ...t, name: tidy(t.name) }));
  const ids = new Set(tags.map((t) => t.id));
  if (ids.size !== tags.length) return { problem: "The same tag is in the list twice" };
  tags.push(...current.filter((t) => !ids.has(t.id)).map((t) => ({ ...t, hidden: true })));
  if (tags.length > OWN_TAGS_MAX) return { problem: `A store can have ${OWN_TAGS_MAX} tags at most` };
  const names = new Map<string, OwnTag>();
  for (const t of tags) {
    const twin = names.get(t.name.toLowerCase());
    if (twin) return { problem: twin.hidden || t.hidden ? `"${t.name}" is already in the list, switched off. Switch it on instead` : `"${t.name}" is in the list twice` };
    names.set(t.name.toLowerCase(), t);
  }
  return { tags };
}

/** The tags to offer on an order or on a customer. */
export function offeredOwnTags<T extends Pick<OwnTag, "hidden" | "usedOn">>(tags: readonly T[], kind: TaggedKind): T[] {
  return tags.filter((t) => !t.hidden && (t.usedOn === "both" || t.usedOn === kind));
}
