-- Settings > Tags: the store's own tags for orders and customers. Additive only.
CREATE TABLE "OwnTag" (
    "id" VARCHAR(40) NOT NULL,
    "name" VARCHAR(30) NOT NULL,
    "colour" VARCHAR(10) NOT NULL,
    "usedOn" VARCHAR(10) NOT NULL,
    "hidden" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "OwnTag_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "OrderOwnTag" (
    "orderId" TEXT NOT NULL,
    "tagId" VARCHAR(40) NOT NULL,
    "addedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OrderOwnTag_pkey" PRIMARY KEY ("orderId", "tagId")
);
CREATE TABLE "CustomerOwnTag" (
    "customerId" TEXT NOT NULL,
    "tagId" VARCHAR(40) NOT NULL,
    "addedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CustomerOwnTag_pkey" PRIMARY KEY ("customerId", "tagId")
);
CREATE INDEX "OrderOwnTag_tagId_idx" ON "OrderOwnTag"("tagId");
CREATE INDEX "CustomerOwnTag_tagId_idx" ON "CustomerOwnTag"("tagId");
ALTER TABLE "OrderOwnTag" ADD CONSTRAINT "OrderOwnTag_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OrderOwnTag" ADD CONSTRAINT "OrderOwnTag_tagId_fkey" FOREIGN KEY ("tagId") REFERENCES "OwnTag"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CustomerOwnTag" ADD CONSTRAINT "CustomerOwnTag_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CustomerOwnTag" ADD CONSTRAINT "CustomerOwnTag_tagId_fkey" FOREIGN KEY ("tagId") REFERENCES "OwnTag"("id") ON DELETE CASCADE ON UPDATE CASCADE;
