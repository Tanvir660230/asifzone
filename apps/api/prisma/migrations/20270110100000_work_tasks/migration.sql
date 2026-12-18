-- My work (ERP redesign 2026-12-17): follow-ups with an owner and a due day, on any record. Additive.
CREATE TABLE "WorkTask" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "note" TEXT,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "assigneeId" TEXT,
    "role" "AdminRole",
    "subjectType" TEXT,
    "subjectId" TEXT,
    "subjectLabel" TEXT,
    "doneAt" TIMESTAMP(3),
    "doneById" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "WorkTask_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "WorkTask_doneAt_dueAt_idx" ON "WorkTask"("doneAt", "dueAt");
CREATE INDEX "WorkTask_assigneeId_doneAt_idx" ON "WorkTask"("assigneeId", "doneAt");
CREATE INDEX "WorkTask_subjectType_subjectId_idx" ON "WorkTask"("subjectType", "subjectId");
ALTER TABLE "WorkTask" ADD CONSTRAINT "WorkTask_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "WorkTask" ADD CONSTRAINT "WorkTask_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "AdminUser"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
