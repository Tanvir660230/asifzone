-- Rules that are not about an order (docs/RULES.md): a product that runs low, somebody who leaves without ordering.
-- A run then has no order; it names what it was about instead. Existing runs stay as they are.
ALTER TABLE "AutomationRun" ALTER COLUMN "orderId" DROP NOT NULL;
ALTER TABLE "AutomationRun" ALTER COLUMN "orderNumber" DROP NOT NULL;
ALTER TABLE "AutomationRun" ADD COLUMN "subjectType" TEXT NOT NULL DEFAULT 'ORDER';
ALTER TABLE "AutomationRun" ADD COLUMN "subjectId" TEXT;
ALTER TABLE "AutomationRun" ADD COLUMN "subjectLabel" TEXT;
CREATE INDEX "AutomationRun_ruleId_subjectId_createdAt_idx" ON "AutomationRun"("ruleId", "subjectId", "createdAt");
