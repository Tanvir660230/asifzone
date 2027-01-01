-- Month-end: what a bank or wallet showed on a day, typed in and compared with the books. Additive only; moves no money.
CREATE TABLE "BalanceCheck" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "financialAccountId" TEXT NOT NULL,
    "asOf" DATE NOT NULL,
    "stated" DECIMAL(18,2) NOT NULL,
    "expected" DECIMAL(18,2) NOT NULL,
    "note" TEXT,
    "checkedByAdminId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BalanceCheck_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "BalanceCheck_financialAccountId_asOf_idx" ON "BalanceCheck"("financialAccountId", "asOf");
ALTER TABLE "BalanceCheck" ADD CONSTRAINT "BalanceCheck_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "FinanceBusiness"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BalanceCheck" ADD CONSTRAINT "BalanceCheck_financialAccountId_fkey" FOREIGN KEY ("financialAccountId") REFERENCES "FinancialAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
