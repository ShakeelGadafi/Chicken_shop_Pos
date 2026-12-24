ALTER TABLE "Day" ADD COLUMN "report" JSONB;
ALTER TABLE "CashMove" ADD COLUMN "request_id" TEXT;
CREATE UNIQUE INDEX "CashMove_request_id_key" ON "CashMove"("request_id");
CREATE INDEX "Reconcile_day_id_idx" ON "Reconcile"("day_id");
