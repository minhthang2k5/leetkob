import { Prisma, Role } from '@prisma/client';
import { prisma } from '../utils/prisma';
import { ApiError } from '../utils/api-error';
import { AuthenticatedUser } from '../types/auth';
import { NewClassInput } from '../validation/class.validation';
import { getClassAccess } from './access.service';

// PA#6 section 2 (FAQ-01): classes and members.

export interface MemberDto {
  id: string;
  name: string;
  username: string;
}

export interface ClassSummaryDto {
  id: string;
  code: string;
  name: string;
}

export interface ClassMembersDto {
  class: ClassSummaryDto;
  tas: MemberDto[];
  students: MemberDto[];
}

function toMember(u: { id: string; name: string; username: string | null }): MemberDto {
  return {
    id: u.id,
    name: u.name,
    username: u.username ?? ''
  };
}

function byName(a: MemberDto, b: MemberDto): number {
  return a.name.localeCompare(b.name);
}

async function requireClassExists(classId: string): Promise<ClassSummaryDto> {
  const cls = await prisma.class.findUnique({
    where: { id: classId },
    select: { id: true, code: true, name: true }
  });
  if (!cls) {
    throw new ApiError('CLASS_NOT_FOUND', `Class ${classId} was not found.`);
  }
  return cls;
}

function requireAdmin(user: AuthenticatedUser): void {
  if (user.role !== Role.ADMIN) {
    throw new ApiError('FORBIDDEN', 'Only an admin can perform this action.');
  }
}

async function requireClassStaff(
  user: AuthenticatedUser,
  classId: string
): Promise<ClassSummaryDto> {
  const cls = await requireClassExists(classId);
  const access = await getClassAccess(user, classId);
  if (!access.isStaff) {
    throw new ApiError(
      'FORBIDDEN',
      'Only a TA of this class or an admin can access class members.'
    );
  }
  return cls;
}

async function findUserByUsername(
  username: string,
  expectedRole: Role
): Promise<MemberDto> {
  const user = await prisma.user.findUnique({
    where: { username },
    select: { id: true, name: true, username: true, role: true }
  });
  if (!user) {
    throw new ApiError('USER_NOT_FOUND', `Account '${username}' was not found.`);
  }
  if (user.role !== expectedRole) {
    throw new ApiError(
      'USER_ROLE_MISMATCH',
      `Account '${username}' has role ${user.role}, expected ${expectedRole}.`
    );
  }
  return toMember(user);
}

/** POST /v1/classes — admin only; 400 -> 403 -> 409 CLASS_CODE_EXISTS. */
export async function createClass(
  user: AuthenticatedUser,
  input: NewClassInput
): Promise<ClassSummaryDto> {
  requireAdmin(user);
  try {
    return await prisma.class.create({
      data: { code: input.code, name: input.name },
      select: { id: true, code: true, name: true }
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new ApiError(
        'CLASS_CODE_EXISTS',
        `Class code '${input.code}' is already used.`
      );
    }
    throw err;
  }
}

/** GET /v1/classes/{classId}/members — TA of the class or admin. */
export async function getClassMembers(
  user: AuthenticatedUser,
  classId: string
): Promise<ClassMembersDto> {
  const cls = await requireClassStaff(user, classId);
  const [taRows, studentRows] = await Promise.all([
    prisma.classTA.findMany({
      where: { classId },
      include: { user: { select: { id: true, name: true, username: true } } }
    }),
    prisma.classStudent.findMany({
      where: { classId },
      include: { user: { select: { id: true, name: true, username: true } } }
    })
  ]);

  return {
    class: cls,
    tas: taRows.map((r) => toMember(r.user)).sort(byName),
    students: studentRows.map((r) => toMember(r.user)).sort(byName)
  };
}

/** POST /v1/classes/{classId}/tas — admin only; idempotent. */
export async function assignClassTa(
  user: AuthenticatedUser,
  classId: string,
  username: string
): Promise<MemberDto> {
  await requireClassExists(classId);
  requireAdmin(user);
  const member = await findUserByUsername(username, Role.TA);
  await prisma.classTA.createMany({
    data: [{ classId, userId: member.id }],
    skipDuplicates: true
  });
  return member;
}

/** DELETE /v1/classes/{classId}/tas/{userId} — admin only; idempotent 204. */
export async function removeClassTa(
  user: AuthenticatedUser,
  classId: string,
  userId: string
): Promise<void> {
  await requireClassExists(classId);
  requireAdmin(user);
  await prisma.classTA.deleteMany({
    where: { classId, userId }
  });
}

/** POST /v1/classes/{classId}/students — TA of the class or admin; idempotent. */
export async function enrollClassStudent(
  user: AuthenticatedUser,
  classId: string,
  username: string
): Promise<MemberDto> {
  await requireClassStaff(user, classId);
  const member = await findUserByUsername(username, Role.STUDENT);
  await prisma.classStudent.createMany({
    data: [{ classId, userId: member.id }],
    skipDuplicates: true
  });
  return member;
}
