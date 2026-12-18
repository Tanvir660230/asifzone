-- AlterEnum
ALTER TYPE "AdSignalKind" ADD VALUE 'PURCHASE';

-- AlterTable
ALTER TABLE "Conversation" ADD COLUMN     "adId" TEXT,
ADD COLUMN     "adReferredAt" TIMESTAMP(3),
ADD COLUMN     "ctwaClid" TEXT;

