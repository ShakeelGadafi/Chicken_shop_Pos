-- A receipt prints only when somebody asks for it. The owner can turn this on again in Shop settings.
ALTER TABLE "Settings" ALTER COLUMN "print_after_sale" SET DEFAULT false;
UPDATE "Settings" SET "print_after_sale" = false;
