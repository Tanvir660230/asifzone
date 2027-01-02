import { useQuery } from "@tanstack/react-query";
import type { OwnTag } from "@clothing-brand/shared";
import { getOwnTags } from "@/lib/api/own-tags";

export const OWN_TAGS_KEY = ["own-tags"] as const;
const NONE: OwnTag[] = [];

/** Every tag of the store, hidden ones included; empty until loaded. */
export function useOwnTags(): OwnTag[] {
  return useQuery({ queryKey: OWN_TAGS_KEY, queryFn: getOwnTags, staleTime: 5 * 60_000 }).data?.tags ?? NONE;
}
