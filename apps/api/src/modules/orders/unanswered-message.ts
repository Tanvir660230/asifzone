import { unansweredCallMessage, type UnansweredCallMessage } from "@clothing-brand/shared";
import { env } from "../../config/env";
import { getSettings } from "../settings/settings.service";
import { getSmsSettings } from "../sms-settings/sms-settings.service";
import { selfConfirmCode } from "./self-confirm-code";

/** The message after an unanswered confirmation call: one wording for the automatic SMS and the call card's buttons. Null
 * once the order is no longer waiting for confirmation. The link is the order-placed SMS's own, when the store has it on. */
export async function unansweredMessageFor(order: { orderNumber: string; customerName: string; status: string; paymentMethod: string; deletedAt: Date | null }): Promise<UnansweredCallMessage | null> {
  if (order.status !== "PENDING" || order.deletedAt) return null;
  const [store, sms] = await Promise.all([getSettings(), getSmsSettings()]);
  const linkOn = sms.customerSelfConfirmEnabled && order.paymentMethod === "COD";
  return unansweredCallMessage({
    storeName: store.storeName,
    customerName: order.customerName,
    orderNumber: order.orderNumber,
    confirmLink: linkOn ? `${env.webOrigin.replace(/\/$/, "")}/c/${selfConfirmCode(order.orderNumber)}` : null,
  });
}
