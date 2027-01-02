import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { offeredReasons, readReasonList, type ReasonListKey, type StaffReason } from "@clothing-brand/shared";
import { getReasonLists } from "@/lib/api/reason-lists";

export const REASON_LISTS_KEY = ["reason-lists"] as const;

/** The reasons to offer, in the store's order (Settings › Reasons). The built-in ones show until the list loads, and if it
 * can't, so nobody waits for it with a customer on the phone. */
export function useStaffReasons(list: ReasonListKey): StaffReason[] {
  const { data } = useQuery({ queryKey: REASON_LISTS_KEY, queryFn: getReasonLists, staleTime: 5 * 60_000 });
  return useMemo(() => offeredReasons(data?.lists[list]?.items ?? readReasonList(list, null)), [data, list]);
}
