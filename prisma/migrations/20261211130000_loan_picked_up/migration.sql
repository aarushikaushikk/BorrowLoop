-- AlterEnum
ALTER TYPE "LoanStatus" ADD VALUE 'PICKED_UP';

-- AlterTable
ALTER TABLE "Loan" ADD COLUMN     "pickedUpAt" TIMESTAMP(3);
