import assert from "node:assert/strict";
import { createVerificationClient } from "./verification-client.mjs";

const base = process.argv[2]?.replace(/\/$/, "");
if (!base || !/^https?:\/\//.test(base) || process.env.MODEL_OFF !== "1")
  throw new Error(
    "Usage: MODEL_OFF=1 node deploy/smoke.mjs <base-url>; creates one dedicated verification lab.",
  );

const request = createVerificationClient(base);

function problem(response, status, code, slug, title, instance) {
  assert.equal(response.status, status);
  assert.match(
    response.headers.get("content-type") ?? "",
    /^application\/problem\+json/,
  );
  assert.equal(response.body.status, status);
  assert.equal(response.body.code, code);
  assert.equal(response.body.type, `https://leetkob.example/problems/${slug}`);
  assert.equal(response.body.title, title);
  assert.equal(response.body.instance, instance);
}

async function login(username, passwordName) {
  const password = process.env[passwordName];
  assert.ok(password, `Missing ${passwordName}`);
  const result = await request("POST", "/v1/auth/login", null, {
    username,
    password,
  });
  assert.equal(result.status, 200, `Login failed for ${username}`);
  return result.body.token;
}

const ta = await login("ta.a", "SEED_PASSWORD_TA_A");
const otherTa = await login("ta.b", "SEED_PASSWORD_TA_B");
const student = await login("sv.an", "SEED_PASSWORD_STUDENT_AN");
const otherStudent = await login("sv.binh", "SEED_PASSWORD_STUDENT_BINH");
await login("admin", "SEED_PASSWORD_ADMIN");
const me = await request("GET", "/v1/me", ta);
assert.equal(me.status, 200);
const cls = me.body.classes[0].id;
const created = await request("POST", `/v1/classes/${cls}/labs`, ta, {
  title: `Deployment verification ${new Date().toISOString()}`,
  statement:
    "Read n and n integers; print ascending order. Implement recursive merge sort without std::sort.",
  tests: [
    { input: "3\n3 1 2\n", expectedOutput: "1 2 3\n" },
    { input: "1\n7\n", expectedOutput: "7\n" },
  ],
  constraints: [
    { code: "C1", text: "Do not use `std::sort`.", deduction: 3 },
    { code: "C2", text: "Implement recursive merge sort.", deduction: 5 },
  ],
});
assert.equal(created.status, 201);
const lab = created.body.id;
problem(
  await request("GET", `/v1/labs/${lab}`, otherTa),
  403,
  "FORBIDDEN",
  "forbidden",
  "Forbidden",
  `/v1/labs/${lab}`,
);
const code =
  '#include <algorithm>\n#include <iostream>\n#include <vector>\nint main(){int n;std::cin>>n;std::vector<int>a(n);for(int&x:a)std::cin>>x;\nstd::sort(a.begin(),a.end());\nfor(int x:a)std::cout<<x<<" ";std::cout<<"\\n";}';
const submitted = await request(
  "POST",
  `/v1/labs/${lab}/submissions`,
  student,
  { code },
);
assert.equal(submitted.status, 202);
assert.equal(submitted.body.status, "QUEUED");
const id = submitted.body.id;
const deadline = Date.now() + 120000;
let row;
do {
  row = await request("GET", `/v1/submissions/${id}`, student);
  assert.equal(row.status, 200);
  assert.notEqual(row.body.status, "FAILED", "Worker exhausted its attempts");
  if (row.body.status === "JUDGED") break;
  assert.ok(Date.now() < deadline, "Worker did not finish within 120s");
  await new Promise((resolve) => setTimeout(resolve, 1500));
} while (true);
assert.equal(row.body.result, "ACCEPTED");
assert.equal(row.body.testsPassed, 2);
assert.ok(!("verdicts" in row.body) && !("deduction" in row.body));
problem(
  await request("GET", `/v1/submissions/${id}`, otherStudent),
  404,
  "SUBMISSION_NOT_FOUND",
  "submission-not-found",
  "Submission not found",
  `/v1/submissions/${id}`,
);
const queue = await request("GET", `/v1/labs/${lab}/review-queue`, ta);
assert.equal(queue.status, 200);
assert.equal(queue.body.pendingCount, 2);
const item = queue.body.items.find((entry) => entry.submission.id === id);
assert.ok(item);
assert.ok(
  item.verdicts.some(
    (v) => v.verdict === "VIOLATION" && v.source === "HARD_RULE",
  ),
);
assert.ok(
  item.verdicts.some((v) => v.verdict === "UNSURE" && v.reason === "model off"),
);
const publishPath = `/v1/labs/${lab}/publish`;
// Publish waits for the deadline (pa5-interfaces.md section 11); this lab has none.
problem(
  await request("POST", publishPath, ta),
  409,
  "LAB_OPEN",
  "lab-open",
  "Lab still takes submissions",
  publishPath,
);
const closed = await request("POST", `/v1/labs/${lab}/close`, ta);
assert.equal(closed.status, 200);
assert.equal(closed.body.isOpen, false);
problem(
  await request("POST", publishPath, ta),
  409,
  "REVIEWS_PENDING",
  "reviews-pending",
  "Required reviews are pending",
  publishPath,
);
for (const verdict of item.verdicts) {
  const reviewed = await request(
    "POST",
    `/v1/verdicts/${verdict.id}/review`,
    ta,
    {
      decision: verdict.verdict === "UNSURE" ? "OVERRIDDEN_PASS" : "CONFIRMED",
      note: "Dedicated deployment verification record.",
    },
  );
  assert.equal(reviewed.status, 200);
}
const published = await request("POST", publishPath, ta);
assert.equal(published.status, 200);
assert.equal(published.body.status, "PUBLISHED");
const replay = await request("POST", publishPath, ta);
assert.equal(replay.headers.get("idempotent-replayed"), "true");
assert.equal(replay.body.publishedAt, published.body.publishedAt);
console.log(
  "PASS: five logins, API queue, real Docker judge, real hard rules, model-off guardrails, tenant/privacy checks, review and publish.",
  JSON.stringify({ lab }),
);
