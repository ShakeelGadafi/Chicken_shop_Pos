-- A second till for the owner's wholesale: its own day, drawer, bill numbers and customers. Stock is shared.
CREATE TYPE "Till" AS ENUM ('RETAIL', 'WHOLESALE');
ALTER TABLE "Day" ADD COLUMN "till" "Till" NOT NULL DEFAULT 'RETAIL';
ALTER TABLE "Customer" ADD COLUMN "till" "Till" NOT NULL DEFAULT 'RETAIL';
ALTER TABLE "Bill" ADD COLUMN "till" "Till" NOT NULL DEFAULT 'RETAIL';

-- One open day in each till
DROP INDEX "Day_one_open";
CREATE UNIQUE INDEX "Day_one_open" ON "Day" ("till") WHERE "status" = 'OPEN';

-- Each till counts its own bills: B-1, B-2 and W-1, W-2
DROP INDEX "Bill_bill_no_key";
CREATE UNIQUE INDEX "Bill_till_bill_no_key" ON "Bill"("till", "bill_no");
