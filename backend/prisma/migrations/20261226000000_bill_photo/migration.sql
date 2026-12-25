-- CreateTable
CREATE TABLE "GrnPhoto" (
    "grn_id" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,

    CONSTRAINT "GrnPhoto_pkey" PRIMARY KEY ("grn_id")
);

-- AddForeignKey
ALTER TABLE "GrnPhoto" ADD CONSTRAINT "GrnPhoto_grn_id_fkey" FOREIGN KEY ("grn_id") REFERENCES "Grn"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
