ALTER TABLE "CustomerPayment" ADD COLUMN "request_id" TEXT;
CREATE UNIQUE INDEX "CustomerPayment_request_id_key" ON "CustomerPayment"("request_id");
-- Credit sales now carry the day they are owed from, like opening balances do.
UPDATE "Bill" SET "owed_from" = "Day"."business_date" FROM "Day" WHERE "Day"."id" = "Bill"."day_id" AND "Bill"."method" = 'CREDIT';
