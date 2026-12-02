import { createRequire } from "node:module";
import {
  existsSync,
  readFileSync,
  mkdirSync,
  writeFileSync,
  accessSync,
  constants,
} from "node:fs";
import { resolve, dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { createModelFetch } from "./fetch.mjs";
import { createRetryingFetch } from "./retry.mjs";

export function validatePredictions(predictions) {
  const seen = new Set();
  if (!predictions.length) throw new Error("EMPTY_DATASET");
  for (const record of predictions) {
    if (
      typeof record.solution !== "string" ||
      typeof record.constraint !== "string" ||
      !["pass", "violation", "unsure"].includes(record.verdict) ||
      !Array.isArray(record.evidence) ||
      record.evidence.some(
        (e) =>
          !Number.isInteger(e.line) || e.line < 1 || typeof e.text !== "string",
      )
    )
      throw new Error("INVALID_PREDICTIONS");
    const id = JSON.stringify([record.solution, record.constraint]);
    if (seen.has(id)) throw new Error("DUPLICATE_PREDICTION");
    seen.add(id);
  }
}

function checkOutputPaths(opts) {
  const reportPath = resolve(dirname(opts.outPath), "run-summary.json");
  if (
    opts.resume ||
    !existsSync(resolve(opts.datasetDir, "problems")) ||
    !existsSync(resolve(opts.datasetDir, "solutions"))
  )
    throw new Error("INVALID_DATASET_OR_RESUME");
  for (const file of [opts.outPath, opts.callsOutPath].filter(Boolean))
    if (existsSync(resolve(file))) throw new Error("OUTPUT_ALREADY_EXISTS");
  if (opts.callsOutPath && resolve(opts.outPath) === resolve(opts.callsOutPath))
    throw new Error("OUTPUT_PATH_COLLISION");
  if (
    existsSync(reportPath) ||
    [opts.outPath, opts.callsOutPath]
      .filter(Boolean)
      .some((path) => resolve(path) === reportPath)
  )
    throw new Error("SUMMARY_PATH_COLLISION");
  for (const path of [opts.outPath, opts.callsOutPath].filter(Boolean)) {
    mkdirSync(dirname(resolve(path)), { recursive: true });
    accessSync(dirname(resolve(path)), constants.W_OK);
  }

  return reportPath;
}

export async function main(argv = process.argv.slice(2)) {
  const started = Date.now();
  // Independent upper bound; partial JSONL is flushed by the existing CLI per solution.
  const watchdog = setTimeout(
    () => {
      console.error("HELDOUT_DEADLINE_EXCEEDED");
      process.exit(124);
    },
    28 * 60 * 1000,
  );
  try {
    const require = createRequire(resolve("checker/package.json"));
    const { parseCliArgs, runCli } = require("./dist/cli.js");
    const { GeminiJudge } = require("./dist/index.js");
    const { loadCheckerConfig } = require("./dist/config.js");
    const opts = parseCliArgs(argv);
    const reportPath = checkOutputPaths(opts);
    const cfg = loadCheckerConfig();
    let transport;
    if (!opts.modelOff) {
      if ((opts.provider ?? cfg.provider) !== "gemini" || !cfg.geminiApiKey)
        throw new Error("EXPLICIT_GEMINI_CONFIG_REQUIRED");
      transport = createRetryingFetch(
        createModelFetch({
          proxyUrl: process.env.HTTPS_PROXY || process.env.https_proxy,
        }),
        { maxRetries: cfg.maxRetries, delayMs: cfg.retryDelayMs },
      );
      opts.judge = new GeminiJudge({
        apiKey: cfg.geminiApiKey,
        model: cfg.geminiModel,
        maxRetries: 0,
        fetchFn: transport.fetch,
      });
    }
    const result = await runCli(opts);
    validatePredictions(result.predictions);
    // Check the actual persisted artifact too, not only an in-memory result.
    const persisted = readFileSync(resolve(opts.outPath), "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    validatePredictions(persisted);
    const report = {
      task: "N1-07",
      mode: opts.modelOff ? "offline" : "gemini",
      artifactValid: true,
      predictions: persisted.length,
      modelCalls: result.calls.length,
      transportAttempts: transport?.metrics.attempts ?? 0,
      transportRetries: transport?.metrics.retries ?? 0,
      callsWithProviderRequestId: result.calls.filter(
        (c) => c.status === "OK" && c.requestId,
      ).length,
      failedCalls: result.calls.filter((c) => c.status !== "OK").length,
      unsure: persisted.filter((p) => p.verdict === "unsure").length,
      applicationEstimatedCostUsd: result.calls.reduce(
        (sum, call) => sum + call.costUsd,
        0,
      ),
      durationMs: Date.now() - started,
      gradingThresholds:
        "NOT_ASSESSED; lecturer eval.mjs compares against hidden labels",
    };
    mkdirSync(dirname(reportPath), { recursive: true });
    writeFileSync(reportPath, JSON.stringify(report, null, 2) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
    console.log(JSON.stringify(report));
    return 0;
  } catch {
    console.error(
      "HELDOUT_RUN_FAILED: check fresh output paths, dataset, explicit provider/key and proxy; raw diagnostics omitted.",
    );
    return 1;
  } finally {
    clearTimeout(watchdog);
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exitCode = await main();
