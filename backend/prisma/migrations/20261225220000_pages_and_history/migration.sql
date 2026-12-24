ALTER TABLE "User" ADD COLUMN "pages" TEXT[] DEFAULT ARRAY[]::TEXT[];
-- Everybody could open every page until now, so nobody loses one. Reports still follows 'reports.view'.
UPDATE "User" SET pages = ARRAY['home','billing','bills','items','stock','buying','suppliers','customers','day-end'],
  -- Staff, settings and the history are for the owner only now.
  permissions = array_remove(permissions, 'master.users');

ALTER TABLE "ActivityLog" ADD COLUMN "entity_id" INTEGER;
CREATE INDEX "ActivityLog_entity_id_idx" ON "ActivityLog"("entity_id");
