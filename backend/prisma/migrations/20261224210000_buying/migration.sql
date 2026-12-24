ALTER TABLE "PurchaseOrder" ADD COLUMN "expected_date" DATE;
ALTER TABLE "Grn" ADD COLUMN "request_id" TEXT;
ALTER TABLE "SupplierPayment" ADD COLUMN "request_id" TEXT;
CREATE UNIQUE INDEX "Grn_request_id_key" ON "Grn"("request_id");
CREATE UNIQUE INDEX "SupplierPayment_request_id_key" ON "SupplierPayment"("request_id");
CREATE INDEX "Grn_po_id_idx" ON "Grn"("po_id");
