-- CreateTable
CREATE TABLE "verdict_changes" (
    "id" TEXT NOT NULL,
    "seq" SERIAL NOT NULL,
    "verdictId" TEXT NOT NULL,
    "oldVerdict" "ReviewVerdict" NOT NULL,
    "newVerdict" "ReviewVerdict" NOT NULL,
    "note" TEXT,
    "changedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "verdict_changes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "verdict_changes_seq_key" ON "verdict_changes"("seq");

-- CreateIndex
CREATE INDEX "verdict_changes_verdictId_seq_idx" ON "verdict_changes"("verdictId", "seq");

-- AddForeignKey
ALTER TABLE "verdict_changes" ADD CONSTRAINT "verdict_changes_verdictId_fkey" FOREIGN KEY ("verdictId") REFERENCES "constraint_verdicts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "verdict_changes" ADD CONSTRAINT "verdict_changes_changedById_fkey" FOREIGN KEY ("changedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
