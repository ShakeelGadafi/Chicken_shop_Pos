ALTER TABLE "Item" ADD COLUMN "daily_price" BOOLEAN NOT NULL DEFAULT false;

-- What is weighed can change price every day. Packets and bottles keep theirs.
UPDATE "Item" SET "daily_price" = true WHERE "unit" = 'KG';
