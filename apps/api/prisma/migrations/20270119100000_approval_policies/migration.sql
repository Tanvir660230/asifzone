-- ERP OS W4: approval policies (owner-only config) and price-cut approval requests. Additive only.
CREATE TYPE "PriceApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN');

CREATE TABLE "ApprovalPolicy" (
    "id" TEXT NOT NULL DEFAULT 'singleton',
    "priceCutPercent" INTEGER,
    "priceCutAmount" DECIMAL(10,2),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ApprovalPolicy_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PriceApproval" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "orderNumber" VARCHAR(40) NOT NULL,
    "status" "PriceApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "requestedAdjustment" DECIMAL(10,2) NOT NULL,
    "previousAdjustment" DECIMAL(10,2) NOT NULL,
    "subtotal" DECIMAL(10,2) NOT NULL,
    "totalBefore" DECIMAL(10,2) NOT NULL,
    "note" VARCHAR(500),
    "requestedByAdminId" TEXT,
    "requestedByName" VARCHAR(120),
    "decidedByAdminId" TEXT,
    "decidedByName" VARCHAR(120),
    "decidedAt" TIMESTAMP(3),
    "decisionNote" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PriceApproval_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PriceApproval_status_createdAt_idx" ON "PriceApproval"("status", "createdAt");
CREATE INDEX "PriceApproval_orderId_status_idx" ON "PriceApproval"("orderId", "status");
