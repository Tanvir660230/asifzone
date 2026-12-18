-- Configuration change history (additive: a new table only).
CREATE TABLE "ConfigRevision" (
    "id" TEXT NOT NULL,
    "scope" VARCHAR(40) NOT NULL,
    "entityId" VARCHAR(64) NOT NULL DEFAULT 'singleton',
    "changes" JSONB NOT NULL,
    "adminId" TEXT,
    "restoredFromId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConfigRevision_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ConfigRevision_scope_entityId_createdAt_idx" ON "ConfigRevision"("scope", "entityId", "createdAt");

ALTER TABLE "ConfigRevision" ADD CONSTRAINT "ConfigRevision_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;
