function sequential(items, visit) {
  return items.reduce(
    (previous, item) => previous.then(() => visit(item)),
    Promise.resolve(),
  );
}
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFile, readdir, lstat } from "node:fs/promises";
import { resolve, join } from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";

const exec = promisify(execFile);
const dockerPath = "/usr/local/bin/docker";
const keyName = (name) =>
  /^(?:GEMINI|ANTHROPIC|MODEL|OPENAI|GOOGLE|GENAI)_API_KEY$/.test(name);
const patterns = [
  /AIza[\w-]{35}/,
  /AQ\.[\w-]{30,}/,
  /sk-ant-[\w-]{20,}/,
  /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/,
];
const safeLocation = (path, secrets = []) =>
  /^[\w./ -]{1,240}$/.test(path) && inspectText(path, secrets).length === 0
    ? path
    : "[path omitted]";

// Return only kinds, never a matched value, excerpt, key hash or raw diagnostics.
export function inspectText(text, secrets = []) {
  const findings = [];
  if (patterns.some((pattern) => pattern.test(text)))
    findings.push("CREDENTIAL_PATTERN");
  const variants = secrets
    .filter((s) => typeof s === "string" && s.length >= 8)
    .flatMap((secret) => [
      secret,
      encodeURIComponent(secret),
      JSON.stringify(secret).slice(1, -1),
      Buffer.from(secret).toString("base64"),
    ]);
  if (variants.some((secret) => text.includes(secret)))
    findings.push("CONFIGURED_CREDENTIAL");
  return findings;
}

function environment(entries = []) {
  return entries.map((entry) => {
    const split = entry.indexOf("=");
    return [entry.slice(0, split), entry.slice(split + 1)];
  });
}

export function inspectEnvironment(entries, secrets = []) {
  const named = environment(entries).some(([name]) => keyName(name));
  return [
    ...(named ? ["MODEL_KEY_ENV_NAME"] : []),
    ...inspectText(entries.join("\n"), secrets),
  ];
}

export function inspectSandbox(container, secrets = []) {
  const findings = inspectEnvironment(container.Config?.Env ?? [], secrets);
  findings.push(...inspectText(JSON.stringify(container), secrets));
  const host = container.HostConfig ?? {};
  if (
    host.NetworkMode !== "none" ||
    host.Privileged !== false ||
    host.ReadonlyRootfs !== true ||
    !container.Config?.User ||
    ["0", "root"].includes(container.Config.User.split(":")[0]) ||
    !host.CapDrop?.some((cap) => cap.toUpperCase() === "ALL") ||
    !host.SecurityOpt?.some((flag) =>
      /^no-new-privileges(?::true)?$/.test(flag),
    ) ||
    !(
      host.Memory > 0 &&
      host.MemorySwap === host.Memory &&
      host.PidsLimit > 0
    ) ||
    (host.Binds?.length ?? 0) > 0 ||
    (container.Mounts ?? []).some(
      (mount) => mount.Type === "bind" || mount.Type === "volume",
    )
  )
    findings.push("ISOLATION_POLICY_FAILED");
  return [...new Set(findings)];
}

export function inspectLaunchArgs(args, secrets = []) {
  if (
    !Array.isArray(args) ||
    args[0] !== "create" ||
    args.some((arg) => typeof arg !== "string")
  )
    return ["INVALID_RUNNER_ARGS"];
  const findings = inspectText(args.join("\n"), secrets);
  if (
    args.some(
      (arg) =>
        /^(?:--(?:env|env-file|volume|volumes-from|mount|privileged)(?:=|$)|-[ev])/.test(
          arg,
        ) || arg.includes("docker.sock"),
    )
  )
    findings.push("FORBIDDEN_LAUNCH_FLAG");
  return findings;
}

async function runDocker(args) {
  try {
    return await exec(dockerPath, args, {
      timeout: 30000,
      maxBuffer: 32 * 1024 * 1024,
      windowsHide: true,
    });
  } catch {
    throw new Error("DOCKER_READ_FAILED");
  }
}

async function scanBundle(directory, secrets) {
  let count = 0,
    bytes = 0;
  const findings = [];
  async function walk(path) {
    await sequential(await readdir(path), async (entry) => {
      const file = join(path, entry),
        info = await lstat(file);
      if (info.isSymbolicLink()) throw new Error("BUNDLE_SYMLINK_UNSUPPORTED");
      if (info.isDirectory()) await walk(file);
      else if (info.isFile()) {
        if (++count > 2048 || (bytes += info.size) > 32 * 1024 * 1024)
          throw new Error("BUNDLE_LIMIT_EXCEEDED");
        for (const kind of inspectText(
          (await readFile(file)).toString("utf8"),
          secrets,
        ))
          findings.push({
            location: safeLocation(file.slice(directory.length + 1), secrets),
            kind,
          });
      }
    });
  }
  await walk(directory);
  if (!count) throw new Error("EMPTY_BUNDLE");
  return { filesScanned: count, findings };
}

/** Reproduce unsafe logging using a runtime fake credential and mocked fetch only. */
export async function probeProviderLogging(GeminiJudge) {
  const canary = `PA4_OFFLINE_${randomUUID()}`,
    prompt = `PROMPT_${randomUUID()}`;
  const captured = [],
    originals = {};
  const previousMode = process.env.NODE_ENV,
    originalFetch = globalThis.fetch;
  let calls = 0;
  try {
    for (const name of ["log", "info", "warn", "error"]) {
      originals[name] = console[name];
      console[name] = (...args) => captured.push(args.map(String).join(" "));
    }
    process.env.NODE_ENV = "production";
    globalThis.fetch = async () => {
      throw new Error("NETWORK_DISABLED_IN_AUDIT");
    };
    const judge = new GeminiJudge({
      apiKey: canary,
      fetchFn: async () => {
        calls++;
        return new Response(
          JSON.stringify({ error: { message: `${canary} ${prompt}` } }),
          { status: 400 },
        );
      },
    });
    const result = await judge.judge(
      {
        statement: prompt,
        constraints: [{ id: "audit-c1", code: "C1", text: "Use recursion." }],
        code: "int sum(int n){return n ? n + sum(n-1) : 0;}",
      },
      { timeoutMs: 1000 },
    );
    if (calls !== 1 || result.call.status !== "API_ERROR")
      throw new Error("PROBE_INCONCLUSIVE");
    return {
      id: "provider-error-logging",
      status: captured.some(
        (line) => line.includes(canary) || line.includes(prompt),
      )
        ? "FAIL"
        : "PASS",
      syntheticOnly: true,
      providerRequests: 0,
    };
  } finally {
    for (const [name, fn] of Object.entries(originals)) console[name] = fn;
    globalThis.fetch = originalFetch;
    if (previousMode === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousMode;
  }
}

const reportFor = (mode) => ({
  task: "N1-04",
  mode,
  startedAt: new Date().toISOString(),
  checks: [],
});
function finish(report) {
  report.status = "PASS";
  if (report.checks.some((c) => c.status === "BLOCKED"))
    report.status = "BLOCKED";
  if (report.checks.some((c) => c.status === "FAIL")) report.status = "FAIL";
  report.finishedAt = new Date().toISOString();
  return report;
}

export async function auditLocal(options = {}, deps = {}) {
  const report = reportFor("local"),
    root = options.root ?? process.cwd();
  const secrets = Object.entries(options.env ?? {})
    .filter(([name]) => keyName(name))
    .map(([, value]) => value);
  report.coverage =
    "Current tracked files and local built frontend; not git history or VM";
  report.comparison = secrets.length
    ? "patterns and configured credentials"
    : "patterns only; no live key supplied";
  try {
    const files =
      deps.trackedFiles ??
      (
        await exec("git", ["ls-files", "-z"], {
          cwd: root,
          maxBuffer: 4 * 1024 * 1024,
          windowsHide: true,
        })
      ).stdout
        .split("\0")
        .filter(Boolean);
    const findings = [];
    await sequential(files, async (path) => {
      const content = await readFile(resolve(root, path));
      if (content.length > 32 * 1024 * 1024)
        throw new Error("SOURCE_LIMIT_EXCEEDED");
      for (const kind of inspectText(content.toString("utf8"), secrets))
        findings.push({ location: safeLocation(path, secrets), kind });
    });
    report.checks.push({
      id: "tracked-files",
      status: findings.length ? "FAIL" : "PASS",
      filesScanned: files.length,
      findings,
    });
  } catch {
    report.checks.push({
      id: "tracked-files",
      status: "BLOCKED",
      reason: "SOURCE_SCAN_UNAVAILABLE",
    });
  }
  try {
    const bundle = await scanBundle(resolve(root, "frontend/dist"), secrets);
    report.checks.push({
      id: "frontend-bundle",
      status: bundle.findings.length ? "FAIL" : "PASS",
      ...bundle,
    });
  } catch {
    report.checks.push({
      id: "frontend-bundle",
      status: "BLOCKED",
      reason: "BUILD_BUNDLE_OR_CHECK_SIZE_LIMIT",
    });
  }
  try {
    const GeminiJudge =
      deps.GeminiJudge ?? (await import("@leetkob/checker")).GeminiJudge;
    report.checks.push(await probeProviderLogging(GeminiJudge));
  } catch {
    report.checks.push({
      id: "provider-error-logging",
      status: "BLOCKED",
      reason: "BUILD_CHECKER_OR_PROBE_INCONCLUSIVE",
    });
  }
  return finish(report);
}

const ENV_PROBE = String.raw`#include <iostream>
#include <string>
#include <algorithm>
#include <cctype>
extern char** environ;
int main(){bool bad=false;for(char** e=environ;*e;++e){std::string n(*e);n=n.substr(0,n.find('='));std::transform(n.begin(),n.end(),n.begin(),[](unsigned char c){return std::toupper(c);});if(n.find("KEY")!=std::string::npos||n.find("TOKEN")!=std::string::npos||n.find("SECRET")!=std::string::npos||n.find("PASSWORD")!=std::string::npos||n=="DATABASE_URL")bad=true;}std::cout<<(bad?"ENV_REQUIRES_REVIEW":"NO_SECRET_ENV_NAMES")<<'\n';}`;

async function auditServices({
  docker,
  inspect,
  secrets,
  report,
  web,
  backend,
  workerId,
}) {
  await sequential(
    [
      ["web", web],
      ["backend", backend],
    ],
    async ([name, id]) => {
      const findings = inspectEnvironment(
        (await inspect(id)).Config?.Env ?? [],
        secrets,
      );
      report.checks.push({
        id: `${name}-env`,
        status: findings.length ? "FAIL" : "PASS",
        findings,
      });
    },
  );
  const findings = [];
  if ((await docker(["exec", web, "find", "/srv", "-type", "l"])).stdout.trim())
    throw new Error("SERVED_SYMLINK_UNSUPPORTED");
  const paths = (
    await docker(["exec", web, "find", "/srv", "-type", "f"])
  ).stdout
    .trim()
    .split("\n")
    .filter(Boolean);
  if (!paths.length || paths.length > 2048)
    throw new Error("INVALID_SERVED_BUNDLE");
  let bytes = 0;
  await sequential(paths, async (path) => {
    if (!/^\/srv\/[\w./-]+$/.test(path) || path.split("/").includes(".."))
      throw new Error("INVALID_ASSET_PATH");
    const content = (await docker(["exec", web, "cat", "--", path])).stdout;
    if ((bytes += Buffer.byteLength(content)) > 32 * 1024 * 1024)
      throw new Error("ASSET_LIMIT_EXCEEDED");
    for (const kind of inspectText(content, secrets))
      findings.push({ location: safeLocation(path, secrets), kind });
  });
  report.checks.push({
    id: "served-frontend",
    status: findings.length ? "FAIL" : "PASS",
    filesScanned: paths.length,
    findings,
  });
  const logs = await docker([
    "logs",
    "--since",
    "24h",
    "--tail",
    "10000",
    workerId,
  ]);
  const logFindings = inspectText(logs.stdout + "\n" + logs.stderr, secrets);
  report.checks.push({
    id: "worker-logs",
    status: logFindings.length ? "FAIL" : "PASS",
    findings: logFindings,
    window: "24h; last 10000 lines only; values omitted",
  });
}

async function auditSandboxPhase(
  phase,
  { loaded, secrets, report, created, docker, inspect },
) {
  const name = `leetkob-key-audit-${randomUUID()}-${phase}`;
  const limits =
    phase === "compile"
      ? { ...loaded.DEFAULT_LIMITS, ...loaded.COMPILATION_BUDGET }
      : loaded.DEFAULT_LIMITS;
  const args = loaded.containerArguments(name, limits, phase);
  const argFindings = inspectLaunchArgs(args, secrets);
  if (argFindings.length) {
    report.checks.push({
      id: `sandbox-${phase}-inspect`,
      status: "FAIL",
      findings: argFindings,
      observation: "Rejected before creating container",
    });
    return false;
  }
  created.push(name);
  await docker(args);
  const policyFindings = inspectSandbox(await inspect(name), secrets);
  report.checks.push({
    id: `sandbox-${phase}-inspect`,
    status: policyFindings.length ? "FAIL" : "PASS",
    findings: policyFindings,
    observation:
      "Created from deployed runner args, inspected before start, then removed",
  });

  return policyFindings.length === 0;
}

async function probeStudentEnvironment(loaded, mayRunProbe) {
  const saved = process.env.PA4_KEY_AUDIT_SECRET;
  let result;
  try {
    process.env.PA4_KEY_AUDIT_SECRET = `PA4_CANARY_${randomUUID()}`;
    if (mayRunProbe)
      result = await loaded.judge(ENV_PROBE, [
        { input: "", expectedOutput: "NO_SECRET_ENV_NAMES\n" },
      ]);
  } finally {
    if (saved === undefined) delete process.env.PA4_KEY_AUDIT_SECRET;
    else process.env.PA4_KEY_AUDIT_SECRET = saved;
  }
  return result
    ? {
        id: "student-env-probe",
        status: result.result === "ACCEPTED" ? "PASS" : "FAIL",
        judgeResult: [
          "ACCEPTED",
          "WRONG_ANSWER",
          "TIME_LIMIT",
          "MEMORY_LIMIT",
          "RUNTIME_ERROR",
          "COMPILE_ERROR",
          "OUTPUT_LIMIT",
        ].includes(result.result)
          ? result.result
          : "INVALID",
        providerRequests: 0,
      }
    : {
        id: "student-env-probe",
        status: "BLOCKED",
        reason: "UNSAFE_IMAGE_OR_LAUNCH_POLICY",
      };
}

async function auditSandbox({
  loaded,
  secrets,
  report,
  created,
  docker,
  inspect,
}) {
  const image = await inspect(loaded.SANDBOX_IMAGE);
  const imageFindings = [
    ...new Set([
      ...inspectEnvironment(image.Config?.Env ?? [], secrets),
      ...inspectText(JSON.stringify(image.Config ?? {}), secrets),
    ]),
  ];
  report.checks.push({
    id: "sandbox-image-env",
    status: imageFindings.length ? "FAIL" : "PASS",
    findings: imageFindings,
  });
  let mayRunProbe = imageFindings.length === 0;
  await sequential(
    imageFindings.length ? [] : ["compile", "run"],
    async (phase) => {
      const safe = await auditSandboxPhase(phase, {
        loaded,
        secrets,
        report,
        created,
        docker,
        inspect,
      });
      if (!safe) mayRunProbe = false;
    },
  );
  report.checks.push(await probeStudentEnvironment(loaded, mayRunProbe));
}

export async function auditVm(options, deps = {}) {
  const report = reportFor("vm"),
    docker = deps.docker ?? runDocker;
  const created = [];
  report.coverage =
    "Current worker and web/backend env; served frontend files; worker logs last 24h/10000 lines; controlled sandbox config and native env probe";
  async function inspect(id) {
    return JSON.parse((await docker(["inspect", id])).stdout)[0];
  }
  async function service(name) {
    const id = (
      await docker([
        "ps",
        "--quiet",
        "--filter",
        "label=com.docker.compose.project=leetkob-prod",
        "--filter",
        `label=com.docker.compose.service=${name}`,
      ])
    ).stdout.trim();
    if (!/^[a-f0-9]{12,64}$/.test(id)) throw new Error("EXPECTED_ONE_SERVICE");
    return id;
  }
  try {
    if (!/^[a-f0-9]{12,64}$/.test(options.workerId))
      throw new Error("INVALID_WORKER_ID");
    const worker = await inspect(options.workerId);
    if (
      worker.Config?.Labels?.["com.docker.compose.project"] !==
        "leetkob-prod" ||
      worker.Config.Labels["com.docker.compose.service"] !== "worker" ||
      worker.State?.Running !== true
    )
      throw new Error("INVALID_WORKER");
    const secrets = environment(worker.Config.Env)
      .filter(([name, value]) => keyName(name) && value.length >= 8)
      .map(([, value]) => value);
    report.checks.push({
      id: "configured-worker-key",
      status: secrets.length ? "PASS" : "BLOCKED",
      valuesOmitted: true,
    });
    const web = await service("web"),
      backend = await service("backend");
    await auditServices({
      docker,
      inspect,
      secrets,
      report,
      web,
      backend,
      workerId: options.workerId,
    });
    const loaded = deps.loadRuntime
      ? await deps.loadRuntime()
      : (() => {
          const require = createRequire("/app/sandbox/package.json");
          return {
            ...require("./dist/index.js"),
            ...require("./dist/docker.js"),
            GeminiJudge: createRequire("/app/checker/package.json")(
              "./dist/index.js",
            ).GeminiJudge,
          };
        })();
    await auditSandbox({ loaded, secrets, report, created, docker, inspect });
    report.checks.push(await probeProviderLogging(loaded.GeminiJudge));
  } catch {
    report.checks.push({
      id: "audit-completeness",
      status: "BLOCKED",
      reason: "DOCKER_RUNTIME_OR_SCAN_UNAVAILABLE; no raw diagnostics logged",
    });
  } finally {
    await sequential(created, async (name) => {
      try {
        await docker(["rm", "--force", name]);
      } catch {
        report.checks.push({
          id: "audit-container-cleanup",
          status: "BLOCKED",
          reason: "CHECK_AUDIT_CONTAINERS",
        });
      }
    });
  }
  return finish(report);
}

export async function main(argv = process.argv.slice(2)) {
  try {
    const options = { mode: "local" };
    for (let i = 0; i < argv.length; i += 2) {
      if (!argv[i + 1] || !["--mode", "--worker-id"].includes(argv[i]))
        throw new Error("INVALID_ARGUMENTS");
      options[argv[i] === "--mode" ? "mode" : "workerId"] = argv[i + 1];
    }
    if (!["local", "vm"].includes(options.mode))
      throw new Error("INVALID_MODE");
    const report =
      options.mode === "local"
        ? await auditLocal({ env: process.env })
        : await auditVm(options);
    console.log(JSON.stringify(report, null, 2));
    return report.status === "PASS" ? 0 : 1;
  } catch {
    console.error(
      JSON.stringify({
        task: "N1-04",
        status: "BLOCKED",
        reason: "INVALID_ARGUMENTS_OR_AUDIT_UNAVAILABLE; values omitted",
      }),
    );
    return 1;
  }
}
if (
  process.argv[1] === "-" ||
  (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
)
  process.exitCode = await main();
