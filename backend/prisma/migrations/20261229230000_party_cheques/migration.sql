-- A customer's cheque given on to a supplier as payment. Each cheque is one supplier payment.
ALTER TYPE "ChequeStatus" ADD VALUE 'GIVEN';
ALTER TYPE "SupplierPayMethod" ADD VALUE 'PARTY_CHEQUE';
ALTER TABLE "Cheque" ADD COLUMN "supplier_payment_id" INTEGER;
CREATE UNIQUE INDEX "Cheque_supplier_payment_id_key" ON "Cheque"("supplier_payment_id");
ALTER TABLE "Cheque" ADD CONSTRAINT "Cheque_supplier_payment_id_fkey" FOREIGN KEY ("supplier_payment_id") REFERENCES "SupplierPayment"("id") ON DELETE SET NULL ON UPDATE CASCADE;
