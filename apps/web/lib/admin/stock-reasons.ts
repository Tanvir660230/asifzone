/** Why a stock number changed, in the words the whole admin uses. */
const STOCK_REASON: Record<string, string> = {
  ORDER: "Order",
  CANCELLATION: "Cancelled",
  RETURN: "Return",
  RESTOCK: "Restock",
  ADJUSTMENT: "Adjustment",
  IMPORT: "Import",
  DAMAGED: "Damaged",
  LOST: "Lost",
  PURCHASE_RECEIPT: "Received from a supplier",
  PURCHASE_RETURN: "Sent back to a supplier",
  PRODUCTION_ISSUE: "Material used to make something",
  PRODUCTION_RETURN: "Material put back",
  PRODUCTION_RECEIPT: "Made and put in stock",
  PACKAGING_USE: "Packing used for parcels",
};

export const stockReasonLabel = (reason: string): string => STOCK_REASON[reason] ?? reason;
