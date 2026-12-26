import { doorCollectionLooksRefused, type BulkReceiveParcelsInput, type BulkReceiveRow } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { AppError } from "../../lib/app-error";
import { courierPaidOutFor } from "../../domain/payments/payment-ledger.service";
import type { AdminIdentity } from "../../domain/auth/authorization";
import { getParcelView, receiveParcel } from "./parcel-receive.service";

type Viewer = Pick<AdminIdentity, "adminId" | "permissions">;

/**
 * Many returned parcels at once (docs/ORDER_OPERATIONS.md "Receive and inspect"): every unit still out comes back in the
 * same condition, the customer kept nothing. Each parcel goes through the same receiveParcel as the scanner (one
 * transaction, one receipt, stock only for what is in hand), so nothing here has rules of its own except which parcels
 * qualify. A parcel is left for a person — never guessed — when:
 *   - there is nothing to receive (already back, delivered, cancelled before shipping),
 *   - the courier collected at least the price of one of its items, or more than a refused parcel's charge
 *     (doorCollectionLooksRefused) — the customer may have kept something, perhaps at a price agreed at the door: which
 *     item is a person's call, on the receive screen.
 * A parcel whose items were counted after it was scanned back is received as good only with `alreadyCounted` answered, so
 * a piece the count already found isn't added a second time.
 * `dryRun` answers the same rows without receiving anything (the preview). Money is never recorded here: a refused
 * parcel's return charge settles from the courier's payout by itself.
 */
export async function bulkReceiveParcels(input: BulkReceiveParcelsInput, viewer: Viewer, batchKey: string): Promise<{ rows: BulkReceiveRow[] }> {
  const rows: BulkReceiveRow[] = [];
  for (const orderId of [...new Set(input.orderIds)]) {
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      select: { orderNumber: true, courierCollectedAmount: true, deletedAt: true, total: true, shippingFee: true, items: { select: { priceSnapshot: true } } },
    });
    if (!order || order.deletedAt) {
      rows.push({ orderId, orderNumber: order?.orderNumber ?? null, customerName: null, items: [], action: "SKIP", units: 0, collected: null, countedOn: null, countedUnits: 0, reason: "Order not found" });
      continue;
    }
    const view = await getParcelView(orderId, viewer);
    const decides = view.receive.mode === "DECIDE_OUTCOME" || view.receive.mode === "RECONCILE";
    const stillOut = (l: (typeof view.lines)[number]) => (decides ? l.ordered - l.received : l.awaiting);
    // Nothing left to come back: the row still says what the parcel was.
    const shown = view.lines.some((l) => stillOut(l) > 0) ? stillOut : (l: (typeof view.lines)[number]) => l.ordered;
    const base = {
      orderId,
      orderNumber: order.orderNumber,
      customerName: view.customerName,
      items: view.lines.map((l) => ({ name: l.name, size: l.size, color: l.color, units: shown(l) })).filter((l) => l.units > 0),
    };
    if (view.receive.mode === "NOTHING") {
      rows.push({ ...base, action: "SKIP", units: 0, collected: null, countedOn: null, countedUnits: 0, reason: view.receive.message });
      continue;
    }
    // Marked delivered: reversing the sale is a person's decision, one parcel at a time.
    if (view.receive.mode === "NOT_DELIVERED") {
      rows.push({ ...base, action: "SKIP", units: 0, collected: null, countedOn: null, countedUnits: 0, reason: "Marked delivered — open it on its own to mark it not delivered" });
      continue;
    }
    const lines = view.lines
      .map((l) => ({ orderItemId: l.orderItemId, units: stillOut(l) }))
      .filter((l) => l.units > 0);
    const units = lines.reduce((s, l) => s + l.units, 0);
    if (!units) {
      rows.push({ ...base, action: "SKIP", units: 0, collected: null, countedOn: null, countedUnits: 0, reason: "Nothing is still out for this parcel" });
      continue;
    }
    // The customer said something was wrong with an item (torn, stain…): a person checks it — never "all good" in bulk.
    if (input.condition === "GOOD" && view.reportedIssues.length > 0) {
      const what = view.reportedIssues.map((i) => i.kindLabel.toLowerCase()).join(", ");
      rows.push({ ...base, action: "SKIP", units, collected: null, countedOn: null, countedUnits: 0, reason: `The customer reported a problem (${what}) — check it on its own.` });
      continue;
    }
    // Counted on the shelf after it was scanned back: received as good only with a person's answer (alreadyCounted).
    const countedIds = new Set(view.countedSince?.orderItemIds ?? []);
    const countedUnits = input.condition === "GOOD" ? lines.reduce((s, l) => s + (countedIds.has(l.orderItemId) ? l.units : 0), 0) : 0;
    const countedOn = countedUnits > 0 ? view.countedSince!.at : null;
    const paidOut = await courierPaidOutFor(prisma, orderId);
    const collectedDec = paidOut ?? order.courierCollectedAmount;
    const collected = collectedDec === null ? null : Number(collectedDec);
    const cheapest = Math.min(...order.items.map((i) => Number(i.priceSnapshot)));
    // More than a refusal's charge came in (the shared rule: above the delivery charge and a quarter of the order), or as
    // much as an item: the customer may have kept something, possibly at a price agreed at the door.
    const moreThanACharge = collected !== null && collected > 0 && !doorCollectionLooksRefused(collected, Number(order.total), Number(order.shippingFee));
    if (decides && collected !== null && collected > 0 && (collected >= cheapest || moreThanACharge)) {
      rows.push({ ...base, action: "SKIP", units, collected, countedOn, countedUnits, reason: `The courier collected ${collected} — the customer may have kept an item. Receive it on its own.` });
      continue;
    }
    if (input.dryRun) {
      rows.push({ ...base, action: "RECEIVE", units, collected, countedOn, countedUnits, reason: null });
      continue;
    }
    if (countedOn && input.alreadyCounted === undefined) {
      rows.push({ ...base, action: "SKIP", units, collected, countedOn, countedUnits, reason: "Counted since it was scanned back — say whether that count included it" });
      continue;
    }
    try {
      await receiveParcel(
        {
          orderId,
          version: view.version,
          outcome: view.receive.mode === "DECIDE_OUTCOME" ? "FULL_RETURN" : undefined,
          note: input.note ?? null,
          ...(countedOn ? { alreadyCounted: input.alreadyCounted } : {}),
          lines: lines.map((l) => ({
            orderItemId: l.orderItemId,
            kept: 0,
            good: input.condition === "GOOD" ? l.units : 0,
            damaged: input.condition === "DAMAGED" ? l.units : 0,
            missing: 0,
            wrong: 0,
            other: 0,
          })),
        },
        viewer,
        `${batchKey}:${orderId}`,
      );
      rows.push({ ...base, action: "RECEIVED", units, collected, countedOn, countedUnits, reason: null });
    } catch (err) {
      rows.push({ ...base, action: "FAILED", units, collected, countedOn, countedUnits, reason: err instanceof AppError ? err.message : "Could not receive this parcel" });
    }
  }
  return { rows };
}
