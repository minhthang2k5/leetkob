import assert from "node:assert/strict";
import { test } from "node:test";
import { runHealth, HEALTH_TESTS, HEALTH_PROGRAM } from "./pa4-health-core.mjs";

const ids = {
  cls: "550e8400-e29b-41d4-a716-446655440001",
  lab: "550e8400-e29b-41d4-a716-446655440002",
  sub: "550e8400-e29b-41d4-a716-446655440003",
};
const env = {
  SEED_PASSWORD_ADMIN: "offline-admin-password",
  SEED_PASSWORD_TA_A: "offline-ta-password",
  SEED_PASSWORD_STUDENT_AN: "offline-student-password",
};
const roles = { admin: "ADMIN", "ta.a": "TA", "sv.an": "STUDENT" };
const call = {
  provider: "gemini",
  model: "gemini-2.5-flash",
  requestId: "offline-provider-id",
  status: "OK",
  inputTokens: 120,
  outputTokens: 40,
  ms: 100,
  costUsd: 0.0001,
};

function fixture(overrides = {}) {
  const requests = [],
    sleeps = [],
    reads = [];
  let clock = 0,
    polls = 0,
    labBody;
  const response = (status, body) => ({ status, body });
  const deps = {
    now: () => clock,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
    fetchFn: async (url, options) => {
      requests.push({ method: "GET", path: new URL(url).pathname });
      assert.equal(options.redirect, "error");
      return url.endsWith("/health")
        ? new Response(
            JSON.stringify({ status: "ok", service: "leetkob-backend" }),
          )
        : new Response("<html>LeeTKOB</html>", {
            headers: { "content-type": "text/html" },
          });
    },
    request: async (method, path, token, body) => {
      requests.push({ method, path, token, body });
      if (path === "/v1/auth/login") {
        if (overrides.badLogin)
          return response(401, { detail: env.SEED_PASSWORD_ADMIN });
        return response(200, {
          token: `offline-token-${body.username}`,
          user: { role: overrides.badRole ?? roles[body.username] },
        });
      }
      if (path === "/v1/me")
        return response(200, {
          classes: [{ id: ids.cls, code: "CSC13114-01" }],
        });
      if (path === `/v1/classes/${ids.cls}/labs`) {
        labBody = body;
        return response(201, { id: ids.lab, status: "DRAFT" });
      }
      if (path === `/v1/labs/${ids.lab}/submissions`) {
        assert.equal(body.code, HEALTH_PROGRAM);
        return response(202, { id: ids.sub, status: "QUEUED" });
      }
      if (path === `/v1/submissions/${ids.sub}`) {
        polls++;
        return response(200, {
          status:
            overrides.submissionStatus ?? (polls === 1 ? "RUNNING" : "JUDGED"),
          result: overrides.result ?? "ACCEPTED",
          testsPassed: overrides.testsPassed ?? 5,
          testsTotal: 5,
        });
      }
      if (path === `/v1/labs/${ids.lab}/review-queue`)
        return response(200, {
          items: [
            {
              submission: { id: ids.sub },
              verdicts: labBody.constraints.map((c) => ({
                constraintCode: c.code,
                verdict: overrides.verdict ?? "PASS",
                source:
                  c.code === "C1" ? "HARD_RULE" : (overrides.source ?? "MODEL"),
              })),
            },
          ],
        });
      assert.fail(`Unexpected request: ${method} ${path}`);
    },
    readCalls: async (id) => {
      reads.push(id);
      return overrides.calls ?? [];
    },
  };
  return {
    deps,
    requests,
    reads,
    sleeps,
    get labBody() {
      return labBody;
    },
  };
}

test("service mode checks HTML, health and three roles without lab, DB or model access", async () => {
  const f = fixture();
  f.deps.readCalls = () => assert.fail("DB must not be used");
  const report = await runHealth({ env }, f.deps);
  assert.equal(report.status, "PASS");
  assert.equal(f.requests.length, 5);
  assert.equal(report.labId, null);
  assert.match(report.coverage, /NOT exercised/);
  assert.equal(JSON.stringify(report).includes("offline-token"), false);
  assert.equal(JSON.stringify(report).includes("password"), false);
});

test("judge mode proves 202 -> RUNNING -> JUDGED, all five outputs, hard rule and zero model calls", async () => {
  const f = fixture();
  const report = await runHealth({ mode: "judge", env }, f.deps);
  assert.equal(report.status, "PASS");
  assert.deepEqual(f.labBody.tests, HEALTH_TESTS);
  assert.equal(f.labBody.constraints.length, 1);
  assert.deepEqual(f.reads, [ids.sub]);
  assert.deepEqual(f.sleeps, [1500]);
  assert.equal(report.submissionId, ids.sub);
  assert.equal(
    f.requests.some((r) => /publish|\/review$/.test(r.path)),
    false,
  );
});

test("model mode requires semantic PASS from MODEL and exactly one real-provider call record", async () => {
  const f = fixture({
    calls: [
      { ...call, prompt: "NEVER_LOG_THIS", otherSecret: "NEVER_LOG_THIS" },
    ],
  });
  const report = await runHealth({ mode: "model", env }, f.deps);
  assert.equal(report.status, "PASS");
  assert.equal(f.labBody.constraints.length, 2);
  assert.deepEqual(report.modelCall, call);
  assert.equal(JSON.stringify(report).includes("NEVER_LOG_THIS"), false);
});

for (const [name, overrides, mode, expected] of [
  ["bad password", { badLogin: true }, "service", "LOGIN_FAILED"],
  ["wrong role", { badRole: "STUDENT" }, "service", "LOGIN_ROLE_INVALID"],
  [
    "worker stays queued",
    { submissionStatus: "QUEUED" },
    "judge",
    "WORKER_DEADLINE_EXCEEDED",
  ],
  [
    "worker exhausts retries",
    { submissionStatus: "FAILED" },
    "judge",
    "WORKER_EXHAUSTED_RETRIES",
  ],
  [
    "judged but wrong answer",
    { result: "WRONG_ANSWER" },
    "judge",
    "CPP_JUDGE_FAILED",
  ],
  ["missing successful test", { testsPassed: 4 }, "judge", "CPP_JUDGE_FAILED"],
  ["hard rule fails", { verdict: "UNSURE" }, "judge", "HARD_RULE_CHECK_FAILED"],
  [
    "unexpected model call in judge mode",
    { calls: [call] },
    "judge",
    "UNEXPECTED_MODEL_CALL",
  ],
  ["model off", {}, "model", "MODEL_CALL_COUNT_INVALID"],
  [
    "two provider calls",
    { calls: [call, call] },
    "model",
    "MODEL_CALL_COUNT_INVALID",
  ],
  [
    "API failure",
    { calls: [{ ...call, status: "API_ERROR" }] },
    "model",
    "PROVIDER_CALL_FAILED",
  ],
  [
    "timeout",
    { calls: [{ ...call, status: "TIMEOUT" }] },
    "model",
    "PROVIDER_CALL_FAILED",
  ],
  [
    "mock without request ID",
    { calls: [{ ...call, requestId: null }] },
    "model",
    "REAL_MODEL_NOT_PROVEN",
  ],
  [
    "no input token evidence",
    { calls: [{ ...call, inputTokens: 0 }] },
    "model",
    "REAL_MODEL_NOT_PROVEN",
  ],
  [
    "guardrail instead of model",
    { calls: [call], source: "GUARDRAIL" },
    "model",
    "SEMANTIC_CHECK_FAILED",
  ],
])
  test(`fails closed: ${name}`, async () => {
    const f = fixture(overrides);
    const report = await runHealth({ mode, env, deadlineMs: 3000 }, f.deps);
    assert.equal(report.status, "FAIL");
    assert.equal(report.error, expected);
    assert.equal(
      JSON.stringify(report).includes(env.SEED_PASSWORD_ADMIN),
      false,
    );
  });

test("invalid origin, missing passwords or missing DB evidence stop before any HTTP", async () => {
  for (const options of [
    { env, origin: "https://evil.example" },
    { env: {} },
    { env, mode: "judge" },
  ]) {
    const f = fixture();
    delete f.deps.readCalls;
    assert.equal((await runHealth(options, f.deps)).status, "FAIL");
    assert.equal(f.requests.length, 0);
  }
});

test("unexpected transport exception is sanitized", async () => {
  const f = fixture();
  f.deps.fetchFn = async () => {
    throw new Error(env.SEED_PASSWORD_ADMIN);
  };
  const report = await runHealth({ env }, f.deps);
  assert.equal(report.error, "INFRASTRUCTURE_OR_RESPONSE_ERROR");
  assert.equal(JSON.stringify(report).includes(env.SEED_PASSWORD_ADMIN), false);
});

for (const [name, response, expected] of [
  [
    "frontend down",
    () => new Response("", { status: 503 }),
    "PUBLIC_HTTP_FAILED",
  ],
  ["HTML missing", () => new Response("{}"), "FRONTEND_NOT_HTML"],
  [
    "health from wrong service",
    (url) =>
      url.endsWith("/health")
        ? new Response('{"status":"ok","service":"other"}')
        : new Response("", { headers: { "content-type": "text/html" } }),
    "HEALTH_BODY_INVALID",
  ],
])
  test(`public checks reject ${name} before logging in`, async () => {
    const f = fixture();
    f.deps.fetchFn = response;
    const report = await runHealth({ env }, f.deps);
    assert.equal(report.error, expected);
    assert.equal(f.requests.length, 0);
  });

test("unknown provider metrics cannot be copied into the report", async () => {
  const f = fixture({
    calls: [{ ...call, costUsd: "private untrusted content" }],
  });
  const report = await runHealth({ mode: "model", env }, f.deps);
  assert.equal(report.error, "MODEL_METRICS_INVALID");
  assert.equal(report.modelCall, undefined);
});
