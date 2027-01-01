-- Staff leave: what was asked for and decided, the store's closed days, and the paid leave a person gets in a year.
CREATE TYPE "LeaveRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REFUSED', 'CANCELLED');

ALTER TABLE "PayrollRule" ADD COLUMN "paidLeaveDays" INTEGER,
ADD COLUMN "weeklyOffDays" INTEGER[] DEFAULT ARRAY[]::INTEGER[];

CREATE TABLE "LeaveRequest" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "type" "AttendanceStatus" NOT NULL,
    "fromDate" DATE NOT NULL,
    "toDate" DATE NOT NULL,
    "days" INTEGER NOT NULL,
    "reason" TEXT,
    "status" "LeaveRequestStatus" NOT NULL DEFAULT 'PENDING',
    "createdByAdminId" TEXT,
    "decidedByAdminId" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeaveRequest_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "StoreHoliday" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StoreHoliday_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "LeaveRequest_businessId_fromDate_idx" ON "LeaveRequest"("businessId", "fromDate");
CREATE INDEX "LeaveRequest_employeeId_fromDate_idx" ON "LeaveRequest"("employeeId", "fromDate");
CREATE UNIQUE INDEX "StoreHoliday_businessId_date_key" ON "StoreHoliday"("businessId", "date");

ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
