import {
  createVerificationClient,
  verificationOrigin,
} from "./verification-client.mjs";

export const HEALTH_PROGRAM = String.raw`#include <iostream>
#include <vector>
long long sum(const std::vector<int>& a, int n) {
    if (n == 0) return 0;
    return a[n - 1] + sum(a, n - 1);
}
int main() {
    int n;
    if (!(std::cin >> n) || n < 0 || n > 1000) return 1;
    std::vector<int> values(n);
    for (int& value : values) std::cin >> value;
    std::cout << sum(values, n) << '\n';
}
`;

export const HEALTH_TESTS = [
  { input: "0\n", expectedOutput: "0\n" },
  { input: "1\n7\n", expectedOutput: "7\n" },
  { input: "5\n3 -1 3 0 -8\n", expectedOutput: "-3\n" },
  { input: "4\n0 0 0 0\n", expectedOutput: "0\n" },
  { input: "6\n1 2 3 4 5 6\n", expectedOutput: "21\n" },
];

function requireCondition(condition, code, details = {}) {
  if (!condition) {
    const error = new Error(code);
    error.checkCode = code;
    error.details = details;
    throw error;
  }
}

function sequential(items, visit) {
  return items.reduce(
    (previous, item) => previous.then(() => visit(item)),
    Promise.resolve(),
  );
}

async function checkPublicEndpoints(origin, fetchFn, report) {
  await sequential(["/", "/health"], async (path) => {
    const response = await fetchFn(origin + path, {
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    requireCondition(response.status === 200, "PUBLIC_HTTP_FAILED", {
      path,
      httpStatus: response.status,
    });
    if (path === "/health") {
      const body = await response.json();
      requireCondition(
        body.status === "ok" && body.service === "leetkob-backend",
        "HEALTH_BODY_INVALID",
      );
    } else {
      requireCondition(
        response.headers.get("content-type")?.includes("text/html"),
        "FRONTEND_NOT_HTML",
      );
    }
    report.checks.push({
      id: path === "/" ? "AT-01.1-home" : "AT-01.1-health",
      status: "PASS",
    });
  });
}

async function loginAccounts(accounts, request, env) {
  const tokens = {};
  await sequential(accounts, async ([username, role, variable]) => {
    const login = await request("POST", "/v1/auth/login", null, {
      username,
      password: env[variable],
    });
    requireCondition(
      login.status === 200 &&
        typeof login.body.token === "string" &&
        login.body.token.length > 0,
      "LOGIN_FAILED",
      { username, httpStatus: login.status },
    );
    requireCondition(login.body.user?.role === role, "LOGIN_ROLE_INVALID", {
      username,
    });
    tokens[username] = login.body.token;
  });
  return tokens;
}

async function waitForJudged(
  request,
  token,
  submissionId,
  deadline,
  now,
  sleep,
) {
  requireCondition(now() < deadline, "WORKER_DEADLINE_EXCEEDED");
  const judged = await request("GET", `/v1/submissions/${submissionId}`, token);
  requireCondition(judged.status === 200, "READ_SUBMISSION_FAILED");
  requireCondition(judged.body.status !== "FAILED", "WORKER_EXHAUSTED_RETRIES");
  if (judged.body.status === "JUDGED") return judged;
  await sleep(1500);
  return waitForJudged(request, token, submissionId, deadline, now, sleep);
}

function verifyModelCall(calls, verdicts, report) {
  requireCondition(calls.length === 1, "MODEL_CALL_COUNT_INVALID");
  const call = calls[0];
  if (call.status !== "OK") {
    requireCondition(false, "PROVIDER_CALL_FAILED", {
      providerStatus: ["API_ERROR", "TIMEOUT"].includes(call.status)
        ? call.status
        : "INVALID",
    });
  }
  requireCondition(
    call.provider === "gemini" &&
      /^gemini-[a-zA-Z0-9._-]+$/.test(call.model) &&
      typeof call.requestId === "string" &&
      /^[a-zA-Z0-9_-]{1,200}$/.test(call.requestId) &&
      call.inputTokens > 0,
    "REAL_MODEL_NOT_PROVEN",
  );
  requireCondition(
    ["inputTokens", "outputTokens", "ms", "costUsd"].every(
      (field) =>
        typeof call[field] === "number" &&
        Number.isFinite(call[field]) &&
        call[field] >= 0,
    ),
    "MODEL_METRICS_INVALID",
  );
  const semantic = verdicts.find((v) => v.constraintCode === "C2");
  requireCondition(
    semantic?.verdict === "PASS" && semantic.source === "MODEL",
    "SEMANTIC_CHECK_FAILED",
  );
  report.modelCall = Object.fromEntries(
    [
      "provider",
      "model",
      "requestId",
      "status",
      "inputTokens",
      "outputTokens",
      "ms",
      "costUsd",
    ].map((field) => [field, call[field]]),
  );
  report.checks.push({ id: "AT-01.4-real-Gemini", status: "PASS" });
}

async function runJudgeFlow({
  request,
  tokens,
  report,
  deps,
  now,
  deadlineMs,
  sleep,
}) {
  const me = await request("GET", "/v1/me", tokens["ta.a"]);
  requireCondition(me.status === 200, "TA_PROFILE_FAILED");
  const cls = me.body.classes?.find((entry) => entry.code === "CSC13114-01");
  requireCondition(cls, "TEST_CLASS_NOT_FOUND");
  const constraints = [
    { code: "C1", text: "Do not use `std::sort`.", deduction: 2 },
  ];
  if (report.mode === "model")
    constraints.push({
      code: "C2",
      text: "Compute the sum by recursion: the sum function must call itself on a smaller prefix until the empty prefix.",
      deduction: 3,
    });
  const created = await request(
    "POST",
    `/v1/classes/${cls.id}/labs`,
    tokens["ta.a"],
    {
      title: `N1-01 ${report.mode} health ${new Date().toISOString()}`,
      statement:
        "Read n (0 <= n <= 1000), then n integers. Print their sum. Use a recursive sum function. Values can be negative, zero or repeated.",
      tests: HEALTH_TESTS,
      constraints,
    },
  );
  requireCondition(created.status === 201, "CREATE_LAB_FAILED", {
    httpStatus: created.status,
  });
  requireCondition(
    typeof created.body.id === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
        created.body.id,
      ),
    "LAB_ID_INVALID",
  );
  report.labId = created.body.id;
  const submitted = await request(
    "POST",
    `/v1/labs/${report.labId}/submissions`,
    tokens["sv.an"],
    { code: HEALTH_PROGRAM },
  );
  requireCondition(
    submitted.status === 202 && submitted.body.status === "QUEUED",
    "QUEUE_FAILED",
  );
  requireCondition(
    typeof submitted.body.id === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
        submitted.body.id,
      ),
    "SUBMISSION_ID_INVALID",
  );
  report.submissionId = submitted.body.id;
  const judged = await waitForJudged(
    request,
    tokens["sv.an"],
    report.submissionId,
    now() + deadlineMs,
    now,
    sleep,
  );
  requireCondition(
    judged.body.result === "ACCEPTED" &&
      judged.body.testsPassed === HEALTH_TESTS.length &&
      judged.body.testsTotal === HEALTH_TESTS.length,
    "CPP_JUDGE_FAILED",
  );
  report.checks.push({
    id: "AT-01.3-real-judge",
    status: "PASS",
    testsPassed: HEALTH_TESTS.length,
  });
  const queue = await request(
    "GET",
    `/v1/labs/${report.labId}/review-queue`,
    tokens["ta.a"],
  );
  requireCondition(queue.status === 200, "REVIEW_QUEUE_FAILED");
  const verdicts = queue.body.items?.find(
    (item) => item.submission.id === report.submissionId,
  )?.verdicts;
  requireCondition(verdicts?.length === constraints.length, "VERDICTS_MISSING");
  const hard = verdicts.find((v) => v.constraintCode === "C1");
  requireCondition(
    hard?.verdict === "PASS" && hard.source === "HARD_RULE",
    "HARD_RULE_CHECK_FAILED",
  );
  const calls = await deps.readCalls(report.submissionId);
  if (report.mode === "judge") {
    requireCondition(calls.length === 0, "UNEXPECTED_MODEL_CALL");
    report.checks.push({ id: "NO_MODEL_CALL", status: "PASS" });
  } else {
    verifyModelCall(calls, verdicts, report);
  }
}

/** Live acceptance only; injected transports let its failure paths be tested offline. */
export async function runHealth(options = {}, deps = {}) {
  const report = {
    task: "N1-01",
    startedAt: new Date().toISOString(),
    status: "FAIL",
    mode: options.mode ?? "service",
    checks: [],
    labId: null,
    submissionId: null,
  };
  const now = deps.now ?? Date.now;
  const sleep =
    deps.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const fetchFn = deps.fetchFn ?? globalThis.fetch;
  try {
    requireCondition(
      ["service", "judge", "model"].includes(report.mode),
      "INVALID_MODE",
    );
    const origin = verificationOrigin(
      options.origin ?? "https://ctt5.japaneast.cloudapp.azure.com",
    );
    report.origin = origin;
    const request = deps.request ?? createVerificationClient(origin);
    const deadlineMs = options.deadlineMs ?? 120000;
    requireCondition(
      Number.isSafeInteger(deadlineMs) &&
        deadlineMs > 0 &&
        deadlineMs <= 120000,
      "INVALID_DEADLINE",
    );
    const accounts = [
      ["admin", "ADMIN", "SEED_PASSWORD_ADMIN"],
      ["ta.a", "TA", "SEED_PASSWORD_TA_A"],
      ["sv.an", "STUDENT", "SEED_PASSWORD_STUDENT_AN"],
    ];
    for (const [, , variable] of accounts) {
      requireCondition(
        Boolean(options.env?.[variable]),
        "MISSING_ACCOUNT_CONFIG",
      );
    }
    // Fail before creating data if model-call evidence cannot be read.
    if (report.mode !== "service") {
      requireCondition(
        typeof deps.readCalls === "function",
        "MODEL_EVIDENCE_UNAVAILABLE",
      );
    }
    await checkPublicEndpoints(origin, fetchFn, report);
    const tokens = await loginAccounts(accounts, request, options.env);
    report.checks.push({ id: "AT-01.2-three-role-logins", status: "PASS" });
    if (report.mode === "service") {
      report.status = "PASS";
      report.coverage =
        "HTTPS and account API only; worker/model NOT exercised";
      return report;
    }
    await runJudgeFlow({
      request,
      tokens,
      report,
      deps,
      now,
      deadlineMs,
      sleep,
    });
    report.status = "PASS";
    report.coverage =
      report.mode === "model"
        ? "HTTPS, accounts, queue, real C++ judge and Gemini"
        : "HTTPS, accounts, queue and real C++ judge; no Gemini call";
    report.note =
      "Dedicated lab retained DRAFT. No automatic review, publish or deletion.";
  } catch (error) {
    // Never print raw errors: they may contain credentials, HTTP bodies or URLs with tokens.
    report.error = error.checkCode ?? "INFRASTRUCTURE_OR_RESPONSE_ERROR";
    if (error.checkCode) report.details = error.details;
  } finally {
    report.finishedAt = new Date().toISOString();
  }
  return report;
}
