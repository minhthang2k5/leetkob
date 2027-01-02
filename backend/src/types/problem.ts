export interface ProblemErrorDetail {
  parameter?: string;
  pointer?: string;
  detail: string;
}

export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  detail: string;
  instance: string;
  code: string;
  errors?: ProblemErrorDetail[];
}

export const PROBLEM_TYPES = {
  INVALID_REQUEST: {
    slug: 'invalid-request',
    status: 400,
    code: 'INVALID_REQUEST',
    title: 'Invalid request'
  },
  UNAUTHORIZED: {
    slug: 'unauthorized',
    status: 401,
    code: 'UNAUTHORIZED',
    title: 'Unauthorized'
  },
  INVALID_CREDENTIALS: {
    slug: 'invalid-credentials',
    status: 401,
    code: 'INVALID_CREDENTIALS',
    title: 'Invalid credentials'
  },
  FORBIDDEN: {
    slug: 'forbidden',
    status: 403,
    code: 'FORBIDDEN',
    title: 'Forbidden'
  },
  NOT_FOUND: {
    slug: 'not-found',
    status: 404,
    code: 'LAB_NOT_FOUND',
    title: 'Lab not found'
  },
  ROUTE_NOT_FOUND: {
    slug: 'route-not-found',
    status: 404,
    code: 'ROUTE_NOT_FOUND',
    title: 'Route not found'
  },
  REVIEWS_PENDING: {
    slug: 'reviews-pending',
    status: 409,
    code: 'REVIEWS_PENDING',
    title: 'Required reviews are pending'
  },
  CLASS_NOT_FOUND: {
    slug: 'class-not-found',
    status: 404,
    code: 'CLASS_NOT_FOUND',
    title: 'Class not found'
  },
  SUBMISSION_NOT_FOUND: {
    slug: 'submission-not-found',
    status: 404,
    code: 'SUBMISSION_NOT_FOUND',
    title: 'Submission not found'
  },
  VERDICT_NOT_FOUND: {
    slug: 'verdict-not-found',
    status: 404,
    code: 'VERDICT_NOT_FOUND',
    title: 'Verdict not found'
  },
  LAB_PUBLISHED: {
    slug: 'lab-published',
    status: 409,
    code: 'LAB_PUBLISHED',
    title: 'Lab already published'
  },
  RESULTS_NOT_PUBLISHED: {
    slug: 'results-not-published',
    status: 409,
    code: 'RESULTS_NOT_PUBLISHED',
    title: 'Results not published'
  },
  RATE_LIMITED: {
    slug: 'rate-limited',
    status: 429,
    code: 'RATE_LIMITED',
    title: 'Too many submissions'
  },
  // PA#5: docs/contract/pa5-interfaces.md, section 1.
  SUBMISSIONS_PENDING: {
    slug: 'submissions-pending',
    status: 409,
    code: 'SUBMISSIONS_PENDING',
    title: 'Submissions are still being judged'
  },
  APPEAL_WINDOW_CLOSED: {
    slug: 'appeal-window-closed',
    status: 409,
    code: 'APPEAL_WINDOW_CLOSED',
    title: 'Appeal window closed'
  },
  NOT_APPEALABLE: {
    slug: 'not-appealable',
    status: 409,
    code: 'NOT_APPEALABLE',
    title: 'Nothing to appeal'
  },
  APPEAL_EXISTS: {
    slug: 'appeal-exists',
    status: 409,
    code: 'APPEAL_EXISTS',
    title: 'Deduction already appealed'
  },
  APPEAL_NOT_FOUND: {
    slug: 'appeal-not-found',
    status: 404,
    code: 'APPEAL_NOT_FOUND',
    title: 'Appeal not found'
  },
  APPEAL_DECIDED: {
    slug: 'appeal-decided',
    status: 409,
    code: 'APPEAL_DECIDED',
    title: 'Appeal already decided'
  },
  SUBMISSION_NOT_COUNTED: {
    slug: 'submission-not-counted',
    status: 409,
    code: 'SUBMISSION_NOT_COUNTED',
    title: 'Submission does not count'
  },
  IDEMPOTENCY_KEY_REUSED: {
    slug: 'idempotency-key-reused',
    status: 409,
    code: 'IDEMPOTENCY_KEY_REUSED',
    title: 'Idempotency key reused'
  },
  LAB_CLOSED: {
    slug: 'lab-closed',
    status: 409,
    code: 'LAB_CLOSED',
    title: 'Lab takes no more submissions'
  },
  LAB_OPEN: {
    slug: 'lab-open',
    status: 409,
    code: 'LAB_OPEN',
    title: 'Lab still takes submissions'
  },
  // PA#6: docs/contract/pa6-interfaces.md, section 1 (section 2: classes and members).
  CLASS_CODE_EXISTS: {
    slug: 'class-code-exists',
    status: 409,
    code: 'CLASS_CODE_EXISTS',
    title: 'Class code already used'
  },
  USER_NOT_FOUND: {
    slug: 'user-not-found',
    status: 404,
    code: 'USER_NOT_FOUND',
    title: 'User not found'
  },
  USER_ROLE_MISMATCH: {
    slug: 'user-role-mismatch',
    status: 409,
    code: 'USER_ROLE_MISMATCH',
    title: 'Account has another role'
  },
  // PA#6: docs/contract/pa6-interfaces.md, section 1 (the types of section 5).
  CONSTRAINT_NOT_FOUND: {
    slug: 'constraint-not-found',
    status: 404,
    code: 'CONSTRAINT_NOT_FOUND',
    title: 'Constraint not found'
  },
  DEDUCTION_INCREASE: {
    slug: 'deduction-increase',
    status: 409,
    code: 'DEDUCTION_INCREASE',
    title: 'A deduction can only be lowered'
  },
  RECHECKS_PENDING: {
    slug: 'rechecks-pending',
    status: 409,
    code: 'RECHECKS_PENDING',
    title: 'Constraints are being rechecked'
  },
  INTERNAL: {
    slug: 'internal',
    status: 500,
    code: 'INTERNAL_ERROR',
    title: 'Internal server error'
  }
} as const;
