import { prisma } from '../../src/utils/prisma';

/** Puts labs past their deadline, so publish may run (pa5-interfaces.md section 11). */
export async function passDeadline(labId?: string): Promise<void> {
  await prisma.lab.updateMany({
    where: { status: 'DRAFT', ...(labId ? { id: labId } : {}) },
    data: { dueAt: new Date(Date.now() - 60_000) }
  });
}
