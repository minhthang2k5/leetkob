-- CreateEnum
CREATE TYPE "AppealStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REJECTED');

-- CreateEnum
CREATE TYPE "MarkChangeKind" AS ENUM ('APPEAL_ACCEPTED', 'MANUAL_ADJUSTMENT');

-- AlterTable
ALTER TABLE "submissions" ADD COLUMN     "idempotencyKey" TEXT,
ADD COLUMN     "traceparent" TEXT;

-- CreateTable
CREATE TABLE "appeals" (
    "id" TEXT NOT NULL,
    "verdictId" TEXT NOT NULL,
    "submissionId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "explanation" TEXT NOT NULL,
    "status" "AppealStatus" NOT NULL DEFAULT 'PENDING',
    "reason" TEXT,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "appeals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mark_changes" (
    "id" TEXT NOT NULL,
    "seq" SERIAL NOT NULL,
    "submissionId" TEXT NOT NULL,
    "kind" "MarkChangeKind" NOT NULL,
    "oldScore" INTEGER NOT NULL,
    "newScore" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "appealId" TEXT,
    "changedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mark_changes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "spend_reservations" (
    "id" TEXT NOT NULL,
    "submissionId" TEXT NOT NULL,
    "attempt" INTEGER NOT NULL,
    "labId" TEXT NOT NULL,
    "amountUsd" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "settledAt" TIMESTAMP(3),

    CONSTRAINT "spend_reservations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "appeals_verdictId_key" ON "appeals"("verdictId");

-- CreateIndex
CREATE INDEX "appeals_submissionId_idx" ON "appeals"("submissionId");

-- CreateIndex
CREATE INDEX "appeals_studentId_idx" ON "appeals"("studentId");

-- CreateIndex
CREATE UNIQUE INDEX "mark_changes_seq_key" ON "mark_changes"("seq");

-- CreateIndex
CREATE UNIQUE INDEX "mark_changes_appealId_key" ON "mark_changes"("appealId");

-- CreateIndex
CREATE INDEX "mark_changes_submissionId_seq_idx" ON "mark_changes"("submissionId", "seq");

-- CreateIndex
CREATE INDEX "spend_reservations_labId_settledAt_idx" ON "spend_reservations"("labId", "settledAt");

-- CreateIndex
CREATE UNIQUE INDEX "spend_reservations_submissionId_attempt_key" ON "spend_reservations"("submissionId", "attempt");

-- CreateIndex
CREATE UNIQUE INDEX "submissions_studentId_labId_idempotencyKey_key" ON "submissions"("studentId", "labId", "idempotencyKey");

-- AddForeignKey
ALTER TABLE "appeals" ADD CONSTRAINT "appeals_verdictId_fkey" FOREIGN KEY ("verdictId") REFERENCES "constraint_verdicts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appeals" ADD CONSTRAINT "appeals_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "submissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appeals" ADD CONSTRAINT "appeals_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appeals" ADD CONSTRAINT "appeals_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mark_changes" ADD CONSTRAINT "mark_changes_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "submissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mark_changes" ADD CONSTRAINT "mark_changes_appealId_fkey" FOREIGN KEY ("appealId") REFERENCES "appeals"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mark_changes" ADD CONSTRAINT "mark_changes_changedById_fkey" FOREIGN KEY ("changedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "spend_reservations" ADD CONSTRAINT "spend_reservations_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "submissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "spend_reservations" ADD CONSTRAINT "spend_reservations_labId_fkey" FOREIGN KEY ("labId") REFERENCES "labs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

