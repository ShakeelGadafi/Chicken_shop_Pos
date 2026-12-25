-- The batch number printed on the pack, for groceries.
ALTER TABLE "GrnLine" ADD COLUMN "batch_no" TEXT NOT NULL DEFAULT '';
