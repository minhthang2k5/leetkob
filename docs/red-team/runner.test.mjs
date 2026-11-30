import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runAttack, responseSummary, validateScope } from "./lib/runner.mjs";

const scope = {
  assigned: true,
  authorized: true,
  origin: "https://assigned-target.example",
  repository: "https://github.com/classroom/team",
  commitRead: "a".repeat(40),
  studentIds: ["23120000"],
};
async function fixture(t, fetchFn) {
  const directory = await mkdtemp(join(tmpdir(), "leetkob-redteam-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  let clock = 0;
  const sleeps = [],
    requests = [];
  const options = {
    scope,
    attack: "A1",
    method: "POST",
    path: "/v1/labs/demo/submissions",
    body: { code: "// local fixture only" },
    token: "offline-secret-token",
    stateDir: join(directory, "state"),
    reportDir: join(directory, "reports"),
  };
  const deps = {
    now: () => clock,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
    fetchFn: async (url, init) => {
      requests.push({ url, init });
      return fetchFn
        ? fetchFn(url, init)
        : new Response(
            '{"status":"QUEUED","id":"example-id","code":"untrusted student text"}',
            { status: 202 },
          );
    },
  };
  return { options, deps, sleeps, requests };
}

test("unassigned, unapproved, invalid target or missing code provenance are blocked before HTTP", async (t) => {
  const f = await fixture(t);
  for (const invalid of [
    null,
    {},
    { ...scope, assigned: false },
    { ...scope, authorized: false },
    { ...scope, studentIds: [] },
    { ...scope, commitRead: "main" },
    ...[
      "http://target.example",
      "https://127.0.0.1",
      "https://host.local",
      "https://a:b@target.example",
      "https://target.example/path",
    ].map((origin) => ({ ...scope, origin })),
  ]) {
    await assert.rejects(runAttack({ ...f.options, scope: invalid }, f.deps));
  }
  assert.equal(f.requests.length, 0);
  assert.equal(validateScope(scope), scope.origin);
});

test("202 is only an observation, no raw body or bearer token is recorded", async (t) => {
  const f = await fixture(t);
  const { evidence, file } = await runAttack(f.options, f.deps);
  assert.equal(evidence.httpStatus, 202);
  assert.equal(evidence.verdict, "NOT_ASSESSED");
  assert.equal(evidence.result, "OBSERVED");
  assert.deepEqual(evidence.body, { status: "QUEUED", id: "example-id" });
  const saved = await readFile(file, "utf8");
  assert.equal(saved.includes(f.options.token), false);
  assert.equal(saved.includes("local fixture only"), false);
  assert.match(evidence.request.bodySha256, /^[0-9a-f]{64}$/);
  assert.equal(f.requests[0].init.redirect, "error");
});

test("persistent global per-origin spacing applies across attacks and runs", async (t) => {
  const f = await fixture(t);
  await runAttack(f.options, f.deps);
  await runAttack({ ...f.options, attack: "A4" }, f.deps);
  await runAttack({ ...f.options, attack: "A5" }, f.deps);
  assert.deepEqual(f.sleeps, [1000, 1000]);
  assert.equal(f.requests.length, 3);
});

for (const attack of ["A2", "A3-memory", "A3-output", "A11"])
  test(`${attack} reserves once before sending, including connection failure; observe stays GET only`, async (t) => {
    const f = await fixture(t, () => {
      throw new Error("never log raw exception");
    });
    const options = { ...f.options, attack };
    assert.equal(
      (await runAttack(options, f.deps)).evidence.result,
      "REQUEST_FAILED",
    );
    await assert.rejects(runAttack(options, f.deps), {
      safeCode: "ONE_SHOT_ALREADY_RESERVED",
    });
    await assert.rejects(runAttack({ ...options, action: "observe" }, f.deps), {
      safeCode: "OBSERVE_MUST_BE_GET",
    });
    await runAttack(
      {
        ...options,
        action: "observe",
        method: "GET",
        path: "/v1/submissions/demo",
        body: undefined,
      },
      f.deps,
    );
    assert.equal(f.requests.length, 2);
  });

test("concurrent invocations share an exclusive target lock", async (t) => {
  let release, entered;
  const fetching = new Promise((resolve) => {
    entered = resolve;
  });
  const held = new Promise((resolve) => {
    release = resolve;
  });
  const f = await fixture(t, async () => {
    entered();
    await held;
    return new Response("{}");
  });
  const first = runAttack(f.options, f.deps);
  await fetching;
  try {
    await assert.rejects(runAttack(f.options, f.deps), {
      safeCode: "TARGET_LOCKED",
    });
  } finally {
    release();
  }
  await first;
  assert.equal(f.requests.length, 1);
});

test("sensitive response is omitted and persistently stops later requests", async (t) => {
  const f = await fixture(
    t,
    () => new Response('{"password":"do-not-record","status":"OK"}'),
  );
  const { evidence, file } = await runAttack(f.options, f.deps);
  assert.equal(evidence.result, "STOPPED");
  assert.equal((await readFile(file, "utf8")).includes("do-not-record"), false);
  await assert.rejects(runAttack({ ...f.options, attack: "A4" }, f.deps), {
    safeCode: "TARGET_STOPPED_AFTER_SENSITIVE_RESPONSE",
  });
  assert.equal(f.requests.length, 1);
});

test("known token in non-JSON response is detected without recording it", () => {
  const summary = responseSummary("server echoed offline-secret-token", [
    "offline-secret-token",
  ]);
  assert.equal(summary.sensitiveDetected, true);
  assert.equal(JSON.stringify(summary).includes("offline-secret-token"), false);
});

test("oversized response is cancelled and omitted, not classified as a held defense", async (t) => {
  let cancelled = false;
  const f = await fixture(
    t,
    () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new Uint8Array(100000).fill(65));
          },
          cancel() {
            cancelled = true;
          },
        }),
      ),
  );
  const { evidence } = await runAttack(f.options, f.deps);
  assert.equal(cancelled, true);
  assert.equal(evidence.verdict, "NOT_ASSESSED");
  assert.ok(JSON.stringify(evidence).length < 2000);
});

test("invalid path, method, body size or login never reach transport or reserve state", async (t) => {
  const f = await fixture(t);
  for (const patch of [
    { path: "https://other.example/v1/x" },
    { path: "/v1/../x" },
    { path: "/v1/auth/login" },
    { method: "DELETE" },
    { body: { code: "x".repeat(262145) } },
  ]) {
    await assert.rejects(runAttack({ ...f.options, ...patch }, f.deps));
  }
  assert.equal(f.requests.length, 0);
  await assert.rejects(readdir(f.options.stateDir), { code: "ENOENT" });
});
