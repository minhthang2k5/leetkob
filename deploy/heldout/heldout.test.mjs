import assert from "node:assert/strict";
import { test, before, after } from "node:test";
import https from "node:https";
import http from "node:http";
import net from "node:net";
import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname, basename } from "node:path";
import { createRequire } from "node:module";
import { createModelFetch, MODEL_HOST } from "./fetch.mjs";
import { validatePredictions } from "./run.mjs";

const root = process.cwd();
let directory, key, certificate;
before(() => {
  directory = mkdtempSync(join(tmpdir(), "leetkob-heldout-test-"));
  const executable =
    process.platform === "win32"
      ? "C:\\Program Files\\Git\\usr\\bin\\openssl.exe"
      : "/usr/bin/openssl";
  if (!process.env.TEST_TLS_FIXTURE_DIR)
    execFileSync(
      executable,
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-keyout",
        join(directory, "key.pem"),
        "-out",
        join(directory, "cert.pem"),
        "-days",
        "1",
        "-subj",
        `/CN=${MODEL_HOST}`,
        "-addext",
        `subjectAltName=DNS:${MODEL_HOST},IP:127.0.0.1`,
      ],
      { stdio: "ignore", windowsHide: true },
    );
  const certDirectory = process.env.TEST_TLS_FIXTURE_DIR || directory;
  key = readFileSync(join(certDirectory, "key.pem"));
  certificate = readFileSync(join(certDirectory, "cert.pem"));
});
after(() => {
  if (
    dirname(resolve(directory)) !== resolve(tmpdir()) ||
    !basename(directory).startsWith("leetkob-heldout-test-")
  )
    throw new Error("Unsafe cleanup");
  rmSync(directory, { recursive: true, force: true });
});

async function servers(
  t,
  {
    status = 200,
    body = '{"ok":true}',
    rejectProxy = false,
    delay = 0,
    secureProxy = false,
  } = {},
) {
  const connections = new Set(),
    requests = [],
    connects = [];
  const track = (socket) => {
    connections.add(socket);
    socket.once("close", () => connections.delete(socket));
  };
  const model = https.createServer(
    { key, cert: certificate },
    (request, response) => {
      requests.push(request.headers);
      request.resume();
      setTimeout(() => {
        if (!response.destroyed) {
          response.writeHead(status, {
            "content-type": "application/json",
            "retry-after": "0",
            "x-goog-request-id": "offline-provider-id",
          });
          response.end(body);
        }
      }, delay);
    },
  );
  model.on("connection", track);
  const proxy = secureProxy
    ? https.createServer({ key, cert: certificate })
    : http.createServer();
  proxy.on("connection", track);
  proxy.on("connect", (request, client, head) => {
    connects.push({ target: request.url, headers: request.headers });
    if (rejectProxy) {
      client.end("HTTP/1.1 407 Proxy Authentication Required\r\n\r\n");
      return;
    }
    assert.equal(request.url, `${MODEL_HOST}:443`);
    const upstream = net.connect(model.address().port, "127.0.0.1", () => {
      client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      if (head.length) upstream.write(head);
      client.pipe(upstream);
      upstream.pipe(client);
    });
    track(upstream);
    upstream.on("error", () => client.destroy());
    client.on("error", () => upstream.destroy());
    client.once("close", () => upstream.destroy());
    upstream.once("close", () => client.destroy());
  });
  await new Promise((r) => model.listen(0, "127.0.0.1", r));
  await new Promise((r) => proxy.listen(0, "127.0.0.1", r));
  t.after(async () => {
    for (const socket of connections) socket.destroy();
    await Promise.all([
      new Promise((r) => model.close(r)),
      new Promise((r) => proxy.close(r)),
    ]);
  });
  return {
    requests,
    connects,
    proxyUrl: `${secureProxy ? "https" : "http"}://127.0.0.1:${proxy.address().port}`,
  };
}
const endpoint = `https://${MODEL_HOST}/v1beta/models/offline-test:generateContent`;
const init = () => ({
  method: "POST",
  body: '{"test":true}',
  signal: AbortSignal.timeout(2000),
});

test(
  "CONNECT proxy carries encrypted model request and returns JSON without exposing key in CONNECT headers",
  { timeout: 8000 },
  async (t) => {
    const fixture = await servers(t);
    const fetch = createModelFetch({
      proxyUrl: fixture.proxyUrl,
      ca: certificate,
    });
    const options = {
      ...init(),
      headers: { "x-goog-api-key": "synthetic-transport-canary" },
    };
    assert.deepEqual(await (await fetch(endpoint, options)).json(), {
      ok: true,
    });
    assert.equal(
      fixture.requests[0]["x-goog-api-key"],
      "synthetic-transport-canary",
    );
    assert.equal(fixture.connects[0].headers["x-goog-api-key"], undefined);
  },
);

test(
  "HTTPS proxy authentication stays on CONNECT and is not sent to model",
  { timeout: 8000 },
  async (t) => {
    const fixture = await servers(t, { secureProxy: true });
    const proxyUrl = fixture.proxyUrl.replace(
      "https://",
      "https://audit-user:audit-password@",
    );
    const response = await createModelFetch({ proxyUrl, ca: certificate })(
      endpoint,
      init(),
    );
    assert.equal(response.status, 200);
    assert.equal(
      fixture.connects[0].headers["proxy-authorization"],
      "Basic " + Buffer.from("audit-user:audit-password").toString("base64"),
    );
    assert.equal(fixture.requests[0]["proxy-authorization"], undefined);
  },
);

test("unapproved hosts, HTTP, key-in-URL and other ports are rejected before contacting proxy", async (t) => {
  const fixture = await servers(t);
  const fetch = createModelFetch({
    proxyUrl: fixture.proxyUrl,
    ca: certificate,
  });
  for (const value of [
    `http://${MODEL_HOST}/`,
    "https://example.org/",
    `https://${MODEL_HOST}.example.org/`,
    `https://${MODEL_HOST}:444/`,
    `https://${MODEL_HOST}/?key=synthetic`,
  ])
    await assert.rejects(fetch(value, init()));
  assert.equal(fixture.connects.length, 0);
});

test(
  "proxy rejection never falls back to a direct connection",
  { timeout: 8000 },
  async (t) => {
    const fixture = await servers(t, { rejectProxy: true });
    await assert.rejects(
      createModelFetch({ proxyUrl: fixture.proxyUrl, ca: certificate })(
        endpoint,
        init(),
      ),
      /MODEL_TRANSPORT_FAILED/,
    );
    assert.equal(fixture.connects.length, 1);
    assert.equal(fixture.requests.length, 0);
  },
);

test(
  "TLS validation stays enabled; unknown CA is rejected",
  { timeout: 8000 },
  async (t) => {
    const fixture = await servers(t);
    await assert.rejects(
      createModelFetch({ proxyUrl: fixture.proxyUrl })(endpoint, init()),
      /MODEL_TRANSPORT_FAILED/,
    );
    assert.equal(fixture.requests.length, 0);
  },
);

test(
  "response size is bounded and AbortSignal interrupts slow model responses",
  { timeout: 8000 },
  async (t) => {
    const large = await servers(t, { body: "x".repeat(1024) });
    await assert.rejects(
      createModelFetch({
        proxyUrl: large.proxyUrl,
        ca: certificate,
        maxBytes: 32,
      })(endpoint, init()),
    );
    const slow = await servers(t, { delay: 200 });
    await assert.rejects(
      createModelFetch({ proxyUrl: slow.proxyUrl, ca: certificate })(endpoint, {
        ...init(),
        signal: AbortSignal.timeout(30),
      }),
    );
  },
);

test(
  "provider HTTP errors remain responses for existing checker guardrails",
  { timeout: 8000 },
  async (t) => {
    for (const status of [400, 429, 500, 503]) {
      const fixture = await servers(t, { status });
      const result = await createModelFetch({
        proxyUrl: fixture.proxyUrl,
        ca: certificate,
      })(endpoint, init());
      assert.equal(result.status, status);
      assert.equal(result.headers.get("retry-after"), "0");
    }
  },
);

test(
  "actual Gemini adapter parses provider-shaped response through local TLS proxy with a fake credential",
  { timeout: 8000 },
  async (t) => {
    const body = JSON.stringify({
      responseId: "offline-provider-id",
      candidates: [
        {
          content: {
            parts: [
              {
                text: '{"verdicts":[{"constraintCode":"C1","verdict":"PASS","evidence":[],"reason":null}]}',
              },
            ],
          },
        },
      ],
      usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 },
    });
    const fixture = await servers(t, { body });
    const require = createRequire(resolve("checker/package.json"));
    const { GeminiJudge } = require("./dist/index.js");
    const judge = new GeminiJudge({
      apiKey: "synthetic-proxy-canary",
      model: "offline-test",
      fetchFn: createModelFetch({
        proxyUrl: fixture.proxyUrl,
        ca: certificate,
      }),
    });
    const result = await judge.judge(
      {
        statement: "Recursive sum.",
        constraints: [{ id: "C1", code: "C1", text: "Use recursion." }],
        code: "int sum(int n){return n ? n+sum(n-1) : 0;}",
      },
      { timeoutMs: 2000 },
    );
    assert.equal(result.call.status, "OK");
    assert.equal(result.call.requestId, "offline-provider-id");
    assert.equal(result.call.inputTokens, 10);
  },
);

test("prediction validation accepts lowercase schema and rejects empty, duplicate and malformed records", () => {
  const record = {
    solution: "tree-example/s01",
    constraint: "C1",
    verdict: "pass",
    evidence: [],
  };
  validatePredictions([record]);
  for (const rows of [
    [],
    [record, record],
    [{ ...record, verdict: "PASS" }],
    [{ ...record, evidence: [{ line: 0, text: "bad" }] }],
  ])
    assert.throws(() => validatePredictions(rows));
});

test(
  "held-out entrypoint writes fresh predictions without labels; refuses reuse and resume",
  { timeout: 20000 },
  () => {
    const dataset = join(directory, "dataset"),
      output = join(directory, "output");
    mkdirSync(join(dataset, "problems/tree-example"), { recursive: true });
    mkdirSync(join(dataset, "solutions/tree-example"), { recursive: true });
    writeFileSync(
      join(dataset, "problems/tree-example/statement.md"),
      "Read n and print the recursive sum 1 to n.",
    );
    writeFileSync(
      join(dataset, "problems/tree-example/constraints.json"),
      JSON.stringify([
        { id: "C1", text: "Do not use `std::sort`." },
        { id: "C2", text: "Compute the sum recursively." },
      ]),
    );
    writeFileSync(
      join(dataset, "solutions/tree-example/s01.cpp"),
      "#include <iostream>\nint sum(int n){return n ? n+sum(n-1) : 0;}\nint main(){int n;std::cin>>n;std::cout<<sum(n);}\n",
    );
    const args = [
      "deploy/heldout/run.mjs",
      dataset,
      "--model-off",
      "--out",
      join(output, "predictions.jsonl"),
    ];
    const run = (extra = []) =>
      spawnSync(process.execPath, [...args, ...extra], {
        cwd: root,
        encoding: "utf8",
        timeout: 10000,
        windowsHide: true,
      });
    const result = run();
    assert.equal(result.status, 0, result.stderr);
    const content = readFileSync(join(output, "predictions.jsonl"), "utf8");
    const rows = content.trim().split("\n").map(JSON.parse);
    assert.deepEqual(
      rows.map((r) => r.verdict),
      ["pass", "unsure"],
    );
    const report = JSON.parse(
      readFileSync(join(output, "run-summary.json"), "utf8"),
    );
    assert.equal(report.modelCalls, 0);
    assert.equal(report.predictions, 2);
    assert.equal(run().status, 1);
    assert.equal(run(["--resume"]).status, 1);
    assert.equal(
      readFileSync(join(output, "predictions.jsonl"), "utf8"),
      content,
    );
  },
);
