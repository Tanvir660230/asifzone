-- Settings > Your fields: the store's own fields on orders and customers. Additive only.
CREATE TABLE "OwnField" (
    "id" VARCHAR(40) NOT NULL,
    "name" VARCHAR(40) NOT NULL,
    "type" VARCHAR(10) NOT NULL,
    "place" VARCHAR(10) NOT NULL,
    "choices" JSONB NOT NULL DEFAULT '[]',
    "inList" BOOLEAN NOT NULL DEFAULT false,
    "hidden" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "OwnField_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "OrderOwnField" (
    "orderId" TEXT NOT NULL,
    "fieldId" VARCHAR(40) NOT NULL,
    "value" VARCHAR(300) NOT NULL,
    "setById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "OrderOwnField_pkey" PRIMARY KEY ("orderId", "fieldId")
);
CREATE TABLE "CustomerOwnField" (
    "customerId" TEXT NOT NULL,
    "fieldId" VARCHAR(40) NOT NULL,
    "value" VARCHAR(300) NOT NULL,
    "setById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CustomerOwnField_pkey" PRIMARY KEY ("customerId", "fieldId")
);
CREATE INDEX "OrderOwnField_fieldId_value_idx" ON "OrderOwnField"("fieldId", "value");
CREATE INDEX "CustomerOwnField_fieldId_value_idx" ON "CustomerOwnField"("fieldId", "value");
ALTER TABLE "OrderOwnField" ADD CONSTRAINT "OrderOwnField_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OrderOwnField" ADD CONSTRAINT "OrderOwnField_fieldId_fkey" FOREIGN KEY ("fieldId") REFERENCES "OwnField"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CustomerOwnField" ADD CONSTRAINT "CustomerOwnField_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CustomerOwnField" ADD CONSTRAINT "CustomerOwnField_fieldId_fkey" FOREIGN KEY ("fieldId") REFERENCES "OwnField"("id") ON DELETE CASCADE ON UPDATE CASCADE;
