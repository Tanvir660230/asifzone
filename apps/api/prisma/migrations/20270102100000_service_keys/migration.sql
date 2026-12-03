-- Service keys (domain/auth/service-keys.ts): a trusted program (the Tahafi chat app) sends confirmed chat orders and
-- reads their status without a staff session. Only the sha256 of a key is stored.
CREATE TABLE "ServiceKey" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "keyHash" TEXT NOT NULL,
    "prefix" TEXT NOT NULL,
    "adminId" TEXT NOT NULL,
    "lastUsedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ServiceKey_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ServiceKey_keyHash_key" ON "ServiceKey"("keyHash");
CREATE INDEX "ServiceKey_adminId_idx" ON "ServiceKey"("adminId");

ALTER TABLE "ServiceKey" ADD CONSTRAINT "ServiceKey_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "AdminUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;
