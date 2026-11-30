import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  inspectText,
  inspectEnvironment,
  inspectSandbox,
  inspectLaunchArgs,
  probeProviderLogging,
  auditLocal,
  auditVm,
} from "./pa4-key-audit.mjs";

const fakeKey = () => `OFFLINE_${randomUUID()}?+/"`;
class SafeJudge {
  constructor(options) {
    this.options = options;
  }
  async judge() {
    await this.options.fetchFn();
    console.error("[gemini] HTTP 400");
    return { call: { status: "API_ERROR" } };
  }
}
class UnsafeJudge extends SafeJudge {
  async judge() {
    const response = await this.options.fetchFn();
    console.error((await response.json()).error.message);
    return { call: { status: "API_ERROR" } };
  }
}
const goodSandbox = () => ({
  Config: {
    Env: ["PATH=/usr/bin", "GPG_KEYS=public-build-signing-metadata"],
    User: "1000:1000",
  },
  HostConfig: {
    NetworkMode: "none",
    Privileged: false,
    ReadonlyRootfs: true,
    CapDrop: ["ALL"],
    SecurityOpt: ["no-new-privileges"],
    Memory: 268435456,
    MemorySwap: 268435456,
    PidsLimit: 64,
    Binds: null,
  },
  Mounts: [],
});

test("variable names and public GPG metadata are not mistaken for model key values", () => {
  assert.deepEqual(
    inspectText("GEMINI_API_KEY ANTHROPIC_API_KEY sk-ant-test-key AQ.example"),
    [],
  );
  assert.deepEqual(
    inspectEnvironment(["GEMINI_MODEL=gemini-2.5-flash", "GPG_KEYS=public"]),
    [],
  );
});

test("raw, URL, JSON and base64 credential variants are detected without echoing values", () => {
  const key = fakeKey();
  for (const text of [
    key,
    encodeURIComponent(key),
    JSON.stringify(key).slice(1, -1),
    Buffer.from(key).toString("base64"),
  ]) {
    const result = inspectText(`minified-js-or-log:${text}`, [key]);
    assert.deepEqual(result, ["CONFIGURED_CREDENTIAL"]);
    assert.equal(JSON.stringify(result).includes(key), false);
  }
});

test("recognizes provider-shaped secrets and private-key markers without knowing the current key", () => {
  for (const text of [
    "AIza" + "x".repeat(35),
    "AQ." + "x".repeat(40),
    "sk-ant-" + "x".repeat(30),
    ["-----BEGIN ", "RSA PRIVATE KEY-----"].join(""),
  ])
    assert.deepEqual(inspectText(text), ["CREDENTIAL_PATTERN"]);
});

test("provider env name or known key hidden in a different env name is rejected", () => {
  const key = fakeKey();
  assert.deepEqual(inspectEnvironment(["GEMINI_API_KEY="]), [
    "MODEL_KEY_ENV_NAME",
  ]);
  assert.deepEqual(inspectEnvironment([`UNRELATED=${key}`], [key]), [
    "CONFIGURED_CREDENTIAL",
  ]);
  assert.deepEqual(inspectSandbox(goodSandbox(), [key]), []);
});

test("sandbox inspection catches actual key, root, network, privileges, bind/socket, writable root, caps, swap and pids violations", () => {
  const key = fakeKey();
  const variants = [
    (c) => {
      c.Config.Env.push(`GEMINI_API_KEY=${key}`);
    },
    (c) => {
      c.Config.User = "0:0";
    },
    (c) => {
      c.Config.User = "root:root";
    },
    (c) => {
      c.HostConfig.NetworkMode = "bridge";
    },
    (c) => {
      c.HostConfig.Privileged = true;
    },
    (c) => {
      c.HostConfig.ReadonlyRootfs = false;
    },
    (c) => {
      c.HostConfig.Binds = ["/var/run/docker.sock:/var/run/docker.sock"];
    },
    (c) => {
      c.Mounts = [{ Type: "bind", Destination: "/arbitrary" }];
    },
    (c) => {
      c.HostConfig.CapDrop = [];
    },
    (c) => {
      c.HostConfig.SecurityOpt = [];
    },
    (c) => {
      c.HostConfig.MemorySwap = -1;
    },
    (c) => {
      c.HostConfig.PidsLimit = 0;
    },
  ];
  for (const mutate of variants) {
    const container = goodSandbox();
    mutate(container);
    assert.ok(inspectSandbox(container, [key]).length > 0);
  }
});

test("unsafe env/mount/privileged args and credentials are rejected before container creation", () => {
  assert.deepEqual(
    inspectLaunchArgs(["create", "--network", "none", "fixture-image"]),
    [],
  );
  for (const flag of [
    "-e",
    "-eKEY=value",
    "--env=KEY=value",
    "--env-file",
    "-v",
    "--mount",
    "--privileged",
  ])
    assert.ok(inspectLaunchArgs(["create", flag, "fixture-image"]).length > 0);
  const key = fakeKey();
  assert.ok(
    inspectLaunchArgs(["create", key], [key]).includes("CONFIGURED_CREDENTIAL"),
  );
});

test("logging probe catches echo of fake key/prompt; restores console, fetch and NODE_ENV", async () => {
  const original = {
    console: console.error,
    fetch: globalThis.fetch,
    mode: process.env.NODE_ENV,
  };
  assert.equal((await probeProviderLogging(UnsafeJudge)).status, "FAIL");
  assert.equal((await probeProviderLogging(SafeJudge)).status, "PASS");
  assert.equal(console.error, original.console);
  assert.equal(globalThis.fetch, original.fetch);
  assert.equal(process.env.NODE_ENV, original.mode);
});

async function localFixture(t) {
  const root = await mkdtemp(join(tmpdir(), "leetkob-key-audit-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "frontend/dist/assets"), { recursive: true });
  await writeFile(join(root, "source.mjs"), 'export const mode = "no-model";');
  await writeFile(
    join(root, "frontend/dist/index.html"),
    '<html><script src="assets/app.js"></script></html>',
  );
  await writeFile(
    join(root, "frontend/dist/assets/app.js"),
    'console.log("public app");',
  );
  return {
    root,
    deps: { trackedFiles: ["source.mjs"], GeminiJudge: SafeJudge },
  };
}

test("local clean source/bundle and safe logger pass with explicit limited coverage", async (t) => {
  const f = await localFixture(t);
  const report = await auditLocal({ root: f.root }, f.deps);
  assert.equal(report.status, "PASS");
  assert.match(report.comparison, /patterns only/);
  assert.equal(
    report.checks.find((c) => c.id === "frontend-bundle").filesScanned,
    2,
  );
});

test("a key hidden in a realistic built JS bundle or source fails without disclosing the match", async (t) => {
  const f = await localFixture(t),
    key = fakeKey();
  await writeFile(
    join(f.root, "frontend/dist/assets/app.js"),
    `(()=>{window.client={key:${JSON.stringify(key)}}})();`,
  );
  await writeFile(
    join(f.root, "source.mjs"),
    `const accidentalCredential = ${JSON.stringify(key)};`,
  );
  const report = await auditLocal(
    { root: f.root, env: { GEMINI_API_KEY: key } },
    f.deps,
  );
  assert.equal(report.status, "FAIL");
  assert.equal(report.checks[0].status, "FAIL");
  assert.equal(report.checks[1].status, "FAIL");
  assert.equal(JSON.stringify(report).includes(key), false);
});

test("missing frontend build is BLOCKED, never a successful zero-file scan", async (t) => {
  const f = await localFixture(t);
  await rm(join(f.root, "frontend/dist"), { recursive: true });
  assert.equal((await auditLocal({ root: f.root }, f.deps)).status, "BLOCKED");
});

function vmFixture(options = {}) {
  const key = fakeKey(),
    workerId = "a".repeat(64),
    web = "b".repeat(64),
    backend = "c".repeat(64);
  const commands = [],
    containers = new Map(),
    phases = [];
  const json = (value) => ({ stdout: JSON.stringify([value]), stderr: "" });
  const docker = async (args) => {
    commands.push(args);
    assert.equal(
      args.some((arg) => arg.includes(key)),
      false,
    );
    if (args[0] === "inspect") {
      if (args[1] === "fixture-sandbox:pa3")
        return json({
          Config: {
            Env: options.imageLeak
              ? [`GEMINI_API_KEY=${key}`]
              : ["PATH=/usr/bin"],
          },
        });
      if (args[1] === workerId)
        return json({
          Config: {
            Env: options.noKey ? [] : [`GEMINI_API_KEY=${key}`],
            Labels: {
              "com.docker.compose.project": "leetkob-prod",
              "com.docker.compose.service": "worker",
            },
          },
          State: { Running: true },
        });
      if (args[1] === web || args[1] === backend)
        return json({
          Config: {
            Env:
              options.leak === "env"
                ? [`INNOCENT=${key}`]
                : ["NODE_ENV=production"],
          },
        });
      if (options.inspectFailure) throw new Error(key);
      return json(containers.get(args[1]));
    }
    if (args[0] === "ps")
      return {
        stdout: args.at(-1).endsWith("=web") ? web : backend,
        stderr: "",
      };
    if (args[0] === "exec" && args[2] === "find")
      return {
        stdout:
          args.at(-1) === "l" ? "" : "/srv/index.html\n/srv/assets/app.js\n",
        stderr: "",
      };
    if (args[0] === "exec" && args[2] === "cat")
      return {
        stdout:
          options.leak === "bundle"
            ? `const encoded="${Buffer.from(key).toString("base64")}";`
            : "public frontend",
        stderr: "",
      };
    if (args[0] === "logs")
      return {
        stdout: options.leak === "logs" ? key : '{"type":"judged"}',
        stderr: options.stderrLeak ? key : "",
      };
    if (args[0] === "create") {
      containers.set(args[2], goodSandbox());
      return { stdout: "d".repeat(64), stderr: "" };
    }
    if (args[0] === "rm") {
      assert.ok(containers.has(args[2]));
      return { stdout: args[2], stderr: "" };
    }
    assert.fail("Unexpected Docker operation");
  };
  const loadRuntime = async () => ({
    SANDBOX_IMAGE: "fixture-sandbox:pa3",
    DEFAULT_LIMITS: { cpuSeconds: 2, wallSeconds: 5 },
    COMPILATION_BUDGET: { cpuSeconds: 10, wallSeconds: 20 },
    containerArguments: (name, limits, phase) => {
      phases.push({ limits, phase });
      return [
        "create",
        "--name",
        name,
        ...(options.badArgs ? ["--env", `GEMINI_API_KEY=${key}`] : []),
      ];
    },
    judge: async (code, tests) => {
      assert.ok(process.env.PA4_KEY_AUDIT_SECRET);
      assert.equal(code.includes(key), false);
      assert.deepEqual(tests, [
        { input: "", expectedOutput: "NO_SECRET_ENV_NAMES\n" },
      ]);
      return { result: options.badProbe ? "WRONG_ANSWER" : "ACCEPTED" };
    },
    GeminiJudge: options.unsafeLogger ? UnsafeJudge : SafeJudge,
  });
  return { key, workerId, commands, phases, deps: { docker, loadRuntime } };
}

test("VM audit checks served files, stdout/stderr logs, both sandbox phases and student env without passing key to containers", async () => {
  const f = vmFixture();
  const report = await auditVm({ workerId: f.workerId }, f.deps);
  assert.equal(report.status, "PASS");
  assert.deepEqual(
    f.phases.map((p) => [p.phase, p.limits.cpuSeconds]),
    [
      ["compile", 10],
      ["run", 2],
    ],
  );
  assert.equal(f.commands.filter((a) => a[0] === "rm").length, 2);
  assert.equal(JSON.stringify(report).includes(f.key), false);
  assert.equal(
    report.checks.find((c) => c.id === "served-frontend").filesScanned,
    2,
  );
});

for (const config of [
  { leak: "env" },
  { leak: "bundle" },
  { leak: "logs" },
  { stderrLeak: true },
  { badProbe: true },
  { unsafeLogger: true },
])
  test(`VM audit fails on ${JSON.stringify(config)}`, async () => {
    const f = vmFixture(config);
    const report = await auditVm({ workerId: f.workerId }, f.deps);
    assert.equal(report.status, "FAIL");
    assert.equal(JSON.stringify(report).includes(f.key), false);
  });

test("missing configured key prevents claiming comparison against actual credentials", async () => {
  const f = vmFixture({ noKey: true });
  assert.equal(
    (await auditVm({ workerId: f.workerId }, f.deps)).status,
    "BLOCKED",
  );
});

test("inspection failure still cleans only its created audit container; no raw Docker errors escape", async () => {
  const f = vmFixture({ inspectFailure: true });
  const report = await auditVm({ workerId: f.workerId }, f.deps);
  assert.equal(report.status, "BLOCKED");
  assert.equal(f.commands.filter((a) => a[0] === "rm").length, 1);
  assert.equal(JSON.stringify(report).includes(f.key), false);
});

for (const config of [{ badArgs: true }, { imageLeak: true }])
  test(`audit never creates/runs a sandbox after unsafe preflight: ${JSON.stringify(config)}`, async () => {
    const f = vmFixture(config);
    const report = await auditVm({ workerId: f.workerId }, f.deps);
    assert.equal(report.status, "FAIL");
    assert.equal(
      f.commands.some((args) => args[0] === "create"),
      false,
    );
    assert.equal(
      report.checks.find((c) => c.id === "student-env-probe").status,
      "BLOCKED",
    );
    assert.equal(JSON.stringify(report).includes(f.key), false);
  });
