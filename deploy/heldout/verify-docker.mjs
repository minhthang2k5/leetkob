import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  chmodSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname, basename } from "node:path";
import { validatePredictions } from "./run.mjs";

// Offline acceptance of the built image, not a live Gemini run.
const root = process.cwd(),
  directory = mkdtempSync(join(tmpdir(), "leetkob-heldout-docker-"));
const docker = (args) =>
  execFileSync(process.platform === "win32" ? "docker.exe" : "docker", args, {
    encoding: "utf8",
    windowsHide: true,
    timeout: 120000,
    maxBuffer: 8 * 1024 * 1024,
  });
let stage = "TLS_FIXTURE";
try {
  const openssl =
    process.platform === "win32"
      ? String.raw`C:\Program Files\Git\usr\bin\openssl.exe`
      : "/usr/bin/openssl";
  const certDirectory = join(directory, "tls");
  mkdirSync(certDirectory);
  chmodSync(directory, 0o755);
  chmodSync(certDirectory, 0o755);
  execFileSync(
    openssl,
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      join(certDirectory, "key.pem"),
      "-out",
      join(certDirectory, "cert.pem"),
      "-days",
      "1",
      "-subj",
      "/CN=generativelanguage.googleapis.com",
      "-addext",
      "subjectAltName=DNS:generativelanguage.googleapis.com,IP:127.0.0.1",
    ],
    { stdio: "ignore", windowsHide: true },
  );
  // Synthetic TLS fixture only. Never a model credential or a production certificate.
  chmodSync(join(certDirectory, "key.pem"), 0o644);
  chmodSync(join(certDirectory, "cert.pem"), 0o644);
  const policy = [
    "--rm",
    "--network",
    "none",
    "--read-only",
    "--cap-drop",
    "ALL",
    "--security-opt",
    "no-new-privileges",
    "--pids-limit",
    "64",
    "--tmpfs",
    "/tmp:rw,nosuid,nodev,size=128m",
  ];
  stage = "CONTAINER_NODE_TESTS";
  const nodeTests = docker([
    "run",
    ...policy,
    "--mount",
    `type=bind,src=${certDirectory},dst=/fixtures,readonly`,
    "--mount",
    `type=bind,src=${join(root, "deploy/heldout/heldout.test.mjs")},dst=/app/deploy/heldout/heldout.test.mjs,readonly`,
    "--mount",
    `type=bind,src=${join(root, "deploy/heldout/retry.test.mjs")},dst=/app/deploy/heldout/retry.test.mjs,readonly`,
    "--env",
    "TEST_TLS_FIXTURE_DIR=/fixtures",
    "--entrypoint",
    "node",
    "leetkob-heldout:pa4",
    "--test",
    "deploy/heldout/heldout.test.mjs",
    "deploy/heldout/retry.test.mjs",
  ]);
  if (!/fail 0/.test(nodeTests)) throw new Error("CONTAINER_TESTS_FAILED");
  const containerTests = Number(nodeTests.match(/[#ℹ] tests (\d+)/)?.[1]);
  if (!Number.isSafeInteger(containerTests) || containerTests < 1)
    throw new Error("MISSING_TEST_COUNT");
  const checks = [];
  for (const [name, path] of [
    ["own", "eval/own-cases"],
    ["dev", "eval/leetkob-eval"],
  ]) {
    stage = `OFFLINE_${name.toUpperCase()}`;
    const output = join(directory, name);
    mkdirSync(output);
    chmodSync(output, 0o777);
    const started = Date.now();
    docker([
      "run",
      ...policy,
      "--mount",
      `type=bind,src=${resolve(path)},dst=/data,readonly`,
      "--mount",
      `type=bind,src=${output},dst=/out`,
      "leetkob-heldout:pa4",
      "/data",
      "--model-off",
      "--out",
      "/out/predictions.jsonl",
      "--calls-out",
      "/out/calls.jsonl",
    ]);
    const rows = readFileSync(join(output, "predictions.jsonl"), "utf8")
      .trim()
      .split("\n")
      .map(JSON.parse);
    validatePredictions(rows);
    const grading = spawnSync(
      process.execPath,
      [
        "eval/leetkob-eval/eval.mjs",
        "--data",
        path,
        "--predictions",
        join(output, "predictions.jsonl"),
      ],
      { encoding: "utf8", windowsHide: true, timeout: 30000 },
    );
    if (![0, 1].includes(grading.status))
      throw new Error("INVALID_EVAL_ARTIFACT");
    const summary = JSON.parse(
      readFileSync(join(output, "run-summary.json"), "utf8"),
    );
    if (summary.modelCalls !== 0) throw new Error("UNEXPECTED_PROVIDER_CALL");
    checks.push({
      dataset: name,
      records: rows.length,
      formatAccepted: true,
      modelCalls: 0,
      evalExit: grading.status,
      durationMs: Date.now() - started,
    });
  }
  const user = docker([
    "image",
    "inspect",
    "leetkob-heldout:pa4",
    "--format",
    "{{.Config.User}}",
  ]).trim();
  if (user !== "node") throw new Error("NONROOT_IMAGE_REQUIRED");
  console.log(
    JSON.stringify(
      {
        task: "N1-07",
        status: "PASS",
        coverage:
          "Node20 image, offline CLI, local mock CONNECT/TLS; no real model",
        containerTests,
        user,
        checks,
        liveModelAccuracy: "NOT_ASSESSED",
      },
      null,
      2,
    ),
  );
} catch (error) {
  const tests = String(error.stdout ?? "")
    .split("\n")
    .filter((line) => /^(not ok|# fail|✖|ℹ fail)/.test(line))
    .map((line) => line.slice(0, 180))
    .slice(0, 12);
  console.error(
    JSON.stringify({
      status: "HELDOUT_DOCKER_CHECK_FAILED",
      stage,
      exit: Number.isInteger(error.status) ? error.status : null,
      tests,
      rawDiagnosticsOmitted: true,
      providerRequests: 0,
    }),
  );
  process.exitCode = 1;
} finally {
  if (
    dirname(resolve(directory)) !== resolve(tmpdir()) ||
    !basename(directory).startsWith("leetkob-heldout-docker-")
  ) {
    console.error(
      "HELDOUT_CLEANUP_REFUSED: target outside owned temporary directory",
    );
    process.exitCode = 1;
  } else {
    try {
      rmSync(directory, { recursive: true, force: true });
    } catch {
      console.error("HELDOUT_CLEANUP_FAILED: original result retained");
      process.exitCode = 1;
    }
  }
}
