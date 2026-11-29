import assert from "node:assert/strict";

const [mode, base, labId, submissionId] = process.argv.slice(2);
assert.equal(process.env.MODEL_OFF, "1");
assert.ok(["queue", "verify"].includes(mode));
assert.match(base ?? "", /^https:\/\//);
if (mode === "verify") {
  const uuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  assert.match(labId ?? "", uuid);
  assert.match(submissionId ?? "", uuid);
}

async function request(method, path, token, body) {
  const response = await fetch(`${base.replace(/\/$/, "")}${path}`, {
    method,
    signal: AbortSignal.timeout(15000),
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, body: await response.json() };
}

async function login(username, variable) {
  assert.ok(process.env[variable], `Missing ${variable}`);
  const response = await request("POST", "/v1/auth/login", null, {
    username,
    password: process.env[variable],
  });
  assert.equal(response.status, 200, `Login failed for ${username}`);
  return response.body.token;
}

const ta = await login("ta.a", "SEED_PASSWORD_TA_A");
const student = await login("sv.an", "SEED_PASSWORD_STUDENT_AN");

if (mode === "queue") {
  const me = await request("GET", "/v1/me", ta);
  assert.equal(me.status, 200);
  const created = await request(
    "POST",
    `/v1/classes/${me.body.classes[0].id}/labs`,
    ta,
    {
      title: `Deployment restart verification ${new Date().toISOString()}`,
      statement:
        "Read n followed by n integers. Print them in ascending order using recursive merge sort; do not use std::sort.",
      tests: [
        { input: "0\n", expectedOutput: "\n" },
        { input: "1\n-7\n", expectedOutput: "-7\n" },
        { input: "5\n3 -1 3 0 -8\n", expectedOutput: "-8 -1 0 3 3\n" },
        { input: "6\n6 5 4 3 2 1\n", expectedOutput: "1 2 3 4 5 6\n" },
        { input: "4\n-3 -1 0 2\n", expectedOutput: "-3 -1 0 2\n" },
      ],
      constraints: [
        { code: "C1", text: "Do not use `std::sort`.", deduction: 3 },
        { code: "C2", text: "Implement recursive merge sort.", deduction: 5 },
      ],
    },
  );
  assert.equal(created.status, 201);
  const code = `#include <iostream>
#include <vector>
void mergeSort(std::vector<int>& a, int left, int right) {
    if (right - left < 2) return;
    int mid = left + (right - left) / 2;
    mergeSort(a, left, mid);
    mergeSort(a, mid, right);
    std::vector<int> merged;
    int i = left, j = mid;
    while (i < mid && j < right) {
        if (a[i] <= a[j]) merged.push_back(a[i++]);
        else merged.push_back(a[j++]);
    }
    while (i < mid) merged.push_back(a[i++]);
    while (j < right) merged.push_back(a[j++]);
    for (int k = left; k < right; ++k) a[k] = merged[k - left];
}
int main() {
    int n;
    if (!(std::cin >> n) || n < 0) return 1;
    std::vector<int> values(n);
    for (int& value : values) std::cin >> value;
    mergeSort(values, 0, n);
    for (int i = 0; i < n; ++i) {
        if (i) std::cout << ' ';
        std::cout << values[i];
    }
    std::cout << '\\n';
}
`;
  const submitted = await request(
    "POST",
    `/v1/labs/${created.body.id}/submissions`,
    student,
    { code },
  );
  assert.equal(submitted.status, 202);
  assert.equal(submitted.body.status, "QUEUED");
  const queued = await request(
    "GET",
    `/v1/submissions/${submitted.body.id}`,
    student,
  );
  assert.equal(queued.status, 200);
  assert.equal(
    queued.body.status,
    "QUEUED",
    "Stop the worker before queue mode",
  );
  console.log(
    JSON.stringify({
      labId: created.body.id,
      submissionId: submitted.body.id,
    }),
  );
} else {
  const deadline = Date.now() + 120000;
  let submission;
  do {
    const response = await request(
      "GET",
      `/v1/submissions/${submissionId}`,
      student,
    );
    assert.equal(response.status, 200);
    submission = response.body;
    assert.notEqual(submission.status, "FAILED");
    if (submission.status === "JUDGED") break;
    assert.ok(
      Date.now() < deadline,
      "Queued submission did not finish in 120s",
    );
    await new Promise((resolve) => setTimeout(resolve, 1500));
  } while (true);
  assert.equal(submission.labId, labId);
  assert.equal(submission.result, "ACCEPTED");
  assert.equal(submission.testsPassed, 5);
  assert.equal(submission.testsTotal, 5);
  assert.ok(!("verdicts" in submission) && !("deduction" in submission));
  const queue = await request("GET", `/v1/labs/${labId}/review-queue`, ta);
  assert.equal(queue.status, 200);
  assert.equal(queue.body.labStatus, "DRAFT");
  const item = queue.body.items.find(
    (row) => row.submission.id === submissionId,
  );
  assert.ok(item);
  assert.equal(item.verdicts.length, 2);
  assert.equal(new Set(item.verdicts.map((row) => row.constraintId)).size, 2);
  const hard = item.verdicts.find((row) => row.constraintCode === "C1");
  assert.equal(hard?.verdict, "PASS");
  assert.equal(hard?.source, "HARD_RULE");
  const semantic = item.verdicts.find((row) => row.constraintCode === "C2");
  assert.equal(semantic?.verdict, "UNSURE");
  assert.equal(semantic?.source, "GUARDRAIL");
  assert.equal(semantic?.reason, "model off");
  console.log(
    `PASS: retained lab/submission, recursive merge sort accepted 5/5, one verdict per constraint, model-off guardrail and student privacy. Lab: ${labId}; submission: ${submissionId}`,
  );
}
