-- US-8 (#21): atomic "one open report per reporter per listing". Additive only.

-- AlterTable
ALTER TABLE "Report" ADD COLUMN     "openKey" TEXT;

-- Backfill: the earliest open report per reporter and listing holds the key.
-- Any older duplicates stay open without one and are closed by an admin as usual.
UPDATE "Report" AS r
SET "openKey" = r."reporterId" || ':' || r."itemId"
FROM (
  SELECT "id", row_number() OVER (PARTITION BY "reporterId", "itemId" ORDER BY "createdAt", "id") AS rn
  FROM "Report"
  WHERE "status" = 'OPEN' AND "itemId" IS NOT NULL
) AS d
WHERE d."id" = r."id" AND d.rn = 1;

-- CreateIndex
CREATE UNIQUE INDEX "Report_openKey_key" ON "Report"("openKey");
