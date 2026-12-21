import 'dotenv/config';
import { PrismaClient, Role } from '@prisma/client';
import { hashPassword } from '../src/utils/password';
import { ACCOUNT_CLASSES, MIN_PASSWORD_LENGTH } from './accounts';

export const DEFAULT_LOAD_STUDENT_COUNT = 80;
export const DEFAULT_LOAD_STUDENT_PREFIX = 'load.sv.';
export const MAX_LOAD_STUDENT_COUNT = 500;

export interface LoadAccountConfig {
  count: number;
  prefix: string;
  classCode: string;
  className: string;
  password: string;
}

/**
 * Reads and validates configuration from environment variables.
 * Never logs or includes the password value in error messages.
 */
export function readLoadAccountConfig(env: NodeJS.ProcessEnv): LoadAccountConfig {
  const password = env.LOAD_STUDENT_PASSWORD;
  if (!password) {
    throw new Error('Cannot seed load accounts: LOAD_STUDENT_PASSWORD is not set.');
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(
      `Cannot seed load accounts: LOAD_STUDENT_PASSWORD is shorter than ${MIN_PASSWORD_LENGTH} characters.`
    );
  }

  const rawCount = env.LOAD_STUDENT_COUNT?.trim();
  const count = rawCount ? Number(rawCount) : DEFAULT_LOAD_STUDENT_COUNT;
  if (!Number.isInteger(count) || count < 1 || count > MAX_LOAD_STUDENT_COUNT) {
    throw new Error(
      `Cannot seed load accounts: LOAD_STUDENT_COUNT must be an integer between 1 and ${MAX_LOAD_STUDENT_COUNT}.`
    );
  }

  const prefix = env.LOAD_STUDENT_PREFIX?.trim() || DEFAULT_LOAD_STUDENT_PREFIX;
  const classCode = env.LOAD_CLASS_CODE?.trim() || ACCOUNT_CLASSES.first.code;
  const className = env.LOAD_CLASS_NAME?.trim() || ACCOUNT_CLASSES.first.name;

  return { count, prefix, classCode, className, password };
}

export function buildLoadStudentUsernames(count: number, prefix: string): string[] {
  const width = Math.max(2, String(count).length);
  const usernames: string[] = [];
  for (let i = 1; i <= count; i += 1) {
    usernames.push(`${prefix}${String(i).padStart(width, '0')}`);
  }
  return usernames;
}

/**
 * Idempotently seeds `count` student accounts (default 80) into one class for PA#5 load testing.
 * Safe to re-run: updates accounts in place, revokes old sessions, and skips duplicate enrollments.
 *
 *   LOAD_STUDENT_PASSWORD=... npm run db:seed:load-accounts -w backend
 */
export async function seedLoadAccounts(
  client: PrismaClient,
  env: NodeJS.ProcessEnv
): Promise<{ classId: string; classCode: string; count: number; usernames: string[] }> {
  const config = readLoadAccountConfig(env);
  const usernames = buildLoadStudentUsernames(config.count, config.prefix);

  const targetClass = await client.class.upsert({
    where: { code: config.classCode },
    create: { code: config.classCode, name: config.className },
    update: { name: config.className }
  });

  const enrollments: Array<{ classId: string; userId: string }> = [];
  for (let i = 0; i < usernames.length; i += 1) {
    const username = usernames[i];
    const name = `Load Student ${String(i + 1).padStart(2, '0')}`;
    const passwordHash = await hashPassword(config.password);
    const user = await client.user.upsert({
      where: { username },
      create: { username, name, role: Role.STUDENT, passwordHash },
      update: { name, role: Role.STUDENT, passwordHash, token: null }
    });
    await client.session.deleteMany({ where: { userId: user.id } });
    enrollments.push({ classId: targetClass.id, userId: user.id });
  }

  await client.classStudent.createMany({
    data: enrollments,
    skipDuplicates: true
  });

  return {
    classId: targetClass.id,
    classCode: config.classCode,
    count: usernames.length,
    usernames
  };
}

if (require.main === module) {
  const prisma = new PrismaClient();
  seedLoadAccounts(prisma, process.env)
    .then((result) =>
      console.log(
        `[LoadAccounts] Ready: ${result.count} students (${result.usernames[0]}..${result.usernames[result.usernames.length - 1]}) in class ${result.classCode}.`
      )
    )
    .catch((err: Error) => {
      console.error(`[LoadAccounts] ${err.message}`);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
