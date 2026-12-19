import { z } from "zod";

/**
 * ERP OS W4 — approval policies as configuration. A staff price cut (a negative price adjustment) above the owner's limit
 * does not change the order; it waits for someone with orders.approve_price_cut. Both limits empty = the policy is off.
 */
export interface PriceCutPolicy {
  /** Percent of the order's items subtotal. */
  priceCutPercent: number | null;
  /** Amount in major units. */
  priceCutAmount: number | null;
}

export const approvalPolicySchema = z.object({
  priceCutPercent: z.coerce.number().int().min(1, "At least 1%").max(100, "At most 100%").nullable(),
  priceCutAmount: z.coerce.number().min(1, "At least 1").max(1_000_000).nullable(),
});
export type ApprovalPolicyInput = z.infer<typeof approvalPolicySchema>;

export const priceApprovalDecisionSchema = z.object({
  note: z.string().trim().max(500).nullish(),
});

export function priceCutPolicyOn(policy: PriceCutPolicy | null | undefined): boolean {
  return Boolean(policy && (policy.priceCutPercent != null || policy.priceCutAmount != null));
}

/**
 * Whether moving the order's price adjustment from `previousAdjustment` to `requestedAdjustment` needs approval. The
 * whole resulting cut is measured (two small cuts can't add up past the limit). A surcharge, or a cut no bigger than the
 * one already on the order (say one the owner approved), never needs approval. Pure.
 */
export function priceCutNeedsApproval(requestedAdjustment: number, subtotal: number, policy: PriceCutPolicy | null | undefined, previousAdjustment = 0): boolean {
  if (!policy || !priceCutPolicyOn(policy)) return false;
  const cut = -requestedAdjustment;
  if (!(cut > 0)) return false;
  if (cut <= -previousAdjustment + 1e-9) return false;
  if (policy.priceCutAmount != null && cut > policy.priceCutAmount + 1e-9) return true;
  if (policy.priceCutPercent != null) {
    if (subtotal <= 0) return true;
    if ((cut / subtotal) * 100 > policy.priceCutPercent + 1e-9) return true;
  }
  return false;
}
