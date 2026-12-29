-- Our own cheques to suppliers: whose bank must have the money, and when it left the bank.
ALTER TABLE "SupplierPayment" ADD COLUMN "cheque_bank" TEXT, ADD COLUMN "cheque_passed_at" TIMESTAMPTZ(3);
