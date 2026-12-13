-- CreateEnum
CREATE TYPE "OpenRequestStatus" AS ENUM ('OPEN', 'CLOSED');

-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'OPEN_REQUEST_POSTED';

-- AlterTable
ALTER TABLE "Notification" ADD COLUMN     "openRequestId" TEXT;

-- CreateTable
CREATE TABLE "OpenRequest" (
    "id" TEXT NOT NULL,
    "communityId" TEXT NOT NULL,
    "requesterId" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "startDate" DATE,
    "endDate" DATE,
    "status" "OpenRequestStatus" NOT NULL DEFAULT 'OPEN',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OpenRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OpenRequest_communityId_status_expiresAt_idx" ON "OpenRequest"("communityId", "status", "expiresAt");

-- CreateIndex
CREATE INDEX "OpenRequest_requesterId_idx" ON "OpenRequest"("requesterId");

-- CreateIndex
CREATE INDEX "Notification_openRequestId_idx" ON "Notification"("openRequestId");

-- AddForeignKey
ALTER TABLE "OpenRequest" ADD CONSTRAINT "OpenRequest_communityId_fkey" FOREIGN KEY ("communityId") REFERENCES "Community"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpenRequest" ADD CONSTRAINT "OpenRequest_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_openRequestId_fkey" FOREIGN KEY ("openRequestId") REFERENCES "OpenRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
