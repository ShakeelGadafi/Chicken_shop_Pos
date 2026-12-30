-- Photos are kept in Cloudflare R2; here is only their key. Photos from before stay in "data" until they are replaced.
ALTER TABLE "ItemPhoto" ADD COLUMN "key" TEXT, ALTER COLUMN "data" DROP NOT NULL;
ALTER TABLE "GrnPhoto" ADD COLUMN "key" TEXT, ALTER COLUMN "data" DROP NOT NULL;

-- Photos that must still be deleted from R2.
CREATE TABLE "PhotoBin" (
    "key" TEXT NOT NULL,
    "delete_after" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PhotoBin_pkey" PRIMARY KEY ("key")
);
