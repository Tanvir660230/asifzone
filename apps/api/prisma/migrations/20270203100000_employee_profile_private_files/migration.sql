-- AlterTable
ALTER TABLE "Employee" ADD COLUMN     "address" TEXT,
ADD COLUMN     "emergencyContactName" TEXT,
ADD COLUMN     "emergencyContactPhone" TEXT,
ADD COLUMN     "nidNumber" TEXT,
ADD COLUMN     "photoFileId" TEXT;

-- CreateTable
CREATE TABLE "PrivateFile" (
    "id" TEXT NOT NULL,
    "ownerType" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "label" TEXT,
    "originalName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "uploadedByAdminId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PrivateFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PrivateFileBlob" (
    "fileId" TEXT NOT NULL,
    "data" BYTEA NOT NULL,

    CONSTRAINT "PrivateFileBlob_pkey" PRIMARY KEY ("fileId")
);

-- CreateIndex
CREATE INDEX "PrivateFile_ownerType_ownerId_idx" ON "PrivateFile"("ownerType", "ownerId");

-- AddForeignKey
ALTER TABLE "PrivateFileBlob" ADD CONSTRAINT "PrivateFileBlob_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "PrivateFile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

