import test from "node:test";
import assert from "node:assert/strict";
import {
  buildStudentUsernames,
  countDuplicates,
  percentile,
  runLoadTest,
  staggerMsFor,
} from "../src/load-test.mjs";

test("buildStudentUsernames pads 80 usernames cleanly", () => {
  const names = buildStudentUsernames(80, "load.sv.");
  assert.equal(names.length, 80);
  assert.equal(names[0], "load.sv.01");
  assert.equal(names[79], "load.sv.80");
});

test("percentile computes p50/p95/p99 accurately", () => {
  const vals = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  assert.equal(percentile(vals, 50), 5);
  assert.equal(percentile(vals, 95), 10);
  assert.equal(percentile(vals, 99), 10);
});

test("all 80 submissions leave within the 10 second window, spread over it", () => {
  const times = Array.from({ length: 80 }, (_, i) => staggerMsFor(i, 80, 10));
  assert.equal(times[0], 0);
  assert.ok(times[79] < 10_000 && times[79] > 9_500, String(times[79]));
  assert.ok(times.every((t, i) => i === 0 || t > times[i - 1]));
  assert.equal(staggerMsFor(5, 80, 0), 0);
});

test("a duplicate is counted even when a failed submission keeps the total at the target", () => {
  // 3 students: one submission failed, another was created twice, so there are 3 rows.
  const rows = [
    { id: "a", studentName: "Student 1" },
    { id: "b", studentName: "Student 2" },
    { id: "b-again", studentName: "Student 2" },
  ];
  assert.equal(countDuplicates(rows, new Set(["a", "b"])), 1);
  const unnamed = rows.map(({ id }) => ({ id }));
  assert.equal(countDuplicates(unnamed, new Set(["a", "b"])), 1);
  assert.equal(countDuplicates(rows.slice(0, 2), new Set(["a", "b"])), 0);
  assert.equal(countDuplicates([], new Set()), 0);
});

test("runLoadTest pre-logs in, creates lab, retries 429 with same Idempotency-Key, and reports pass", async () => {
  const seenKeysByStudent = new Map();
  const submissions = [];
  let triggered429 = false;
  let pollCount = 0;

  const fetchFn = async (url, opts) => {
    const method = opts?.method ?? "GET";
    const headers = opts?.headers ?? {};

    if (url.endsWith("/v1/auth/login") && method === "POST") {
      const { username } = JSON.parse(opts.body);
      return new Response(JSON.stringify({ token: `tok-${username}` }), {
        status: 200,
      });
    }
    if (url.endsWith("/v1/me") && method === "GET") {
      return new Response(
        JSON.stringify({ classes: [{ id: "cls-1", code: "CSC13114-01" }] }),
        { status: 200 },
      );
    }
    if (url.endsWith("/v1/classes/cls-1/labs") && method === "POST") {
      return new Response(JSON.stringify({ id: "lab-load-1" }), {
        status: 201,
      });
    }
    if (url.endsWith("/v1/labs/lab-load-1/submissions") && method === "POST") {
      const auth = headers.Authorization;
      const key = headers["Idempotency-Key"];
      assert.match(key, /^[A-Za-z0-9._-]{1,100}$/);

      if (!triggered429 && auth === "Bearer tok-load.sv.01") {
        triggered429 = true;
        seenKeysByStudent.set(auth, key);
        return new Response(JSON.stringify({ code: "RATE_LIMITED" }), {
          status: 429,
          headers: { "Retry-After": "1" },
        });
      }

      if (seenKeysByStudent.has(auth)) {
        assert.equal(
          key,
          seenKeysByStudent.get(auth),
          "429 retry must reuse Idempotency-Key",
        );
      }

      const id = `sub-${submissions.length + 1}`;
      submissions.push({
        id,
        status: "QUEUED",
        result: null,
        createdAt: "2026-12-20T14:00:00.000Z",
        judgedAt: null,
      });
      return new Response(JSON.stringify({ id, status: "QUEUED" }), {
        status: 202,
      });
    }
    if (url.endsWith("/v1/labs/lab-load-1/submissions") && method === "GET") {
      pollCount += 1;
      const settled = submissions.map((s, idx) =>
        pollCount >= 2
          ? {
              ...s,
              status: "JUDGED",
              result: "ACCEPTED",
              judgedAt: `2026-12-20T14:00:0${idx + 2}.000Z`,
            }
          : s,
      );
      return new Response(JSON.stringify(settled), { status: 200 });
    }
    if (url.endsWith("/v1/labs/lab-load-1/review-queue") && method === "GET") {
      return new Response(
        JSON.stringify({
          labId: "lab-load-1",
          labStatus: "DRAFT",
          pendingCount: 1,
          modelUsage: {
            submissionsReachedModel: 3,
            callsCount: 3,
            okCalls: 2,
            errorCalls: 1,
            timeoutCalls: 0,
            costUsd: 0.0018,
          },
          items: submissions.map((s, idx) => ({
            submission: s,
            verdicts: [
              { verdict: "PASS", source: "HARD_RULE" },
              {
                verdict: idx === 0 ? "UNSURE" : "PASS",
                source: idx === 0 ? "GUARDRAIL" : "MODEL",
              },
            ],
          })),
        }),
        { status: 200 },
      );
    }

    return new Response(JSON.stringify({ error: "unexpected" }), {
      status: 404,
    });
  };

  const summary = await runLoadTest(
    {
      baseUrl: "https://example.test",
      taUsername: "ta.a",
      taPassword: "SUPER_SECRET_TA_PASSWORD",
      classCode: "CSC13114-01",
      studentPrefix: "load.sv.",
      studentCount: 3,
      studentPassword: "SUPER_SECRET_SV_PASSWORD",
      windowSeconds: 0,
      pollIntervalMs: 1,
      maxWaitSeconds: 60,
      maxRetries429: 3,
      loginConcurrency: 2,
      runId: "unit1",
    },
    { fetchFn, sleepFn: async () => {} },
  );

  assert.equal(summary.pass, true);
  assert.equal(summary.labId, "lab-load-1");
  assert.equal(summary.submittedOk, 3);
  assert.equal(summary.uniqueSubmissions, 3);
  assert.equal(summary.duplicates, 0);
  assert.equal(summary.lost, 0);
  assert.equal(summary.judged, 3);
  assert.equal(summary.accepted, 3);
  assert.deepEqual(summary.byResult, { ACCEPTED: 3 });
  assert.equal(summary.failedSubmitCount, 0);
  assert.deepEqual(summary.failedSubmitByStatus, {});
  assert.equal(summary.queueDrainSec, summary.totalElapsedSec);
  assert.equal(summary.submissionsReachedModel, 3);
  assert.equal(summary.modelCallsCount, 3);
  assert.equal(summary.modelOkCalls, 2);
  assert.equal(summary.modelErrorCalls, 1);
  assert.equal(summary.modelCostUsd, 0.0018);
  assert.equal(summary.unsureVerdicts, 1);
  assert.equal(summary.http429Retries, 1);
  assert.equal(summary.http5xx, 0);
  assert.equal(summary.e2eLatencySec.p50, 3);

  const serialized = JSON.stringify(summary);
  assert.equal(serialized.includes("SUPER_SECRET_TA_PASSWORD"), false);
  assert.equal(serialized.includes("SUPER_SECRET_SV_PASSWORD"), false);
});

/** A small LeeTKOB. `fail(kind, n)` may return 'drop', 'lost-answer' or an HTTP status. */
function fakeServer(fail) {
  const byKey = new Map();
  const seen = {};
  const json = (body, status = 200, headers = {}) =>
    new Response(JSON.stringify(body), { status, headers });
  const fetchFn = async (url, opts) => {
    const post = opts?.method === "POST";
    const kind = url.endsWith("/v1/auth/login")
      ? "login"
      : url.endsWith("/v1/me")
        ? "me"
        : url.endsWith("/v1/classes/c/labs")
          ? "lab"
          : url.endsWith("/review-queue")
            ? "queue"
            : post
              ? "submit"
              : "poll";
    seen[kind] = (seen[kind] ?? 0) + 1;
    const how = fail(kind, seen[kind]);
    if (how === "drop") throw new TypeError("fetch failed");
    if (typeof how === "number") return json({}, how);
    if (kind === "login")
      return json({ token: `t-${JSON.parse(opts.body).username}` });
    if (kind === "me")
      return json({ classes: [{ id: "c", code: "CSC13114-01" }] });
    if (kind === "lab") return json({ id: "L" }, 201);
    if (kind === "queue") return json({ items: [] });
    if (kind === "poll")
      return json(
        [...byKey.values()].map((s) => ({
          ...s,
          status: "JUDGED",
          result: "ACCEPTED",
        })),
      );
    const key = opts.headers["Idempotency-Key"];
    const replay = byKey.has(key);
    if (!replay)
      byKey.set(key, {
        id: `s${byKey.size}`,
        studentName: opts.headers.Authorization,
      });
    if (how === "lost-answer") throw new TypeError("socket hang up");
    return json(
      { id: byKey.get(key).id },
      202,
      replay ? { "Idempotent-Replayed": "true" } : {},
    );
  };
  return fetchFn;
}

const run = (fail) =>
  runLoadTest(
    {
      baseUrl: "https://example.test",
      taUsername: "ta.a",
      taPassword: "p",
      classCode: "CSC13114-01",
      studentPrefix: "load.sv.",
      studentCount: 5,
      studentPassword: "p",
      windowSeconds: 0,
      pollIntervalMs: 1,
      maxWaitSeconds: 5,
      maxRetries429: 3,
      loginConcurrency: 5,
      runId: "net",
    },
    { fetchFn: fakeServer(fail), sleepFn: async () => {} },
  );

test("a dropped connection at any step does not end the run, and is reported", async () => {
  for (const kind of ["login", "me", "lab", "submit", "poll", "queue"]) {
    const summary = await run((k, n) =>
      k === kind && n === 1 ? "drop" : null,
    );
    assert.equal(summary.pass, true, kind);
    assert.equal(summary.judged, 5, kind);
    if (kind === "submit" || kind === "poll")
      assert.equal(summary.networkErrors, 1, kind);
  }
});

test("when only the answer is lost, the retry finds the submission instead of doubling it", async () => {
  const summary = await run((k, n) =>
    k === "submit" && n === 1 ? "lost-answer" : null,
  );
  assert.equal(summary.pass, true);
  assert.equal(summary.uniqueSubmissions, 5);
  assert.equal(summary.duplicates, 0);
  assert.equal(summary.replayedResponses, 1);
});

test("a 5xx is retried but still counted, so the run does not pass", async () => {
  const summary = await run((k, n) => (k === "submit" && n === 1 ? 502 : null));
  assert.equal(summary.judged, 5);
  assert.equal(summary.http5xx, 1);
  assert.equal(summary.pass, false);
});

test("a student who can never connect is one failed submission in a full report", async () => {
  let first;
  const base = fakeServer(() => null);
  const summary = await runLoadTest(
    {
      baseUrl: "https://example.test",
      taUsername: "ta.a",
      taPassword: "p",
      classCode: "CSC13114-01",
      studentPrefix: "load.sv.",
      studentCount: 5,
      studentPassword: "p",
      windowSeconds: 0,
      pollIntervalMs: 1,
      maxWaitSeconds: 5,
      maxRetries429: 3,
      loginConcurrency: 5,
      runId: "net",
    },
    {
      sleepFn: async () => {},
      fetchFn: async (url, opts) => {
        const key = opts?.headers?.["Idempotency-Key"];
        if (key) first ??= key;
        if (key && key === first) throw new TypeError("fetch failed");
        return base(url, opts);
      },
    },
  );
  assert.equal(summary.pass, false);
  assert.equal(summary.judged, 4);
  assert.deepEqual(summary.failedSubmitByStatus, { NETWORK_ERROR: 1 });
});
