-- A sale can be paid by cheque.
ALTER TYPE "BillMethod" ADD VALUE 'CHEQUE';
ALTER TABLE "Bill" ADD COLUMN "cheque_no" TEXT, ADD COLUMN "cheque_date" DATE;
