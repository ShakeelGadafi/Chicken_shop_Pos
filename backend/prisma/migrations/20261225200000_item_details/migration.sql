ALTER TABLE "Item" ADD COLUMN "code" TEXT,
ADD COLUMN "brand" TEXT NOT NULL DEFAULT '',
ADD COLUMN "supplier_id" INTEGER,
ADD COLUMN "carton_qty" INTEGER,
ADD COLUMN "printed_price" DECIMAL(12,2);

-- Items that already exist get 101, 102, ... in the order the screens show them.
UPDATE "Item" i SET code = n.code
FROM (
  SELECT x.id, (100 + row_number() OVER (ORDER BY c.sort, x.id))::text AS code
  FROM "Item" x JOIN "Category" c ON c.id = x.category_id
) n
WHERE n.id = i.id;

CREATE UNIQUE INDEX "Item_code_key" ON "Item"("code");
ALTER TABLE "Item" ADD CONSTRAINT "Item_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "Supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "GrnLine" ADD COLUMN "line_total" DECIMAL(12,2);
UPDATE "GrnLine" SET line_total = round(qty * unit_cost, 2);
ALTER TABLE "GrnLine" ALTER COLUMN "line_total" SET NOT NULL;
