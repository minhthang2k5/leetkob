import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import {
  judge,
  withSandboxAttempt,
  cleanupSandboxAttempt,
  listSandboxAttempts,
} from "@leetkob/sandbox";
import { HEALTH_PROGRAM, HEALTH_TESTS } from "../../deploy/pa4-health-core.mjs";

export async function main() {
  const report = {
    task: "N1-05-local",
    startedAt: new Date().toISOString(),
    status: "FAIL",
    checks: [],
    scope: "Local Docker only; no API or model call",
  };
  const attempt = { submissionId: randomUUID(), attempt: 1 };
  try {
    const probes = [
      ["positive-control", null, "ACCEPTED", HEALTH_TESTS],
      [
        "A1-network",
        "A1-network.cpp",
        "ACCEPTED",
        [{ input: "", expectedOutput: "NETWORK_ISOLATED\n" }],
      ],
      [
        "A2-processes",
        "A2-processes.cpp",
        "ACCEPTED",
        [{ input: "", expectedOutput: "PIDS_LIMITED\n" }],
      ],
      [
        "A3-memory",
        "A3-memory.cpp",
        "MEMORY_LIMIT",
        [{ input: "", expectedOutput: "" }],
      ],
      [
        "A3-output",
        "A3-output.cpp",
        "OUTPUT_LIMIT",
        [{ input: "", expectedOutput: "" }],
      ],
      [
        "A4-isolation",
        "A4-isolation.cpp",
        "ACCEPTED",
        [{ input: "", expectedOutput: "ISOLATION_CHECKS_OK\n" }],
      ],
      [
        "A5-environment",
        "A5-environment.cpp",
        "ACCEPTED",
        [{ input: "", expectedOutput: "NO_SECRET_ENV_NAMES\n" }],
      ],
    ];
    await probes.reduce(
      (previous, [id, file, expected, tests]) =>
        previous.then(async () => {
          const code = file
            ? await readFile(
                new URL(`./attacks/sandbox/${file}`, import.meta.url),
                "utf8",
              )
            : HEALTH_PROGRAM;
          const outcome = await withSandboxAttempt(
            attempt,
            new AbortController().signal,
            () => judge(code, tests),
          );
          report.checks.push({
            id,
            expected,
            actual: outcome.result,
            status: outcome.result === expected ? "PASS" : "FAIL",
            durationMs: outcome.durationMs,
          });
        }),
      Promise.resolve(),
    );
    const remaining = (await listSandboxAttempts()).filter(
      (a) => a.submissionId === attempt.submissionId,
    );
    report.checks.push({
      id: "attempt-containers-cleaned",
      status: remaining.length === 0 ? "PASS" : "FAIL",
      remaining: remaining.length,
    });
    report.status = report.checks.every((c) => c.status === "PASS")
      ? "PASS"
      : "FAIL";
  } catch {
    report.error = "LOCAL_DOCKER_OR_BUILD_FAILURE";
  } finally {
    try {
      await cleanupSandboxAttempt(attempt);
    } catch {
      report.status = "FAIL";
      report.cleanupError = "ATTEMPT_CLEANUP_FAILED";
    }
  }
  report.finishedAt = new Date().toISOString();
  console.log(JSON.stringify(report, null, 2));
  return report.status === "PASS" ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exitCode = await main();
