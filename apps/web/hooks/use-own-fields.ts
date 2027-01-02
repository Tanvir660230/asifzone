import { useQuery } from "@tanstack/react-query";
import type { OwnField } from "@clothing-brand/shared";
import { getOwnFields } from "@/lib/api/own-fields";

export const OWN_FIELDS_KEY = ["own-fields"] as const;
const NONE: OwnField[] = [];

/** Every field of the store, switched-off ones included; empty until loaded. */
export function useOwnFields(): OwnField[] {
  return useQuery({ queryKey: OWN_FIELDS_KEY, queryFn: getOwnFields, staleTime: 5 * 60_000 }).data?.fields ?? NONE;
}
