/**
 * Which of the requests behind an admin page failed, so the page can say so instead of looking empty.
 *
 * Every page sits inside the same frame (menu badges, the calls line, the month chip), whose requests are running too.
 * Those are marked with FRAME_QUERY: a badge that didn't load is not a part of the page.
 */
export const FRAME_QUERY = { frame: true } as const;

export interface RequestState {
  state: { status: string; fetchStatus: string; error: unknown };
  observers: { options: { meta?: Record<string, unknown> } }[];
}

/** No permission, or a record that is gone, is an answer and not a failure: those parts say so themselves. */
const ANSWERED = [401, 403, 404];
function statusOf(error: unknown): unknown {
  return typeof error === "object" && error !== null && "status" in error ? error.status : undefined;
}

export function failedParts<T extends RequestState>(requests: T[]): T[] {
  return requests.filter(
    (q) =>
      q.state.status === "error" &&
      q.state.fetchStatus === "idle" &&
      !ANSWERED.includes(statusOf(q.state.error) as number) &&
      !(q.observers.length > 0 && q.observers.every((o) => o.options.meta?.frame === true)),
  );
}

// How many "couldn't load this — Try again" panels (ErrorState) are on screen. When every failed request already has
// one, the line at the top of the page would only repeat it.
let panels = 0;
const listeners = new Set<() => void>();
export function errorPanelShown(): () => void {
  panels += 1;
  listeners.forEach((l) => l());
  return () => {
    panels -= 1;
    listeners.forEach((l) => l());
  };
}
export const errorPanels = {
  count: () => panels,
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
};
