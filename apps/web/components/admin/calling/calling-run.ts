/**
 * What this device did in calling mode lately: who was dialled and who was skipped. Calling mode is left and re-entered
 * all the time (an order to make, a look at the list, the back button); without this each return began at the top and
 * "dial by itself" rang the customer who had just been called (owner, 2026-12-20). Kept on the device for two hours.
 */
const KEY = "calling.run";
export const RUN_REMEMBER_MS = 2 * 3_600_000;

export type RunList = "dialled" | "skippedOrders" | "skippedLeads";
type Run = Record<RunList, Record<string, number>>;

const EMPTY: Run = { dialled: {}, skippedOrders: {}, skippedLeads: {} };

function read(now = Date.now()): Run {
  if (typeof window === "undefined") return EMPTY;
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) ?? "{}") as Partial<Run>;
    const fresh = (list: Record<string, number> | undefined) => Object.fromEntries(Object.entries(list ?? {}).filter(([, at]) => typeof at === "number" && now - at < RUN_REMEMBER_MS));
    return { dialled: fresh(raw.dialled), skippedOrders: fresh(raw.skippedOrders), skippedLeads: fresh(raw.skippedLeads) };
  } catch {
    return EMPTY;
  }
}

function write(run: Run): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(run));
  } catch {
    // Private mode or a full store: the run is simply not remembered.
  }
}

export function rememberInRun(list: RunList, id: string, now = Date.now()): void {
  const run = read(now);
  write({ ...run, [list]: { ...run[list], [id]: now } });
}

export function forgetRunList(list: RunList): void {
  write({ ...read(), [list]: {} });
}

/** Ids on a list, still within the two hours. */
export function runList(list: RunList, now = Date.now()): string[] {
  return Object.keys(read(now)[list]);
}

/** When this customer was last dialled from this device, if within the two hours. */
export function dialledAt(id: string, now = Date.now()): number | null {
  return read(now).dialled[id] ?? null;
}
