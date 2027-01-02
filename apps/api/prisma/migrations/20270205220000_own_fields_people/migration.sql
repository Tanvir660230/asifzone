-- Own fields, part 4 (docs/OWN_FIELDS.md): what suppliers and employees hold in the store's own fields.
CREATE TABLE "SupplierOwnField" (
    "supplierId" TEXT NOT NULL,
    "fieldId" VARCHAR(40) NOT NULL,
    "value" VARCHAR(300) NOT NULL,
    "setById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupplierOwnField_pkey" PRIMARY KEY ("supplierId","fieldId")
);
CREATE INDEX "SupplierOwnField_fieldId_value_idx" ON "SupplierOwnField"("fieldId", "value");
ALTER TABLE "SupplierOwnField" ADD CONSTRAINT "SupplierOwnField_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SupplierOwnField" ADD CONSTRAINT "SupplierOwnField_fieldId_fkey" FOREIGN KEY ("fieldId") REFERENCES "OwnField"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE TABLE "EmployeeOwnField" (
    "employeeId" TEXT NOT NULL,
    "fieldId" VARCHAR(40) NOT NULL,
    "value" VARCHAR(300) NOT NULL,
    "setById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmployeeOwnField_pkey" PRIMARY KEY ("employeeId","fieldId")
);
CREATE INDEX "EmployeeOwnField_fieldId_value_idx" ON "EmployeeOwnField"("fieldId", "value");
ALTER TABLE "EmployeeOwnField" ADD CONSTRAINT "EmployeeOwnField_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EmployeeOwnField" ADD CONSTRAINT "EmployeeOwnField_fieldId_fkey" FOREIGN KEY ("fieldId") REFERENCES "OwnField"("id") ON DELETE CASCADE ON UPDATE CASCADE;
