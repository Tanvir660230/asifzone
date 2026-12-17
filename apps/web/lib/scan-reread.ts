/**
 * One label, read again moments later, is the same packet: a Steadfast label carries a QR and a barcode for one parcel
 * and the camera reads both, and a label held in front of the camera keeps reading. The same order read again after a
 * pause, or after another parcel, is a second packet carrying a copy of the label (a printer that printed a page twice):
 * the scanners stop on it instead of staying quiet (Tahafi, 2026-12-17: one label went out on two packets).
 */
export const SAME_LABEL_MS = 3000;

export interface LastRead {
  orderId: string;
  at: number;
}

/** True when this read is the same label read again (quiet); false when it is a new sighting of the order. */
export function isSameLabelReread(last: LastRead | null, orderId: string, now: number, windowMs = SAME_LABEL_MS): boolean {
  return Boolean(last && last.orderId === orderId && now - last.at >= 0 && now - last.at < windowMs);
}

/**
 * Recount before handover: every packet on the table is scanned once more. A parcel of the batch seen for the first
 * time is ticked; seen again (not a re-read) it is the second packet with the same label; a code outside the batch is
 * left to the normal scan.
 */
export type RecountAnswer = "checked" | "double" | "reread" | "not-in-batch";

export function recountScan(batch: ReadonlySet<string>, seen: ReadonlySet<string>, last: LastRead | null, orderId: string, now: number): RecountAnswer {
  if (!batch.has(orderId)) return "not-in-batch";
  if (isSameLabelReread(last, orderId, now)) return "reread";
  return seen.has(orderId) ? "double" : "checked";
}
