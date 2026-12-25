-- A chicken part no longer has stock of its own: what was sold or cut as a part belongs to the main chicken.
UPDATE "StockMovement" m SET "item_id" = w."id", "note" = coalesce(m."note", p."name")
FROM "Item" p, "Item" w
WHERE m."item_id" = p."id" AND p."chicken_role" = 'PART' AND w."chicken_role" = 'WHOLE' AND w."is_active" AND m."batch_id" IS NULL;

UPDATE "Item" i SET "stock_qty" = coalesce((SELECT sum(m."qty") FROM "StockMovement" m WHERE m."item_id" = i."id"), 0)
WHERE i."chicken_role" IS NOT NULL AND EXISTS (SELECT 1 FROM "Item" WHERE "chicken_role" = 'WHOLE' AND "is_active");
