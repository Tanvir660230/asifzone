-- Human-use track step 3: a bonus or a one-time deduction as its own record (one employee, one month).
-- CreateEnum
CREATE TYPE "PayAdjustmentType" AS ENUM ('BONUS', 'DEDUCTION');

-- CreateTable
CREATE TABLE "PayAdjustment" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "type" "PayAdjustmentType" NOT NULL,
    "componentId" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "periodKey" TEXT NOT NULL,
    "note" TEXT,
    "createdByAdminId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelledAt" TIMESTAMP(3),
    "cancelledByAdminId" TEXT,

    CONSTRAINT "PayAdjustment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PayAdjustment_employeeId_periodKey_idx" ON "PayAdjustment"("employeeId", "periodKey");

-- CreateIndex
CREATE INDEX "PayAdjustment_businessId_periodKey_idx" ON "PayAdjustment"("businessId", "periodKey");

-- AddForeignKey
ALTER TABLE "PayAdjustment" ADD CONSTRAINT "PayAdjustment_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayAdjustment" ADD CONSTRAINT "PayAdjustment_componentId_fkey" FOREIGN KEY ("componentId") REFERENCES "PayComponent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
