#!/usr/bin/env node
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { CheckConstraint, ModelCallLog, SemanticJudge } from '@leetkob/shared';
import { AnthropicJudge } from './anthropic-judge';
import {
  DEFAULT_GEMINI_CLI_DELAY_MS,
  DEFAULT_GEMINI_CLI_TIMEOUT_MS,
  loadCheckerConfig
} from './config';
import type { CheckerConfig } from './config';
import { GeminiJudge } from './gemini-judge';
import { OpenAiCompatJudge } from './openai-compat-judge';
import { checkSubmission } from './index';

interface DatasetConstraint {
  id: string;
  text: string;
  deduction?: number;
}

export interface CliOptions {
  datasetDir: string;
  outPath: string;
  callsOutPath?: string;
  provider?: 'anthropic' | 'gemini' | 'fitai';
  modelOff: boolean;
  resume?: boolean;
  timeoutMs?: number;
  delayMs?: number;
  judge?: SemanticJudge;
}

export interface PredictionRecord {
  solution: string;
  constraint: string;
  verdict: 'pass' | 'violation' | 'unsure';
  evidence: Array<{ line: number; text: string }>;
}

interface SolutionTask {
  solutionId: string;
  statement: string;
  constraints: CheckConstraint[];
  code: string;
}

export function loadEnvFile(envPath: string): void {
  if (!existsSync(envPath)) return;
  const content = readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (key && val && process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

function loadDefaultEnvFiles(): void {
  const candidates = [
    resolve(__dirname, '../.env'),
    resolve(process.cwd(), 'checker/.env'),
    resolve(process.cwd(), '.env')
  ];
  for (const p of candidates) {
    loadEnvFile(p);
  }
}

function parseProviderFlag(value: string): 'anthropic' | 'gemini' | 'fitai' {
  if (value !== 'anthropic' && value !== 'gemini' && value !== 'fitai') {
    throw new Error(`Unsupported provider: ${value}`);
  }
  return value;
}

export function parseCliArgs(argv: string[]): CliOptions {
  const state: Partial<CliOptions> & { modelOff: boolean } = {
    modelOff: process.env.MODEL_OFF === '1'
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
      case '--out':
      case '-o':
        state.outPath = argv[++i];
        break;
      case '--data':
        state.datasetDir = argv[++i];
        break;
      case '--calls-out':
        state.callsOutPath = argv[++i];
        break;
      case '--provider':
        state.provider = parseProviderFlag(argv[++i]);
        break;
      case '--timeout-ms':
        state.timeoutMs = Number(argv[++i]);
        break;
      case '--delay-ms':
        state.delayMs = Number(argv[++i]);
        break;
      case '--model-off':
        state.modelOff = true;
        break;
      case '--resume':
        state.resume = true;
        break;
      default:
        if (!arg.startsWith('-') && !state.datasetDir) {
          state.datasetDir = arg;
        } else {
          throw new Error(`Unknown or unexpected argument: ${arg}`);
        }
    }
  }

  if (!state.datasetDir || !state.outPath) {
    throw new Error(
      'Usage: leetcob-checker <dataset_dir> --out <predictions.jsonl> [--calls-out <calls.jsonl>] [--provider anthropic|gemini] [--delay-ms <ms>] [--model-off]'
    );
  }

  return state as CliOptions;
}

function resolveTimeoutMs(
  opts: CliOptions,
  cfg: CheckerConfig,
  useGemini: boolean
): number {
  if (opts.timeoutMs !== undefined) return opts.timeoutMs;
  if (process.env.CHECKER_TIMEOUT_MS) return cfg.timeoutMs;
  return useGemini ? DEFAULT_GEMINI_CLI_TIMEOUT_MS : cfg.timeoutMs;
}

function buildJudgeForCli(
  opts: CliOptions,
  cfg: CheckerConfig,
  provider: 'anthropic' | 'gemini' | 'fitai'
): SemanticJudge | undefined {
  if (opts.modelOff) return undefined;
  if (opts.judge) return opts.judge;
  if (provider === 'fitai') {
    return new OpenAiCompatJudge({
      apiKey: cfg.fitaiApiKey,
      baseUrl: cfg.fitaiBaseUrl,
      model: cfg.fitaiModel,
      maxRetries: cfg.maxRetries,
      retryDelayMs: cfg.retryDelayMs
    });
  }
  if (provider === 'gemini') {
    return new GeminiJudge({
      maxRetries: cfg.maxRetries,
      retryDelayMs: cfg.retryDelayMs
    });
  }
  return new AnthropicJudge();
}

function resolveRuntimeJudge(
  opts: CliOptions,
  cfg: CheckerConfig
): { judge: SemanticJudge | undefined; delayMs: number; timeoutMs: number } {
  const explicit = opts.provider ?? (cfg.provider === 'auto' ? undefined : cfg.provider);
  let provider: 'anthropic' | 'gemini' | 'fitai' = 'anthropic';
  if (explicit) {
    provider = explicit;
  } else if (cfg.geminiApiKey && !cfg.anthropicApiKey) {
    provider = 'gemini';
  } else if (cfg.fitaiApiKey && !cfg.anthropicApiKey && !cfg.geminiApiKey) {
    provider = 'fitai';
  }

  const useGemini = provider === 'gemini';
  const judge = buildJudgeForCli(opts, cfg, provider);
  const defaultDelay = useGemini && !opts.modelOff ? DEFAULT_GEMINI_CLI_DELAY_MS : 0;
  const delayMs = opts.delayMs ?? cfg.delayMs ?? defaultDelay;
  const timeoutMs = resolveTimeoutMs(opts, cfg, useGemini);

  return { judge, delayMs, timeoutMs };
}

function collectDatasetTasks(root: string): SolutionTask[] {
  const problemsDir = join(root, 'problems');
  const solutionsDir = join(root, 'solutions');
  if (!existsSync(problemsDir) || !existsSync(solutionsDir)) {
    throw new Error(`Invalid dataset directory: ${root}`);
  }

  const problemIds = readdirSync(problemsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();

  const tasks: SolutionTask[] = [];
  for (const pid of problemIds) {
    const statementPath = join(problemsDir, pid, 'statement.md');
    const constraintsPath = join(problemsDir, pid, 'constraints.json');
    const solProblemDir = join(solutionsDir, pid);

    if (!existsSync(statementPath) || !existsSync(constraintsPath)) {
      throw new Error(`Missing statement.md or constraints.json for problem ${pid}`);
    }
    if (!existsSync(solProblemDir)) continue;

    const statement = readFileSync(statementPath, 'utf8');
    const rawConstraints = JSON.parse(
      readFileSync(constraintsPath, 'utf8')
    ) as DatasetConstraint[];
    const constraints: CheckConstraint[] = rawConstraints.map((c) => ({
      id: c.id,
      code: c.id,
      text: c.text
    }));

    const cppFiles = readdirSync(solProblemDir)
      .filter((f) => f.endsWith('.cpp'))
      .sort();

    for (const file of cppFiles) {
      tasks.push({
        solutionId: `${pid}/${file.replace(/\.cpp$/, '')}`,
        statement,
        constraints,
        code: readFileSync(join(solProblemDir, file), 'utf8')
      });
    }
  }
  return tasks;
}

function readJsonlIfExists<T>(filePath: string | undefined): T[] {
  if (!filePath || !existsSync(filePath)) return [];
  return readFileSync(filePath, 'utf8')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => JSON.parse(l) as T);
}

function flushOutputs(
  outPath: string,
  callsOutPath: string | undefined,
  predictions: PredictionRecord[],
  allCalls: Array<ModelCallLog & { solution: string }>
): void {
  const outFile = resolve(outPath);
  mkdirSync(dirname(outFile), { recursive: true });
  writeFileSync(
    outFile,
    predictions.map((p) => JSON.stringify(p)).join('\n') + '\n',
    'utf8'
  );

  if (callsOutPath) {
    const callsFile = resolve(callsOutPath);
    mkdirSync(dirname(callsFile), { recursive: true });
    writeFileSync(
      callsFile,
      allCalls.map((c) => JSON.stringify(c)).join('\n') + '\n',
      'utf8'
    );
  }
}

interface ResumeState {
  completedSolutions: Set<string>;
  predsBySolution: Map<string, PredictionRecord[]>;
  okCallBySolution: Map<string, ModelCallLog & { solution: string }>;
}

function loadResumeState(opts: CliOptions, tasks: SolutionTask[]): ResumeState {
  const empty: ResumeState = {
    completedSolutions: new Set(),
    predsBySolution: new Map(),
    okCallBySolution: new Map()
  };
  if (!opts.resume) return empty;

  const prevPreds = readJsonlIfExists<PredictionRecord>(resolve(opts.outPath));
  const prevCalls = readJsonlIfExists<ModelCallLog & { solution: string }>(
    opts.callsOutPath ? resolve(opts.callsOutPath) : undefined
  );

  const failedSolutions = new Set<string>();
  for (const c of prevCalls) {
    if (c.status === 'OK') empty.okCallBySolution.set(c.solution, c);
    else failedSolutions.add(c.solution);
  }

  for (const p of prevPreds) {
    const list = empty.predsBySolution.get(p.solution) ?? [];
    list.push(p);
    empty.predsBySolution.set(p.solution, list);
  }

  for (const t of tasks) {
    const preds = empty.predsBySolution.get(t.solutionId);
    const hasAll = preds !== undefined && preds.length === t.constraints.length;
    if (hasAll && !failedSolutions.has(t.solutionId)) {
      empty.completedSolutions.add(t.solutionId);
    }
  }
  return empty;
}

interface RunContext {
  opts: CliOptions;
  judge: SemanticJudge | undefined;
  timeoutMs: number;
  delayMs: number;
  resumeState: ResumeState;
  predictions: PredictionRecord[];
  allCalls: Array<ModelCallLog & { solution: string }>;
}

async function runSingleTask(task: SolutionTask, ctx: RunContext): Promise<void> {
  const isDirectCli = process.env.NODE_ENV !== 'test' && require.main === module;

  if (ctx.resumeState.completedSolutions.has(task.solutionId)) {
    const prevPreds = ctx.resumeState.predsBySolution.get(task.solutionId) ?? [];
    ctx.predictions.push(...prevPreds);
    const prevCall = ctx.resumeState.okCallBySolution.get(task.solutionId);
    if (prevCall) ctx.allCalls.push(prevCall);
    if (isDirectCli) console.log(`${task.solutionId} ... SKIPPED (resumed)`);
    return;
  }

  if (isDirectCli) {
    process.stdout.write(`${task.solutionId} ... `);
  }

  const result = await checkSubmission(
    { statement: task.statement, constraints: task.constraints, code: task.code },
    { modelOff: ctx.opts.modelOff, judge: ctx.judge, timeoutMs: ctx.timeoutMs }
  );

  if (isDirectCli) {
    const callInfo =
      result.calls.length > 0
        ? `${result.calls[0].provider}:${result.calls[0].model} ${result.calls[0].status} (${result.calls[0].ms}ms)`
        : 'HARD_RULE_ONLY';
    console.log(callInfo);
  }

  for (const v of result.verdicts) {
    ctx.predictions.push({
      solution: task.solutionId,
      constraint: v.constraintCode,
      verdict: v.verdict.toLowerCase() as PredictionRecord['verdict'],
      evidence: v.evidence
    });
  }

  for (const call of result.calls) {
    ctx.allCalls.push({ solution: task.solutionId, ...call });
  }

  flushOutputs(ctx.opts.outPath, ctx.opts.callsOutPath, ctx.predictions, ctx.allCalls);

  if (result.calls.length > 0 && ctx.delayMs > 0) {
    await new Promise((r) => setTimeout(r, ctx.delayMs));
  }
}

export async function runCli(opts: CliOptions): Promise<{
  predictions: PredictionRecord[];
  calls: Array<ModelCallLog & { solution: string }>;
}> {
  const root = resolve(opts.datasetDir);
  const cfg = loadCheckerConfig();
  const { judge, delayMs, timeoutMs } = resolveRuntimeJudge(opts, cfg);
  const tasks = collectDatasetTasks(root);
  const resumeState = loadResumeState(opts, tasks);

  const ctx: RunContext = {
    opts,
    judge,
    timeoutMs,
    delayMs,
    resumeState,
    predictions: [],
    allCalls: []
  };

  await tasks.reduce(
    (chain, task) => chain.then(() => runSingleTask(task, ctx)),
    Promise.resolve()
  );

  flushOutputs(opts.outPath, opts.callsOutPath, ctx.predictions, ctx.allCalls);

  return { predictions: ctx.predictions, calls: ctx.allCalls };
}

async function main(): Promise<void> {
  loadDefaultEnvFiles();
  const opts = parseCliArgs(process.argv.slice(2));
  const { predictions, calls } = await runCli(opts);
  const totalCost = calls.reduce((sum, c) => sum + c.costUsd, 0);
  console.log(
    `Wrote ${predictions.length} predictions to ${opts.outPath} (${calls.length} model calls, $${totalCost.toFixed(6)})`
  );
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
