-- CreateEnum
CREATE TYPE "CardType" AS ENUM ('VISA', 'MASTER', 'AMEX', 'OTHER');

-- AlterTable
ALTER TABLE "Bill" ADD COLUMN     "card_last4" VARCHAR(4),
ADD COLUMN     "card_type" "CardType";
