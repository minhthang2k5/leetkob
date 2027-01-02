// Shapes the UI expects from the backend: docs/contract/pa3-interfaces.md, Part B.
// If this file and the contract disagree, the contract wins and this file follows it.

export type Role = 'ADMIN' | 'TA' | 'STUDENT';

export interface User {
  id: string;
  name: string;
  username: string;
  role: Role;
}

export interface ClassSummary {
  id: string;
  code: string;
  name: string;
}

export interface Member {
  id: string;
  name: string;
  username: string;
}

export interface ClassMembers {
  class: ClassSummary;
  tas: Member[];
  students: Member[];
}

export interface Me {
  user: User;
  classes: ClassSummary[];
}

export type LabStatus = 'DRAFT' | 'PUBLISHED';

/** Contract B.4 `stats`: staff only, the numbers on a lab card. */
export interface LabStats {
  submissions: number;
  studentsSubmitted: number;
  students: number;
  constraints: number;
  requiredReviews: number;
  reviewedRequired: number;
}

/** Contract B.4 `mine`: student only. `score` is null until the lab is published. */
export interface LabMine {
  submissions: number;
  constraints: number;
  score: number | null;
}

export interface LabSummary {
  id: string;
  classId: string;
  title: string;
  status: LabStatus;
  publishedAt: string | null;
  createdAt: string;
  /** The announced deadline; null when the lab stays open until a TA closes it. */
  dueAt: string | null;
  /** Set when a TA closed the lab before `dueAt`. */
  closedAt: string | null;
  /** Whether a submission would be taken now, by the server's clock. */
  isOpen: boolean;
  stats?: LabStats;
  mine?: LabMine;
}

export interface TestCase {
  input: string;
  expectedOutput: string;
}

export type ConstraintKind = 'BAN_LIST' | 'SEMANTIC';

export interface Constraint {
  id: string;
  code: string;
  text: string;
  /** Marks lost when a TA confirms the violation; students see it too (FAQ-06). */
  deduction: number;
  kind: ConstraintKind;
  /** 1 when created, one more for each edit (PA#6 section 5). */
  revision: number;
  /** Null until edited. */
  updatedAt: string | null;
}

/** One edit or deletion of a constraint before publish (FAQ-07). */
export interface ConstraintRevision {
  id: string;
  constraintId: string;
  constraintCode: string;
  action: 'EDITED' | 'DELETED';
  oldText: string;
  /** Null when deleted, like `newDeduction`. */
  newText: string | null;
  oldDeduction: number;
  newDeduction: number | null;
  createdAt: string;
  /** Staff only. */
  changedBy?: string | null;
}

export interface LabLimits {
  cpuSeconds: number;
  wallSeconds: number;
  memoryMb: number;
}

export interface Lab extends LabSummary {
  statement: string;
  limits: LabLimits;
  /** Staff only (PA#6 section 6): null means deployment cap applies. */
  costCapUsd?: number | null;
  tests: TestCase[];
  constraints: Constraint[];
  /** The latest edit or deletion of a constraint, or null. */
  constraintsChangedAt: string | null;
}

export interface NewLab {
  title: string;
  statement: string;
  tests: TestCase[];
  constraints: { code: string; text: string; deduction: number }[];
  dueAt?: string | null;
  limits?: { cpuSeconds?: number; memoryMb?: number };
  costCapUsd?: number | null;
}

export type JudgeResult =
  | 'ACCEPTED'
  | 'WRONG_ANSWER'
  | 'TIME_LIMIT'
  | 'MEMORY_LIMIT'
  | 'RUNTIME_ERROR'
  | 'COMPILE_ERROR'
  | 'OUTPUT_LIMIT';

export type TestResult = Exclude<JudgeResult, 'COMPILE_ERROR'>;

export type SubmissionStatus = 'QUEUED' | 'RUNNING' | 'JUDGED' | 'FAILED';

export interface Submission {
  id: string;
  labId: string;
  studentName?: string;
  createdAt: string;
  judgedAt: string | null;
  status: SubmissionStatus;
  result: JudgeResult | null;
  testsPassed: number | null;
  testsTotal: number | null;
  /** Ordered per-test results; null until judged or for pre-PA#6 submissions. */
  testResults: TestResult[] | null;
  compileOutput: string | null;
}

/** Contract B.5: only the single-submission route carries the code, as submitted. */
export interface SubmissionDetail extends Submission {
  code: string;
}

export type VerdictValue = 'PASS' | 'VIOLATION' | 'UNSURE';
export type VerdictSource = 'HARD_RULE' | 'MODEL' | 'GUARDRAIL';
export type ReviewDecision = 'CONFIRMED' | 'OVERRIDDEN_PASS' | 'OVERRIDDEN_VIOLATION';

export interface EvidenceLine {
  line: number;
  text: string;
}

/** One change of the verdict in force, by a TA (contract B.6, FAQ-10). Staff only. */
export interface VerdictChange {
  id: string;
  from: VerdictValue;
  to: VerdictValue;
  note: string | null;
  createdAt: string;
  changedBy: string | null;
}

export interface Verdict {
  id: string;
  constraintId: string;
  constraintCode: string;
  constraintText: string;
  deduction: number;
  verdict: VerdictValue;
  source: VerdictSource;
  evidence: EvidenceLine[];
  reason: string | null;
  requiresReview: boolean;
  isSampled: boolean;
  isReviewed: boolean;
  /** Its constraint changed and the worker has not checked it again yet (PA#6 section 5.5). */
  isRechecking: boolean;
  decision: ReviewDecision | null;
  reviewNote: string | null;
  /** Oldest first. */
  changes: VerdictChange[];
}

export interface ReviewItem {
  submission: Submission;
  code: string;
  verdicts: Verdict[];
}

export interface ReviewQueue {
  labId: string;
  labStatus: LabStatus;
  pendingCount: number;
  items: ReviewItem[];
}

/** Contract B.7: marks out of 10, from the latest Accepted submission. */
export type FinalOutcome = 'PASS' | 'VIOLATION' | 'PENDING_REVIEW';

export interface ResultConstraint {
  constraintId: string;
  code: string;
  text: string;
  deduction: number;
  outcome: FinalOutcome;
  deducted: number;
  evidence: EvidenceLine[];
  /** The TA's note; null unless the outcome is VIOLATION (FAQ-08). */
  note: string | null;
  /** Why marks came off: the TA's note, or the automatic reason (pa5-interfaces.md §3). */
  reason: string | null;
  appeal: Appeal | null;
}

/** docs/contract/pa5-interfaces.md section 2: one appeal per deduction. */
export type AppealStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED';

export interface Appeal {
  id: string;
  labId: string;
  submissionId: string;
  constraintId: string;
  constraintCode: string;
  /** Staff only. */
  studentName?: string;
  status: AppealStatus;
  explanation: string;
  createdAt: string;
  reason: string | null;
  decidedAt: string | null;
  /** Staff only. */
  decidedBy?: string | null;
}

/** Section 3: every change of a mark after publish, oldest first. */
export interface MarkChange {
  id: string;
  kind: 'APPEAL_ACCEPTED' | 'MANUAL_ADJUSTMENT';
  oldScore: number;
  newScore: number;
  reason: string;
  createdAt: string;
  /** Staff only. */
  changedBy?: string | null;
}

/** FAQ-13: appeals close 7 × 24 hours after publish. */
export const APPEAL_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
export const APPEAL_TEXT_MAX = 2000;

export interface StudentResult {
  studentId: string;
  studentName: string;
  status: 'SCORED' | 'NO_ACCEPTED_SUBMISSION';
  submissionId: string | null;
  submittedAt: string | null;
  /** The current mark: the latest MarkChange, else the formula; 0 when the counted submission is not Accepted. */
  score: number;
  totalDeduction: number;
  constraints: ResultConstraint[];
  markChanges: MarkChange[];
}

export interface LabResults {
  labId: string;
  labStatus: LabStatus;
  publishedAt: string | null;
  items: StudentResult[];
}

export const FULL_MARKS = 10;

export interface PublishReceipt {
  labId: string;
  status: 'PUBLISHED';
  publishedAt: string;
}

/** Every call the UI makes. The real client and the mock both implement it. */
export interface Api {
  login(username: string, password: string): Promise<{ token: string; user: User }>;
  me(): Promise<Me>;
  /** PA#6 section 2: classes and members (FAQ-01). */
  createClass(input: { code: string; name: string }): Promise<ClassSummary>;
  getClassMembers(classId: string): Promise<ClassMembers>;
  assignClassTa(classId: string, username: string): Promise<Member>;
  removeClassTa(classId: string, userId: string): Promise<void>;
  enrollClassStudent(classId: string, username: string): Promise<Member>;
  listLabs(classId: string): Promise<LabSummary[]>;
  createLab(classId: string, lab: NewLab): Promise<Lab>;
  getLab(labId: string): Promise<Lab>;
  /** PA#6 section 5: reword, or lower the deduction, before publish. */
  editConstraint(
    labId: string,
    constraintId: string,
    edit: { text?: string; deduction?: number }
  ): Promise<Constraint>;
  deleteConstraint(labId: string, constraintId: string): Promise<void>;
  /** Newest first. */
  listConstraintRevisions(labId: string): Promise<ConstraintRevision[]>;
  submit(labId: string, code: string): Promise<Submission>;
  listSubmissions(labId: string): Promise<Submission[]>;
  getSubmission(submissionId: string): Promise<SubmissionDetail>;
  getReviewQueue(labId: string): Promise<ReviewQueue>;
  review(
    verdictId: string,
    decision: ReviewDecision,
    note?: string,
    evidence?: EvidenceLine[]
  ): Promise<Verdict>;
  /** Stops submissions before the deadline (pa5-interfaces.md section 11). */
  closeLab(labId: string): Promise<LabSummary>;
  publish(labId: string): Promise<PublishReceipt>;
  getResults(labId: string): Promise<LabResults>;
  createAppeal(
    submissionId: string,
    constraintId: string,
    explanation: string
  ): Promise<Appeal>;
  listAppeals(labId: string): Promise<Appeal[]>;
  decideAppeal(
    appealId: string,
    decision: 'ACCEPTED' | 'REJECTED',
    reason: string
  ): Promise<Appeal>;
  adjustMark(submissionId: string, score: number, reason: string): Promise<MarkChange>;
}
