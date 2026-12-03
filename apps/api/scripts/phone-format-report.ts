/**
 * Phone format report (2026-12-03 plan, "old data"): for every phone column in the ERP, how many values are already a
 * BD mobile in the saved 01XXXXXXXXX form, how many the shared rule can fold into it (+880, spaces, Bangla digits, two
 * numbers), and how many it cannot read. Counts only — no number is printed. Read-only: nothing is written.
 *
 *   pnpm --filter api exec tsx scripts/phone-format-report.ts            (DATABASE_URL of the store to report on)
 *
 * Fixing what it finds goes through the app with the owner's yes, never a bulk UPDATE from here.
 */
import { PrismaClient } from "@prisma/client";
import { parseBdPhone, PHONE_REGEX } from "@clothing-brand/shared";

const prisma = new PrismaClient();

/** [label, table, column] — every phone column in schema.prisma. */
const COLUMNS: Array<[string, string, string]> = [
  ["Orders — phone", "Order", "customerPhone"],
  ["Orders — other number", "Order", "altPhone"],
  ["Customers", "Customer", "phone"],
  ["Addresses", "Address", "phone"],
  ["Incomplete orders", "CheckoutLead", "phone"],
  ["Inbox", "Conversation", "phone"],
  ["Claims", "CustomerClaim", "phone"],
  ["Feedback", "Feedback", "phone"],
  ["Calls", "PhoneCall", "phone"],
  ["Suppliers", "Supplier", "phone"],
  ["Partners", "Partner", "phone"],
  ["Staff", "Employee", "phone"],
];

interface Row {
  value: string;
  n: bigint;
}

async function main() {
  const report: Array<Record<string, string | number>> = [];
  for (const [label, table, column] of COLUMNS) {
    // Identifiers come from the fixed list above, never from input.
    const rows = await prisma.$queryRawUnsafe<Row[]>(
      `SELECT "${column}" AS value, count(*) AS n FROM "${table}" WHERE "${column}" IS NOT NULL AND "${column}" <> '' GROUP BY 1`,
    );
    const counts = { saved: 0, foldable: 0, twoNumbers: 0, problems: {} as Record<string, number> };
    let total = 0;
    for (const { value, n } of rows) {
      const count = Number(n);
      total += count;
      if (PHONE_REGEX.test(value)) counts.saved += count;
      else {
        const reading = parseBdPhone(value);
        if (reading.phone) {
          counts.foldable += count;
          if (reading.alt) counts.twoNumbers += count;
        } else {
          const key = reading.problem ?? "invalid";
          counts.problems[key] = (counts.problems[key] ?? 0) + count;
        }
      }
    }
    report.push({
      column: label,
      total,
      "already 01XXXXXXXXX": counts.saved,
      "can be folded": counts.foldable,
      "of which two numbers": counts.twoNumbers,
      "cannot be read": Object.values(counts.problems).reduce((a, b) => a + b, 0),
      problems: Object.entries(counts.problems).map(([k, v]) => `${k} ${v}`).join(", ") || "-",
    });
  }
  console.table(report);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
