-- Caller card and customer timeline (2026-12-03 plan): every phone column a call can be matched against is indexed,
-- so looking a number up across orders, inbox, suppliers, partners and staff stays fast.
CREATE INDEX "Order_altPhone_idx" ON "Order"("altPhone");
CREATE INDEX "Conversation_phone_idx" ON "Conversation"("phone");
CREATE INDEX "Supplier_phone_idx" ON "Supplier"("phone");
CREATE INDEX "Employee_phone_idx" ON "Employee"("phone");
CREATE INDEX "Partner_phone_idx" ON "Partner"("phone");
