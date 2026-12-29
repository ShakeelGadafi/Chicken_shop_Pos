-- Every cheque a customer gives is followed until the money is there. A returned one becomes a debt of the customer.
CREATE TYPE "ChequeStatus" AS ENUM ('IN_HAND', 'BANKED', 'PASSED', 'RETURNED', 'VOID');
ALTER TYPE "BillKind" ADD VALUE 'CHEQUE';
ALTER TYPE "CustomerPayMethod" ADD VALUE 'CHEQUE';

CREATE TABLE "Cheque" (
    "id" SERIAL NOT NULL,
    "till" "Till" NOT NULL DEFAULT 'RETAIL',
    "customer_id" INTEGER NOT NULL,
    "bill_id" INTEGER,
    "payment_id" INTEGER,
    "amount" DECIMAL(12,2) NOT NULL,
    "cheque_no" TEXT NOT NULL,
    "bank" TEXT,
    "cheque_date" DATE NOT NULL,
    "owner" TEXT,
    "status" "ChequeStatus" NOT NULL DEFAULT 'IN_HAND',
    "received_by" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "banked_by" INTEGER,
    "banked_at" TIMESTAMPTZ(3),
    "passed_by" INTEGER,
    "passed_at" TIMESTAMPTZ(3),
    "returned_by" INTEGER,
    "returned_at" TIMESTAMPTZ(3),
    "return_reason" TEXT,
    "bank_charge" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "debt_id" INTEGER,
    CONSTRAINT "Cheque_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Cheque_bill_id_key" ON "Cheque"("bill_id");
CREATE UNIQUE INDEX "Cheque_payment_id_key" ON "Cheque"("payment_id");
CREATE UNIQUE INDEX "Cheque_debt_id_key" ON "Cheque"("debt_id");
CREATE INDEX "Cheque_till_status_idx" ON "Cheque"("till", "status");
ALTER TABLE "Cheque" ADD CONSTRAINT "Cheque_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Cheque" ADD CONSTRAINT "Cheque_bill_id_fkey" FOREIGN KEY ("bill_id") REFERENCES "Bill"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Cheque" ADD CONSTRAINT "Cheque_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "CustomerPayment"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Cheque" ADD CONSTRAINT "Cheque_debt_id_fkey" FOREIGN KEY ("debt_id") REFERENCES "Bill"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Cheque" ADD CONSTRAINT "Cheque_received_by_fkey" FOREIGN KEY ("received_by") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Cheque" ADD CONSTRAINT "Cheque_banked_by_fkey" FOREIGN KEY ("banked_by") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Cheque" ADD CONSTRAINT "Cheque_passed_by_fkey" FOREIGN KEY ("passed_by") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Cheque" ADD CONSTRAINT "Cheque_returned_by_fkey" FOREIGN KEY ("returned_by") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- The cheques already taken
INSERT INTO "Cheque" ("till", "customer_id", "bill_id", "amount", "cheque_no", "bank", "cheque_date", "owner", "received_by", "created_at")
SELECT "till", "customer_id", "id", "cheque_amount", "cheque_no", "cheque_bank", "cheque_date", "cheque_owner", "created_by", "paid_at"
FROM "Bill" WHERE "status" = 'PAID' AND "cheque_amount" > 0;
