-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'LOAN_REQUEST_DECLINED';

-- AlterTable
ALTER TABLE "Notification" ADD COLUMN     "borrowRequestId" TEXT;

-- CreateIndex
CREATE INDEX "Notification_borrowRequestId_idx" ON "Notification"("borrowRequestId");

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_borrowRequestId_fkey" FOREIGN KEY ("borrowRequestId") REFERENCES "BorrowRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

