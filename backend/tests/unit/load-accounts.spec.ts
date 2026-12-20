import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import {
  buildLoadStudentUsernames,
  readLoadAccountConfig,
  seedLoadAccounts
} from '../../prisma/load-accounts';

describe('Load-test 80-student account seeder (C2)', () => {
  it('refuses missing or short passwords without leaking password text', () => {
    expect(() => readLoadAccountConfig({})).toThrow(/LOAD_STUDENT_PASSWORD is not set/);

    const shortSecret = 'short_123';
    let message = '';
    try {
      readLoadAccountConfig({ LOAD_STUDENT_PASSWORD: shortSecret });
    } catch (err) {
      message = err instanceof Error ? err.message : String(err);
    }
    expect(message).toMatch(/shorter than 12/);
    expect(message).not.toContain(shortSecret);
  });

  it('generates 80 zero-padded usernames by default', () => {
    const names = buildLoadStudentUsernames(80, 'load.sv.');
    expect(names).toHaveLength(80);
    expect(names[0]).toBe('load.sv.01');
    expect(names[9]).toBe('load.sv.10');
    expect(names[79]).toBe('load.sv.80');
  });

  it('upserts class, students, and enrollments idempotently with skipDuplicates', async () => {
    const upsertClass = vi.fn().mockResolvedValue({ id: 'class-1', code: 'CSC13114-01' });
    const upsertUser = vi
      .fn()
      .mockImplementation(async ({ where }: { where: { username: string } }) => ({
        id: `uid-${where.username}`,
        username: where.username
      }));
    const deleteSessions = vi.fn().mockResolvedValue({ count: 0 });
    const createEnrollments = vi.fn().mockResolvedValue({ count: 3 });

    const fakePrisma = {
      class: { upsert: upsertClass },
      user: { upsert: upsertUser },
      session: { deleteMany: deleteSessions },
      classStudent: { createMany: createEnrollments }
    } as unknown as PrismaClient;

    const env = {
      LOAD_STUDENT_PASSWORD: 'StrongLoadPassword_2026',
      LOAD_STUDENT_COUNT: '3'
    };

    const first = await seedLoadAccounts(fakePrisma, env);
    const second = await seedLoadAccounts(fakePrisma, env);

    expect(first.count).toBe(3);
    expect(second.usernames).toEqual(['load.sv.01', 'load.sv.02', 'load.sv.03']);
    expect(upsertClass).toHaveBeenCalledTimes(2);
    expect(upsertUser).toHaveBeenCalledTimes(6);
    expect(deleteSessions).toHaveBeenCalledTimes(6);
    expect(createEnrollments).toHaveBeenLastCalledWith({
      data: [
        { classId: 'class-1', userId: 'uid-load.sv.01' },
        { classId: 'class-1', userId: 'uid-load.sv.02' },
        { classId: 'class-1', userId: 'uid-load.sv.03' }
      ],
      skipDuplicates: true
    });
  });
});
