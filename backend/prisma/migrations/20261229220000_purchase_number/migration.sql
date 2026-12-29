-- A purchase is numbered by the date and time it was saved, like 20261229-1822. A second one in the same minute gets -2.
ALTER TABLE "Grn" ALTER COLUMN "grn_no" DROP DEFAULT;
ALTER TABLE "Grn" ALTER COLUMN "grn_no" TYPE TEXT USING "grn_no"::TEXT;
DROP SEQUENCE IF EXISTS "Grn_grn_no_seq";
UPDATE "Grn" g SET "grn_no" = n.base || CASE WHEN n.nth > 1 THEN '-' || n.nth ELSE '' END
FROM (
  SELECT id, base, row_number() OVER (PARTITION BY base ORDER BY id) AS nth
  FROM (SELECT id, to_char("created_at" AT TIME ZONE 'Asia/Colombo', 'YYYYMMDD-HH24MI') AS base FROM "Grn") s
) n
WHERE n.id = g.id;
