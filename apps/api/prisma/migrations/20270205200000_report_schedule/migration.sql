-- A saved report sent to one person each morning, each Saturday or on the 1st (docs/OWN_REPORTS.md).
CREATE TABLE "ReportSchedule" (
    "id" TEXT NOT NULL,
    "adminId" TEXT NOT NULL,
    "viewId" TEXT NOT NULL,
    "every" VARCHAR(10) NOT NULL,
    "lastSentOn" VARCHAR(10),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReportSchedule_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ReportSchedule_adminId_viewId_key" ON "ReportSchedule"("adminId", "viewId");
CREATE INDEX "ReportSchedule_viewId_idx" ON "ReportSchedule"("viewId");
ALTER TABLE "ReportSchedule" ADD CONSTRAINT "ReportSchedule_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "AdminUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReportSchedule" ADD CONSTRAINT "ReportSchedule_viewId_fkey" FOREIGN KEY ("viewId") REFERENCES "SavedView"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A bell row for one person. Empty: for everyone who may see its type, as before.
ALTER TABLE "Notification" ADD COLUMN "adminId" TEXT;
CREATE INDEX "Notification_adminId_idx" ON "Notification"("adminId");
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "AdminUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;
