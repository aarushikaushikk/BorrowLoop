-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'LOAN_DUE_TOMORROW';

-- AlterTable
ALTER TABLE "Notification" ADD COLUMN     "loanId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Notification_type_loanId_key" ON "Notification"("type", "loanId");

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_loanId_fkey" FOREIGN KEY ("loanId") REFERENCES "Loan"("id") ON DELETE CASCADE ON UPDATE CASCADE;
