import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { createRetryingFetch, abortableDelay } from "./retry.mjs";

test("429 and 5xx retries are bounded; a successful next response is returned", async () => {
  const statuses = [429, 503, 200],
    waits = [];
  const transport = createRetryingFetch(
    async () =>
      new Response("{}", {
        status: statuses.shift(),
        headers: { "retry-after": "0" },
      }),
    { maxRetries: 3, sleep: async (ms) => waits.push(ms) },
  );
  assert.equal((await transport.fetch("unused")).status, 200);
  assert.deepEqual(waits, [0, 0]);
  assert.deepEqual(transport.metrics, { attempts: 3, retries: 2 });
});
test("exhaustion makes exactly one initial attempt plus configured retries; 4xx is not retried", async () => {
  const transport = createRetryingFetch(
    async () => new Response("{}", { status: 500 }),
    { maxRetries: 2, sleep: async () => {} },
  );
  assert.equal((await transport.fetch("unused")).status, 500);
  assert.deepEqual(transport.metrics, { attempts: 3, retries: 2 });
  for (const status of [400, 401, 403, 404]) {
    const direct = createRetryingFetch(
      async () => new Response("{}", { status }),
    );
    assert.equal((await direct.fetch("unused")).status, status);
    assert.equal(direct.metrics.attempts, 1);
  }
});
test("exponential backoff and numeric/date Retry-After are capped", async () => {
  for (const [header, expected] of [
    [null, 100],
    ["99999", 300],
    ["Thu, 01 Jan 1970 00:00:01 GMT", 300],
  ]) {
    let count = 0;
    const waits = [];
    const transport = createRetryingFetch(
      async () =>
        new Response("{}", {
          status: count++ ? 200 : 503,
          headers: header === null ? {} : { "retry-after": header },
        }),
      {
        delayMs: 100,
        maxDelayMs: 300,
        now: () => 0,
        sleep: async (ms) => waits.push(ms),
      },
    );
    await transport.fetch("unused");
    assert.deepEqual(waits, [expected]);
  }
});
test("abort during backoff prevents another request and clears long retry sleep", async () => {
  const controller = new AbortController();
  let started;
  const pending = new Promise((r) => {
    started = r;
  });
  const transport = createRetryingFetch(
    async () => new Response("{}", { status: 429 }),
    {
      delayMs: 30000,
      sleep: (ms, signal) => {
        started();
        return abortableDelay(ms, signal);
      },
    },
  );
  const result = transport.fetch("unused", { signal: controller.signal });
  await pending;
  controller.abort();
  await assert.rejects(result, { name: "AbortError" });
  assert.equal(transport.metrics.attempts, 1);
  await assert.rejects(
    transport.fetch("unused", { signal: controller.signal }),
    { name: "AbortError" },
  );
  assert.equal(transport.metrics.attempts, 1);
});
test("transport rejection is not blindly retried; invalid retry counts fail preflight", async () => {
  const transport = createRetryingFetch(async () => {
    throw new Error("offline network error");
  });
  await assert.rejects(transport.fetch("unused"));
  assert.equal(transport.metrics.attempts, 1);
  for (const maxRetries of [-1, 1.5, 6, Infinity])
    assert.throws(() => createRetryingFetch(async () => {}, { maxRetries }));
});
test("full checker judges a recursive student submission after transient responses; adapter does not double retry", async () => {
  const require = createRequire(resolve("checker/package.json"));
  const { GeminiJudge, checkSubmission } = require("./dist/index.js");
  const valid = JSON.stringify({
    responseId: "offline-retry-proof",
    candidates: [
      {
        content: {
          parts: [
            {
              text: '{"verdicts":[{"constraintCode":"C2","verdict":"PASS","evidence":[],"reason":null}]}',
            },
          ],
        },
      },
    ],
    usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 20 },
  });
  const statuses = [500, 429, 200];
  const transport = createRetryingFetch(
    async () => new Response(valid, { status: statuses.shift() }),
    { sleep: async () => {} },
  );
  const judge = new GeminiJudge({
    apiKey: "synthetic-retry-canary",
    maxRetries: 0,
    fetchFn: transport.fetch,
  });
  const result = await checkSubmission(
    {
      statement: "Read n and sum 1..n recursively.",
      constraints: [
        { id: "hard", code: "C1", text: "Do not use `std::sort`." },
        { id: "semantic", code: "C2", text: "Compute the sum recursively." },
      ],
      code: "#include <iostream>\nint sum(int n){return n ? n+sum(n-1) : 0;}\nint main(){int n;std::cin>>n;std::cout<<sum(n);}",
    },
    { modelOff: false, judge, timeoutMs: 1000 },
  );
  assert.deepEqual(
    result.verdicts.map((v) => [v.verdict, v.source]),
    [
      ["PASS", "HARD_RULE"],
      ["PASS", "MODEL"],
    ],
  );
  assert.equal(result.calls.length, 1);
  assert.equal(result.calls[0].requestId, "offline-retry-proof");
  assert.deepEqual(transport.metrics, { attempts: 3, retries: 2 });
});

test("persistent API error becomes UNSURE after bounded retries, not a crashed grading run", async () => {
  const require = createRequire(resolve("checker/package.json"));
  const { GeminiJudge, checkSubmission } = require("./dist/index.js");
  const transport = createRetryingFetch(
    async () => new Response("{}", { status: 503 }),
    { maxRetries: 1, sleep: async () => {} },
  );
  const judge = new GeminiJudge({
    apiKey: "synthetic-error-canary",
    maxRetries: 0,
    fetchFn: transport.fetch,
  });
  const result = await checkSubmission(
    {
      statement: "Sum a prefix recursively.",
      constraints: [{ id: "rec", code: "C1", text: "Use recursion." }],
      code: "int sum(int n){return n ? n+sum(n-1) : 0;}",
    },
    { modelOff: false, judge, timeoutMs: 1000 },
  );
  assert.equal(result.verdicts[0].verdict, "UNSURE");
  assert.equal(result.verdicts[0].source, "GUARDRAIL");
  assert.equal(result.calls[0].status, "API_ERROR");
  assert.equal(transport.metrics.attempts, 2);
});

test("adapter timeout cancels retry sleep and leaves no subsequent provider attempt", async () => {
  const require = createRequire(resolve("checker/package.json"));
  const { GeminiJudge } = require("./dist/index.js");
  const transport = createRetryingFetch(
    async () => new Response("{}", { status: 429 }),
    { maxRetries: 3, delayMs: 30000 },
  );
  const judge = new GeminiJudge({
    apiKey: "synthetic-timeout-canary",
    maxRetries: 0,
    fetchFn: transport.fetch,
  });
  const result = await judge.judge(
    {
      statement: "Recursive sum.",
      constraints: [{ id: "rec", code: "C1", text: "Use recursion." }],
      code: "int sum(int n){return n ? n+sum(n-1) : 0;}",
    },
    { timeoutMs: 30 },
  );
  assert.equal(result.call.status, "TIMEOUT");
  assert.equal(transport.metrics.attempts, 1);
  assert.equal(transport.metrics.retries, 0);
});
