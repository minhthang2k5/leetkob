import { Lab, LabStatus, Prisma } from '@prisma/client';

type Db = Pick<Prisma.TransactionClient, '$queryRaw'>;

/**
 * The counted submission of each student (FAQ-02, pa5-interfaces.md section 11): the last
 * judged one, whatever its result. FAILED ones are infrastructure errors and are skipped.
 * The worker draws the PASS sample from the same set (worker/src/store.ts): keep them alike.
 */
export async function countedSubmissionIds(db: Db, labId: string): Promise<string[]> {
  const rows = await db.$queryRaw<{ id: string }[]>`
    SELECT DISTINCT ON ("studentId") id FROM submissions
    WHERE "labId" = ${labId} AND status = 'JUDGED'
    ORDER BY "studentId", "createdAt" DESC, id DESC`;
  return rows.map((r) => r.id);
}

type Window = Pick<Lab, 'dueAt' | 'closedAt'>;

/** Past the deadline, or closed early by a TA. The moment itself is already too late. */
export function isPastDeadline(lab: Window, at: Date): boolean {
  return (
    (lab.dueAt !== null && at >= lab.dueAt) ||
    (lab.closedAt !== null && at >= lab.closedAt)
  );
}

export function isOpen(lab: Window & Pick<Lab, 'status'>, at: Date): boolean {
  return lab.status !== LabStatus.PUBLISHED && !isPastDeadline(lab, at);
}
