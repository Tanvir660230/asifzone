/** Calling mode's two queues: orders waiting for their confirmation call, and incomplete orders (checkout leads). */
export type CallingQueue = "orders" | "leads";

export const CALLING_MODE_PATH = "/admin/orders/calling";

export function callingModeHref(queue: CallingQueue = "orders"): string {
  return queue === "orders" ? CALLING_MODE_PATH : `${CALLING_MODE_PATH}?queue=${queue}`;
}

/** Only an admin path is followed back after a New order from calling mode — never another site. */
export function safeAdminReturn(value: string | null | undefined): string | null {
  if (!value || !value.startsWith("/admin/") || value.startsWith("//") || value.includes("\\")) return null;
  return value;
}
