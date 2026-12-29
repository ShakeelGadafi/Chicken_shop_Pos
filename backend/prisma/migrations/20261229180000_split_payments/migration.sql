-- One bill can be paid in parts: cash, card, cheque and credit. The parts always add up to the total.
ALTER TYPE "BillMethod" ADD VALUE 'SPLIT';
ALTER TABLE "Bill"
  ADD COLUMN "cash_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN "card_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN "cheque_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN "cheque_bank" TEXT,
  ADD COLUMN "cheque_owner" TEXT;

UPDATE "Bill" SET
  "cash_amount" = CASE "method" WHEN 'CASH' THEN "total" WHEN 'CREDIT' THEN "paid_now" ELSE 0 END,
  "card_amount" = CASE "method" WHEN 'CARD' THEN "total" ELSE 0 END,
  "cheque_amount" = CASE "method" WHEN 'CHEQUE' THEN "total" ELSE 0 END
WHERE "method" IS NOT NULL;
