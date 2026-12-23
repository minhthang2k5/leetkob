import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";

export const DEFAULT_LAB_PAYLOAD = {
  title: "PA#5 Load Test — Reverse Array In Place",
  statement:
    "Read an integer n followed by n integers. Reverse the array in place using a two-pointer loop and print the result separated by spaces.",
  tests: [
    { input: "5\n1 2 3 4 5\n", expectedOutput: "5 4 3 2 1\n" },
    { input: "4\n10 20 30 40\n", expectedOutput: "40 30 20 10\n" },
  ],
  constraints: [
    { code: "C1", text: "Do not use `std::reverse`.", deduction: 3 },
    {
      code: "C2",
      text: "Reverse the array in place without allocating a second array or vector.",
      deduction: 3,
    },
  ],
};

export const SAMPLE_CPP_SUBMISSION = [
  "#include <iostream>",
  "#include <vector>",
  "using namespace std;",
  "",
  "int main() {",
  "    int n;",
  "    if (!(cin >> n)) return 0;",
  "    vector<int> a(n);",
  "    for (int i = 0; i < n; ++i) cin >> a[i];",
  "    int l = 0, r = n - 1;",
  "    while (l < r) {",
  "        int tmp = a[l];",
  "        a[l] = a[r];",
  "        a[r] = tmp;",
  "        ++l;",
  "        --r;",
  "    }",
  "    for (int i = 0; i < n; ++i) {",
  '        if (i) cout << " ";',
  "        cout << a[i];",
  "    }",
  '    cout << "\\n";',
  "    return 0;",
  "}",
  "",
].join("\n");

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function readConfig(env = process.env) {
  const baseUrl = env.BASE_URL?.trim().replace(/\/+$/, "");
  if (!baseUrl) throw new Error("BASE_URL is required.");

  const taUsername = env.TA_USERNAME?.trim() || "ta.a";
  const taPassword = env.TA_PASSWORD;
  if (!taPassword) throw new Error("TA_PASSWORD is required.");

  const studentPassword = env.STUDENT_PASSWORD;
  if (!studentPassword) throw new Error("STUDENT_PASSWORD is required.");

  const studentCount = Number(env.STUDENT_COUNT ?? 80);
  if (
    !Number.isInteger(studentCount) ||
    studentCount < 1 ||
    studentCount > 500
  ) {
    throw new Error("STUDENT_COUNT must be an integer between 1 and 500.");
  }

  return {
    baseUrl,
    taUsername,
    taPassword,
    classCode: env.CLASS_CODE?.trim() || "CSC13114-01",
    studentPrefix: env.STUDENT_PREFIX?.trim() || "load.sv.",
    studentCount,
    studentPassword,
    windowSeconds: Number(env.WINDOW_SECONDS ?? 10),
    pollIntervalMs: Number(env.POLL_INTERVAL_MS ?? 3000),
    maxWaitSeconds: Number(env.MAX_WAIT_SECONDS ?? 840),
    maxRetries429: Number(env.MAX_RETRIES_429 ?? 5),
    loginConcurrency: Number(env.LOGIN_CONCURRENCY ?? 10),
    runId: (env.RUN_ID?.trim() || randomUUID().slice(0, 8)).replaceAll(
      /[^A-Za-z0-9._-]/g,
      "",
    ),
  };
}

export function buildStudentUsernames(count, prefix) {
  const width = Math.max(2, String(count).length);
  const out = [];
  for (let i = 1; i <= count; i += 1) {
    out.push(`${prefix}${String(i).padStart(width, "0")}`);
  }
  return out;
}

export function percentile(values, p) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
  );
  return Number(sorted[idx].toFixed(3));
}

export function summarizeLatencies(values) {
  if (values.length === 0)
    return { p50: null, p95: null, p99: null, max: null };
  return {
    p50: percentile(values, 50),
    p95: percentile(values, 95),
    p99: percentile(values, 99),
    max: Number(Math.max(...values).toFixed(3)),
  };
}

const REQUEST_TIMEOUT_MS = 30_000;
const MAX_TRANSIENT_RETRIES = 5;

/**
 * One request. A dropped connection or a timeout is an answer too, with status 0: one lost
 * packet must not end the run without a report.
 */
async function apiJson(fetchFn, url, options) {
  let res;
  let text;
  try {
    res = await fetchFn(url, {
      ...options,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    text = await res.text();
  } catch {
    return { status: 0, headers: new Headers(), body: null };
  }
  let body = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  }
  return { status: res.status, headers: res.headers, body };
}

const isTransient = (status) => status === 0 || status >= 500;

/** For the requests around the burst: try again while the network or the server is unwell. */
async function apiJsonRetrying(fetchFn, sleepFn, url, options) {
  let res = await apiJson(fetchFn, url, options);
  for (
    let i = 0;
    i < MAX_TRANSIENT_RETRIES && isTransient(res.status);
    i += 1
  ) {
    await sleepFn(1000);
    res = await apiJson(fetchFn, url, options);
  }
  return res;
}

async function loginUser(fetchFn, sleepFn, baseUrl, username, password) {
  const res = await apiJsonRetrying(
    fetchFn,
    sleepFn,
    `${baseUrl}/v1/auth/login`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    },
  );
  if (res.status !== 200 || typeof res.body?.token !== "string") {
    throw new Error(`Login failed for ${username} (HTTP ${res.status}).`);
  }
  return res.body.token;
}

async function resolveClassId(fetchFn, sleepFn, baseUrl, taToken, classCode) {
  const res = await apiJsonRetrying(fetchFn, sleepFn, `${baseUrl}/v1/me`, {
    method: "GET",
    headers: { Authorization: `Bearer ${taToken}` },
  });
  if (res.status !== 200 || !Array.isArray(res.body?.classes)) {
    throw new Error(`GET /v1/me failed (HTTP ${res.status}).`);
  }
  const match =
    res.body.classes.find((c) => c.code === classCode) ?? res.body.classes[0];
  if (!match?.id) {
    throw new Error(`No class found matching ${classCode} for TA.`);
  }
  return match.id;
}

async function createLab(fetchFn, sleepFn, baseUrl, taToken, classId, runId) {
  const payload = {
    ...DEFAULT_LAB_PAYLOAD,
    title: `${DEFAULT_LAB_PAYLOAD.title} [${runId}]`,
  };
  const res = await apiJsonRetrying(
    fetchFn,
    sleepFn,
    `${baseUrl}/v1/classes/${classId}/labs`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${taToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    },
  );
  if (res.status !== 201 || typeof res.body?.id !== "string") {
    throw new Error(`Create lab failed (HTTP ${res.status}).`);
  }
  return res.body.id;
}

async function loginStudentsBatched(fetchFn, sleepFn, config) {
  const usernames = buildStudentUsernames(
    config.studentCount,
    config.studentPrefix,
  );
  const tokens = new Array(usernames.length);
  const batchSize = Math.max(1, config.loginConcurrency);

  for (let start = 0; start < usernames.length; start += batchSize) {
    const slice = usernames.slice(start, start + batchSize);
    const batchTokens = await Promise.all(
      slice.map((username) =>
        loginUser(
          fetchFn,
          sleepFn,
          config.baseUrl,
          username,
          config.studentPassword,
        ),
      ),
    );
    for (let j = 0; j < batchTokens.length; j += 1) {
      tokens[start + j] = { username: slice[j], token: batchTokens[j] };
    }
  }
  return tokens;
}

function parseRetryAfterMs(headers) {
  const raw = headers.get("retry-after");
  const sec = Number(raw);
  if (Number.isFinite(sec) && sec > 0) {
    return Math.min(sec, 60) * 1000;
  }
  return 2000;
}

/** The last request leaves this long before the window ends: "within 10 seconds" with timer drift. */
const WINDOW_MARGIN_MS = 250;

export function staggerMsFor(index, studentCount, windowSeconds) {
  const spanMs = Math.max(0, windowSeconds * 1000 - WINDOW_MARGIN_MS);
  return studentCount > 1
    ? Math.floor((index / (studentCount - 1)) * spanMs)
    : 0;
}

/**
 * Submissions created more than once. Each student sends one, so any further row of the same
 * student is a duplicate, also when another student's submission failed and the total still
 * adds up. Without names, a row nobody was told about is one.
 */
export function countDuplicates(rows, acknowledgedIds) {
  const names = rows.map((r) => r.studentName).filter(Boolean);
  if (rows.length > 0 && names.length === rows.length)
    return rows.length - new Set(names).size;
  return rows.filter((r) => !acknowledgedIds.has(r.id)).length;
}

async function submitWithRetry(
  fetchFn,
  sleepFn,
  config,
  labId,
  student,
  index,
  sentAtMs,
) {
  const idempotencyKey = `load-${config.runId}-${String(index + 1).padStart(3, "0")}`;
  const staggerMs = staggerMsFor(
    index,
    config.studentCount,
    config.windowSeconds,
  );

  if (staggerMs > 0) await sleepFn(staggerMs);

  let retries429 = 0;
  let http5xx = 0;
  let networkErrors = 0;
  let replayed = false;
  const startedAt = Date.now();
  sentAtMs.push(startedAt);
  const outcome = (rest) => ({
    submissionId: null,
    idempotencyKey,
    retries429,
    http5xx,
    networkErrors,
    replayed,
    submitLatencyMs: Date.now() - startedAt,
    ...rest,
  });

  // Always the same Idempotency-Key: when only the answer was lost, trying again returns the
  // submission that exists instead of creating a second one.
  for (;;) {
    const res = await apiJson(
      fetchFn,
      `${config.baseUrl}/v1/labs/${labId}/submissions`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${student.token}`,
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({ code: SAMPLE_CPP_SUBMISSION }),
      },
    );

    if (res.status === 202 && typeof res.body?.id === "string") {
      if (res.headers.get("idempotent-replayed") === "true") replayed = true;
      return outcome({ ok: true, submissionId: res.body.id });
    }

    if (res.status === 429 && retries429 < config.maxRetries429) {
      retries429 += 1;
      await sleepFn(parseRetryAfterMs(res.headers));
      continue;
    }

    if (isTransient(res.status)) {
      // Every 5xx is still counted and still fails the run; retrying only saves the submission.
      if (res.status === 0) networkErrors += 1;
      else http5xx += 1;
      if (networkErrors + http5xx <= MAX_TRANSIENT_RETRIES) {
        await sleepFn(1000);
        continue;
      }
    }

    return outcome({ ok: false, status: res.status || "NETWORK_ERROR" });
  }
}

async function pollUntilSettled(
  fetchFn,
  sleepFn,
  config,
  labId,
  taToken,
  expectedCount,
  startMs,
) {
  const deadlineMs = startMs + config.maxWaitSeconds * 1000;
  let lastRows = [];
  let poll5xx = 0;
  let pollNetworkErrors = 0;

  while (Date.now() <= deadlineMs) {
    const res = await apiJson(
      fetchFn,
      `${config.baseUrl}/v1/labs/${labId}/submissions`,
      {
        method: "GET",
        headers: { Authorization: `Bearer ${taToken}` },
      },
    );

    if (res.status === 0) {
      pollNetworkErrors += 1;
    } else if (res.status >= 500) {
      poll5xx += 1;
    } else if (res.status === 200 && Array.isArray(res.body)) {
      lastRows = res.body;
      const done = lastRows.filter(
        (r) => r.status === "JUDGED" || r.status === "FAILED",
      ).length;
      if (lastRows.length >= expectedCount && done >= lastRows.length) {
        return { rows: lastRows, poll5xx, pollNetworkErrors, timedOut: false };
      }
    }

    if (Date.now() + config.pollIntervalMs > deadlineMs) break;
    await sleepFn(config.pollIntervalMs);
  }

  return { rows: lastRows, poll5xx, pollNetworkErrors, timedOut: true };
}

export async function runLoadTest(config, deps = {}) {
  const fetchFn = deps.fetchFn ?? globalThis.fetch;
  const sleepFn = deps.sleepFn ?? defaultSleep;

  const taToken = await loginUser(
    fetchFn,
    sleepFn,
    config.baseUrl,
    config.taUsername,
    config.taPassword,
  );
  const classId = await resolveClassId(
    fetchFn,
    sleepFn,
    config.baseUrl,
    taToken,
    config.classCode,
  );
  const students = await loginStudentsBatched(fetchFn, sleepFn, config);
  const labId = await createLab(
    fetchFn,
    sleepFn,
    config.baseUrl,
    taToken,
    classId,
    config.runId,
  );

  const burstStartMs = Date.now();
  const sentAtMs = [];
  const submitResults = await Promise.all(
    students.map((student, idx) =>
      submitWithRetry(fetchFn, sleepFn, config, labId, student, idx, sentAtMs),
    ),
  );
  const submitWindowSec = Number(
    ((Date.now() - burstStartMs) / 1000).toFixed(3),
  );
  // First request sent to last request sent; submitWindowSec also waits for the last answer.
  const sendWindowSec = Number(
    ((Math.max(...sentAtMs) - Math.min(...sentAtMs)) / 1000).toFixed(3),
  );

  const acceptedSubmissions = submitResults.filter((r) => r.ok);
  const { rows, poll5xx, pollNetworkErrors, timedOut } = await pollUntilSettled(
    fetchFn,
    sleepFn,
    config,
    labId,
    taToken,
    acceptedSubmissions.length,
    burstStartMs,
  );
  const totalElapsedSec = Number(
    ((Date.now() - burstStartMs) / 1000).toFixed(3),
  );

  const uniqueSubmissionIds = new Set(rows.map((r) => r.id));
  const acknowledgedIds = new Set(
    acceptedSubmissions.map((r) => r.submissionId),
  );
  const duplicates = countDuplicates(rows, acknowledgedIds);
  const lost = [...acknowledgedIds].filter(
    (id) => !uniqueSubmissionIds.has(id),
  ).length;
  const judged = rows.filter((r) => r.status === "JUDGED").length;
  const accepted = rows.filter((r) => r.result === "ACCEPTED").length;
  const failed = rows.filter((r) => r.status === "FAILED").length;
  const pending = rows.length - judged - failed;

  const byResult = {};
  for (const row of rows) {
    if (row.result) {
      byResult[row.result] = (byResult[row.result] ?? 0) + 1;
    }
  }

  const failedSubmitResults = submitResults.filter((r) => !r.ok);
  const failedSubmitByStatus = {};
  for (const r of failedSubmitResults) {
    const key = String(r.status ?? "NETWORK_ERROR");
    failedSubmitByStatus[key] = (failedSubmitByStatus[key] ?? 0) + 1;
  }

  const http429Retries = submitResults.reduce(
    (sum, r) => sum + r.retries429,
    0,
  );
  const http5xx =
    submitResults.reduce((sum, r) => sum + r.http5xx, 0) + poll5xx;
  const networkErrors =
    submitResults.reduce((sum, r) => sum + r.networkErrors, 0) +
    pollNetworkErrors;
  const replayedResponses = submitResults.filter((r) => r.replayed).length;

  let submissionsReachedModel = null;
  let modelCallsCount = null;
  let modelOkCalls = null;
  let modelErrorCalls = null;
  let modelTimeoutCalls = null;
  let modelCostUsd = null;
  let unsureVerdicts = null;

  const reviewRes = await apiJsonRetrying(
    fetchFn,
    sleepFn,
    `${config.baseUrl}/v1/labs/${labId}/review-queue`,
    {
      method: "GET",
      headers: { Authorization: `Bearer ${taToken}` },
    },
  );
  if (
    reviewRes.status === 200 &&
    reviewRes.body &&
    typeof reviewRes.body === "object"
  ) {
    const items = Array.isArray(reviewRes.body.items)
      ? reviewRes.body.items
      : [];
    unsureVerdicts = items.reduce(
      (sum, item) =>
        sum +
        (Array.isArray(item.verdicts)
          ? item.verdicts.filter((v) => v.verdict === "UNSURE").length
          : 0),
      0,
    );
    const usage = reviewRes.body.modelUsage;
    if (usage && typeof usage === "object") {
      submissionsReachedModel = usage.submissionsReachedModel ?? 0;
      modelCallsCount = usage.callsCount ?? 0;
      modelOkCalls = usage.okCalls ?? 0;
      modelErrorCalls = usage.errorCalls ?? 0;
      modelTimeoutCalls = usage.timeoutCalls ?? 0;
      modelCostUsd = usage.costUsd ?? 0;
    } else {
      submissionsReachedModel = items.filter(
        (item) =>
          Array.isArray(item.verdicts) &&
          item.verdicts.some((v) => v.source === "MODEL"),
      ).length;
    }
  }

  const submitLatenciesMs = submitResults.map((r) => r.submitLatencyMs);
  const e2eLatenciesSec = rows
    .filter((r) => r.createdAt && r.judgedAt)
    .map((r) =>
      Math.max(0, (Date.parse(r.judgedAt) - Date.parse(r.createdAt)) / 1000),
    );

  const pass =
    !timedOut &&
    acceptedSubmissions.length === config.studentCount &&
    uniqueSubmissionIds.size === config.studentCount &&
    judged === config.studentCount &&
    duplicates === 0 &&
    lost === 0 &&
    http5xx === 0 &&
    totalElapsedSec <= config.maxWaitSeconds;

  return {
    runId: config.runId,
    labId,
    targetCount: config.studentCount,
    submittedOk: acceptedSubmissions.length,
    failedSubmitCount: failedSubmitResults.length,
    failedSubmitByStatus,
    uniqueSubmissions: uniqueSubmissionIds.size,
    duplicates,
    lost,
    judged,
    accepted,
    byResult,
    failed,
    pending,
    http429Retries,
    http5xx,
    networkErrors,
    replayedResponses,
    sendWindowSec,
    submitWindowSec,
    queueDrainSec: totalElapsedSec,
    totalElapsedSec,
    timedOut,
    submissionsReachedModel,
    modelCallsCount,
    modelOkCalls,
    modelErrorCalls,
    modelTimeoutCalls,
    modelCostUsd,
    unsureVerdicts,
    submitLatencyMs: summarizeLatencies(submitLatenciesMs),
    e2eLatencySec: summarizeLatencies(e2eLatenciesSec),
    pass,
  };
}

async function main() {
  const config = readConfig(process.env);
  const summary = await runLoadTest(config);
  console.log(JSON.stringify(summary, null, 2));
  if (!summary.pass) {
    process.exitCode = 1;
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch((err) => {
    console.error(
      `[load-test] ${err instanceof Error ? err.message : String(err)}`,
    );
    process.exitCode = 1;
  });
}
