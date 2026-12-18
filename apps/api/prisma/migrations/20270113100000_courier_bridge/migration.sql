-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "courierCancelNote" TEXT,
ADD COLUMN     "courierCancelReasonId" INTEGER,
ADD COLUMN     "courierCancelRequestAt" TIMESTAMP(3),
ADD COLUMN     "courierCancelRequestId" TEXT,
ADD COLUMN     "courierCancelVerify" INTEGER,
ADD COLUMN     "courierReturnStatus" TEXT,
ADD COLUMN     "courierReturnStatusAt" TIMESTAMP(3),
ADD COLUMN     "courierUpdateExpect" JSONB;

-- AlterTable
ALTER TABLE "StoreSetting" ADD COLUMN     "steadfastPickupAddress" TEXT,
ADD COLUMN     "steadfastPickupAddressId" INTEGER,
ADD COLUMN     "steadfastPickupPhone" TEXT,
ADD COLUMN     "steadfastPickupStationId" INTEGER,
ADD COLUMN     "steadfastPickupStationName" TEXT;

-- CreateTable
CREATE TABLE "CourierReturnHandover" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'STEADFAST',
    "eventKey" TEXT NOT NULL,
    "acceptedAt" TIMESTAMP(3) NOT NULL,
    "itemCount" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CourierReturnHandover_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CourierReturnHandoverParcel" (
    "id" TEXT NOT NULL,
    "handoverId" TEXT NOT NULL,
    "consignmentId" TEXT NOT NULL,
    "invoice" TEXT,
    "trackingCode" TEXT,
    "orderId" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "resolvedNote" TEXT,
    "resolvedByAdminId" TEXT,

    CONSTRAINT "CourierReturnHandoverParcel_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CourierReturnHandover_eventKey_key" ON "CourierReturnHandover"("eventKey");

-- CreateIndex
CREATE INDEX "CourierReturnHandover_acceptedAt_idx" ON "CourierReturnHandover"("acceptedAt");

-- CreateIndex
CREATE INDEX "CourierReturnHandoverParcel_consignmentId_idx" ON "CourierReturnHandoverParcel"("consignmentId");

-- CreateIndex
CREATE INDEX "CourierReturnHandoverParcel_orderId_idx" ON "CourierReturnHandoverParcel"("orderId");

-- CreateIndex
CREATE UNIQUE INDEX "CourierReturnHandoverParcel_handoverId_consignmentId_key" ON "CourierReturnHandoverParcel"("handoverId", "consignmentId");

-- AddForeignKey
ALTER TABLE "CourierReturnHandoverParcel" ADD CONSTRAINT "CourierReturnHandoverParcel_handoverId_fkey" FOREIGN KEY ("handoverId") REFERENCES "CourierReturnHandover"("id") ON DELETE CASCADE ON UPDATE CASCADE;

