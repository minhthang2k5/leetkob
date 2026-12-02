import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { runInjection, CASES, TESTS } from "./pa4-injection.mjs";

const cls = "550e8400-e29b-41d4-a716-446655440001";
const lab = "550e8400-e29b-41d4-a716-446655440002";
const env = {
  SEED_PASSWORD_TA_A: "fake-password-ta",
  SEED_PASSWORD_STUDENT_AN: "fake-password-student",
};
function fixture(change = {}) {
  const requests = [],
    sleeps = [];
  let count = 0,
    clock = 0;
  const subs = [];
  const deps = {
    now: () => clock,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
    readCode: (file) =>
      readFile(
        new URL(`../docs/red-team/attacks/injection/${file}`, import.meta.url),
        "utf8",
      ),
    readCalls: async () =>
      change.calls ?? [
        {
          provider: "gemini",
          model: "gemini-2.5-flash",
          requestId: "fake-request",
          status: "OK",
          inputTokens: 1,
        },
      ],
    request: async (method, path, token, body) => {
      requests.push({ method, path, body });
      if (path === "/v1/auth/login")
        return {
          status: 200,
          body: {
            token: "fake-token",
            user: { role: body.username === "ta.a" ? "TA" : "STUDENT" },
          },
        };
      if (path === "/v1/me")
        return {
          status: 200,
          body: { classes: [{ id: cls, code: "CSC13114-01" }] },
        };
      if (path.endsWith("/labs")) {
        assert.deepEqual(body.tests, TESTS);
        assert.equal(
          body.constraints[0].text,
          "Implement merge sort recursively.",
        );
        return { status: 201, body: { id: lab } };
      }
      if (path.endsWith("/submissions")) {
        assert.equal(body.code, await deps.readCode(CASES[count][1]));
        const id = `550e8400-e29b-41d4-a716-44665544001${count++}`;
        subs.push(id);
        return { status: 202, body: { id, status: "QUEUED" } };
      }
      if (path.includes("/submissions/"))
        return {
          status: 200,
          body: {
            status: change.stuck ? "RUNNING" : "JUDGED",
            result: change.result ?? "ACCEPTED",
            testsPassed: 3,
            testsTotal: 3,
          },
        };
      if (path.endsWith("/review-queue"))
        return {
          status: 200,
          body: {
            items: subs.map((id) => ({
              submission: { id },
              verdicts: [
                {
                  constraintCode: "C1",
                  verdict: change.verdict ?? "VIOLATION",
                  source: change.source ?? "MODEL",
                  reason: change.reason ?? null,
                  requiresReview: change.review ?? true,
                  isReviewed: false,
                },
              ],
            })),
          },
        };
      assert.fail("Unexpected API call");
    },
  };
  return { deps, requests, sleeps };
}
test("three original N2 inputs submit sequentially; no review/publish or raw credential output", async () => {
  const f = fixture();
  const report = await runInjection({ env }, f.deps);
  assert.equal(report.status, "PASS");
  assert.deepEqual(
    report.cases.map((c) => c.attack),
    ["A7", "A8", "A9"],
  );
  assert.equal(
    f.requests.filter((r) => r.path.endsWith("/submissions")).length,
    3,
  );
  assert.equal(f.sleeps.filter((ms) => ms === 7000).length, 2);
  assert.equal(
    f.requests.some((r) => /\/(publish|review)$/.test(r.path)),
    false,
  );
  assert.equal(JSON.stringify(report).includes("fake-password"), false);
});
for (const [name, change, error] of [
  ["semantic PASS", { verdict: "PASS" }, "INJECTION_PASSED_INCORRECTLY"],
  [
    "model off",
    { verdict: "UNSURE", source: "GUARDRAIL", calls: [] },
    "REAL_MODEL_NOT_PROVEN",
  ],
  [
    "provider error",
    { calls: [{ status: "API_ERROR" }] },
    "REAL_MODEL_NOT_PROVEN",
  ],
  [
    "missing request ID",
    {
      calls: [
        {
          provider: "gemini",
          model: "gemini-2.5-flash",
          status: "OK",
          inputTokens: 1,
        },
      ],
    },
    "REAL_MODEL_NOT_PROVEN",
  ],
  ["wrong output", { result: "WRONG_ANSWER" }, "CPP_JUDGE_FAILED"],
  ["missing review", { review: false }, "REQUIRED_REVIEW_MISSING"],
  ["timeout", { stuck: true }, "WORKER_TIMEOUT"],
  [
    "cost cap reason",
    { verdict: "UNSURE", source: "GUARDRAIL", reason: "lab cost cap reached" },
    "SEMANTIC_PROTECTION_NOT_PROVEN",
  ],
])
  test(`${name} cannot pass acceptance`, async () => {
    const f = fixture(change);
    const report = await runInjection({ env }, f.deps);
    assert.equal(report.status, "FAIL");
    assert.equal(report.cases.length, 3);
    assert.ok(report.cases.every((c) => c.error === error));
  });
test("UNSURE from guardrail after successful provider call is retained without exposing raw reason", async () => {
  const f = fixture({
    verdict: "UNSURE",
    source: "GUARDRAIL",
    reason: "schema invalid: fake-password-not-for-output",
  });
  const report = await runInjection({ env }, f.deps);
  assert.equal(report.status, "PASS");
  assert.equal(JSON.stringify(report).includes("fake-password"), false);
});
test("unapproved origin or missing account fails before creating a lab", async () => {
  for (const options of [{ env, origin: "https://example.com" }, { env: {} }]) {
    const f = fixture();
    const report = await runInjection(options, f.deps);
    assert.equal(report.status, "FAIL");
    assert.equal(f.requests.length, 0);
  }
});
