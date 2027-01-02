import { billUnitsNeeded, readBillUnitsCheck } from "@clothing-brand/shared";
import { getSettings } from "../../modules/settings/settings.service";
import { financeError } from "../finance/finance-values";

/** Refuses a purchase without the bill's unit count when the store asks for it (packages/shared bill-check.ts). A count that
 * was given is compared with the lines by the schema, whatever the store chose. */
export async function assertBillUnits(input: { documentTotal?: number | null; lines: unknown[] }): Promise<void> {
  if (input.documentTotal != null) return;
  const rule = readBillUnitsCheck((await getSettings()).billUnitsCheck);
  if (billUnitsNeeded(rule, input.lines.length)) throw financeError(400, "BILL_UNITS_REQUIRED", "Enter the total units printed on the bill, so the items can be checked against it");
}
