ALTER TABLE "StockMovement" ADD COLUMN "batch_id" INTEGER, ADD COLUMN "note" TEXT;
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "Batch"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "StockMovement_type_created_at_idx" ON "StockMovement"("type", "created_at");
