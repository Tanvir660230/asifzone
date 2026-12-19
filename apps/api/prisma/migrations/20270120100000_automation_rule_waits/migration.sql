-- ERP OS W7: rules that act when an order has waited too long in one status. Additive.
ALTER TABLE "AutomationRule" ADD COLUMN "afterHours" INTEGER;
