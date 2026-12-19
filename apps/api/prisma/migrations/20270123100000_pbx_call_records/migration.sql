-- IP Call BD call log: every call on the line, with its recording link (additive only).
ALTER TABLE "PhoneCall" ADD COLUMN "agentExtension" VARCHAR(20);

CREATE TABLE "PbxCallRecord" (
    "id" INTEGER NOT NULL,
    "direction" VARCHAR(3) NOT NULL,
    "phone" VARCHAR(32) NOT NULL,
    "agent" VARCHAR(20),
    "status" VARCHAR(20) NOT NULL,
    "durationSec" INTEGER NOT NULL,
    "callAt" TIMESTAMP(3) NOT NULL,
    "recordingUrl" TEXT,
    "phoneCallId" TEXT,
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PbxCallRecord_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PbxCallRecord_phoneCallId_idx" ON "PbxCallRecord"("phoneCallId");
CREATE INDEX "PbxCallRecord_callAt_idx" ON "PbxCallRecord"("callAt");

ALTER TABLE "PbxCallRecord" ADD CONSTRAINT "PbxCallRecord_phoneCallId_fkey" FOREIGN KEY ("phoneCallId") REFERENCES "PhoneCall"("id") ON DELETE SET NULL ON UPDATE CASCADE;
