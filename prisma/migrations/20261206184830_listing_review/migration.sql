-- DropIndex
DROP INDEX "Item_communityId_status_idx";

-- AlterTable
ALTER TABLE "Item" ADD COLUMN     "reviewNote" TEXT,
ADD COLUMN     "reviewReason" TEXT,
ADD COLUMN     "reviewedAt" TIMESTAMP(3),
ADD COLUMN     "reviewedById" TEXT,
ADD COLUMN     "submittedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Item_communityId_status_submittedAt_idx" ON "Item"("communityId", "status", "submittedAt");

-- AddForeignKey
ALTER TABLE "Item" ADD CONSTRAINT "Item_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill: listings already held for review start their wait time at their last update.
UPDATE "Item" SET "submittedAt" = "updatedAt" WHERE "status" = 'PENDING_REVIEW' AND "submittedAt" IS NULL;
