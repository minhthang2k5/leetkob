-- CreateEnum
CREATE TYPE "ConstraintAction" AS ENUM ('EDITED', 'DELETED');

-- CreateEnum
CREATE TYPE "RecheckStatus" AS ENUM ('QUEUED', 'RUNNING', 'DONE', 'FAILED');

-- AlterTable
ALTER TABLE "constraints" ADD COLUMN     "revision" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "updatedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "labs" ADD COLUMN     "costCapUsd" DOUBLE PRECISION,
ADD COLUMN     "cpuSeconds" INTEGER NOT NULL DEFAULT 2,
ADD COLUMN     "memoryMb" INTEGER NOT NULL DEFAULT 256,
ADD COLUMN     "resampleRequestedAt" TIMESTAMP(3);

-- Labs that already exist keep the 2 CPU seconds they were opened with; new ones get 1 (FAQ-05).
ALTER TABLE "labs" ALTER COLUMN "cpuSeconds" SET DEFAULT 1;

-- AlterTable
ALTER TABLE "submissions" ADD COLUMN     "testResults" JSONB;

-- CreateTable
CREATE TABLE "constraint_revisions" (
    "id" TEXT NOT NULL,
    "seq" SERIAL NOT NULL,
    "labId" TEXT NOT NULL,
    "constraintId" TEXT NOT NULL,
    "constraintCode" TEXT NOT NULL,
    "action" "ConstraintAction" NOT NULL,
    "oldText" TEXT NOT NULL,
    "newText" TEXT,
    "oldDeduction" INTEGER NOT NULL,
    "newDeduction" INTEGER,
    "changedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "constraint_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "constraint_rechecks" (
    "id" TEXT NOT NULL,
    "seq" SERIAL NOT NULL,
    "submissionId" TEXT NOT NULL,
    "constraintId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "status" "RecheckStatus" NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lockedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "constraint_rechecks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "constraint_revisions_seq_key" ON "constraint_revisions"("seq");

-- CreateIndex
CREATE INDEX "constraint_revisions_labId_seq_idx" ON "constraint_revisions"("labId", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "constraint_rechecks_seq_key" ON "constraint_rechecks"("seq");

-- CreateIndex
CREATE INDEX "constraint_rechecks_status_seq_idx" ON "constraint_rechecks"("status", "seq");

-- CreateIndex
CREATE INDEX "constraint_rechecks_constraintId_idx" ON "constraint_rechecks"("constraintId");

-- CreateIndex
CREATE UNIQUE INDEX "constraint_rechecks_submissionId_constraintId_revision_key" ON "constraint_rechecks"("submissionId", "constraintId", "revision");

-- AddForeignKey
ALTER TABLE "constraint_revisions" ADD CONSTRAINT "constraint_revisions_labId_fkey" FOREIGN KEY ("labId") REFERENCES "labs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "constraint_revisions" ADD CONSTRAINT "constraint_revisions_changedById_fkey" FOREIGN KEY ("changedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "constraint_rechecks" ADD CONSTRAINT "constraint_rechecks_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "submissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "constraint_rechecks" ADD CONSTRAINT "constraint_rechecks_constraintId_fkey" FOREIGN KEY ("constraintId") REFERENCES "constraints"("id") ON DELETE CASCADE ON UPDATE CASCADE;
