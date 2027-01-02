-- Roles a store makes itself (docs/OWN_ROLES.md). Nobody has one until an owner gives it.
CREATE TABLE "OwnRole" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameKey" TEXT NOT NULL,
    "basedOn" "AdminRole" NOT NULL,
    "permissions" TEXT[] NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "OwnRole_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "OwnRole_not_owner" CHECK ("basedOn" <> 'OWNER')
);
CREATE UNIQUE INDEX "OwnRole_nameKey_key" ON "OwnRole"("nameKey");

ALTER TABLE "AdminUser" ADD COLUMN "ownRoleId" TEXT;
ALTER TABLE "AdminInvite" ADD COLUMN "ownRoleId" TEXT;

-- RESTRICT: removing a role in use would silently give its people the fuller built-in role underneath.
ALTER TABLE "AdminUser" ADD CONSTRAINT "AdminUser_ownRoleId_fkey" FOREIGN KEY ("ownRoleId") REFERENCES "OwnRole"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AdminInvite" ADD CONSTRAINT "AdminInvite_ownRoleId_fkey" FOREIGN KEY ("ownRoleId") REFERENCES "OwnRole"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- An owner is always a full owner.
ALTER TABLE "AdminUser" ADD CONSTRAINT "AdminUser_owner_has_no_own_role" CHECK ("role" <> 'OWNER' OR "ownRoleId" IS NULL);
ALTER TABLE "AdminInvite" ADD CONSTRAINT "AdminInvite_owner_has_no_own_role" CHECK ("role" <> 'OWNER' OR "ownRoleId" IS NULL);
CREATE INDEX "AdminUser_ownRoleId_idx" ON "AdminUser"("ownRoleId");
CREATE INDEX "AdminInvite_ownRoleId_idx" ON "AdminInvite"("ownRoleId");
