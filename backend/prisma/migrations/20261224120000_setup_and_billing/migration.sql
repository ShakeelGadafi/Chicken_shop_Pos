-- AlterTable
ALTER TABLE "User" ADD COLUMN     "last_login_at" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "Item" DROP COLUMN "photo_path",
ADD COLUMN     "photo_at" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "Bill" ADD COLUMN     "request_id" TEXT;

-- CreateTable
CREATE TABLE "ItemPhoto" (
    "item_id" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,

    CONSTRAINT "ItemPhoto_pkey" PRIMARY KEY ("item_id")
);

-- CreateTable
CREATE TABLE "PriceChange" (
    "id" SERIAL NOT NULL,
    "item_id" INTEGER NOT NULL,
    "price" DECIMAL(12,2) NOT NULL,
    "user_id" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PriceChange_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PriceChange_item_id_id_idx" ON "PriceChange"("item_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Bill_request_id_key" ON "Bill"("request_id");

-- AddForeignKey
ALTER TABLE "ItemPhoto" ADD CONSTRAINT "ItemPhoto_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "Item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PriceChange" ADD CONSTRAINT "PriceChange_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "Item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PriceChange" ADD CONSTRAINT "PriceChange_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Start each item's price history with its present price.
INSERT INTO "PriceChange" ("item_id", "price", "user_id", "created_at")
SELECT "id", "sell_price", (SELECT MIN("id") FROM "User"), "created_at" FROM "Item";

-- Bill numbers come from the last bill under a lock, so there are no gaps.
DROP SEQUENCE "bill_no_seq";
