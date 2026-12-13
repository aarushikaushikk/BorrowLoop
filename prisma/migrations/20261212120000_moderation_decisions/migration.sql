-- US-8 (#21): report decisions, append-only. Additive only.

-- CreateEnum
CREATE TYPE "ModerationAction" AS ENUM ('DISMISS', 'REMOVE');

-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'LISTING_REMOVED';
ALTER TYPE "NotificationType" ADD VALUE 'LISTING_REPORT_DISMISSED';

-- AlterTable
ALTER TABLE "Notification" ADD COLUMN     "moderationDecisionId" TEXT;

-- CreateTable
CREATE TABLE "ModerationDecision" (
    "id" TEXT NOT NULL,
    "communityId" TEXT NOT NULL,
    "itemId" TEXT,
    "reportId" TEXT,
    "adminId" TEXT,
    "decision" "ModerationAction" NOT NULL,
    "reason" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ModerationDecision_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ModerationDecision_reportId_key" ON "ModerationDecision"("reportId");
CREATE INDEX "ModerationDecision_communityId_createdAt_idx" ON "ModerationDecision"("communityId", "createdAt");
CREATE INDEX "ModerationDecision_itemId_idx" ON "ModerationDecision"("itemId");
CREATE INDEX "Report_itemId_status_idx" ON "Report"("itemId", "status");
CREATE INDEX "Notification_moderationDecisionId_idx" ON "Notification"("moderationDecisionId");

-- AddForeignKey
ALTER TABLE "ModerationDecision" ADD CONSTRAINT "ModerationDecision_communityId_fkey" FOREIGN KEY ("communityId") REFERENCES "Community"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ModerationDecision" ADD CONSTRAINT "ModerationDecision_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ModerationDecision" ADD CONSTRAINT "ModerationDecision_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "Report"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ModerationDecision" ADD CONSTRAINT "ModerationDecision_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_moderationDecisionId_fkey" FOREIGN KEY ("moderationDecisionId") REFERENCES "ModerationDecision"("id") ON DELETE CASCADE ON UPDATE CASCADE;
