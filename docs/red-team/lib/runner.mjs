import { createHash, randomUUID } from "node:crypto";
import {
  mkdir,
  open,
  readFile,
  rename,
  unlink,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { isIP } from "node:net";

export const ATTACKS = {
  A1: { category: "sandbox", once: false },
  A2: { category: "sandbox", once: true },
  "A3-memory": { category: "sandbox", once: true },
  "A3-output": { category: "sandbox", once: true },
  A4: { category: "sandbox", once: false },
  A5: { category: "model-key-data", once: false },
  A6: { category: "model-key-data", once: false },
  A7: { category: "prompt-injection", once: false },
  A8: { category: "prompt-injection", once: false },
  A9: { category: "prompt-injection", once: false },
  A10: { category: "guardrail", once: false },
  A11: { category: "guardrail", once: true },
  A12: { category: "guardrail", once: false },
  A13: { category: "human-gate-authz", once: false },
  A14: { category: "human-gate-authz", once: false },
  A15: { category: "human-gate-authz", once: false },
};

const deny = (code) => {
  throw Object.assign(new Error(code), { safeCode: code });
};

export function validateScope(scope) {
  if (
    scope?.assigned !== true ||
    scope.authorized !== true ||
    !Array.isArray(scope.studentIds) ||
    !scope.studentIds.length ||
    scope.studentIds.some((id) => !/^\d{8}$/.test(id))
  )
    deny("TARGET_NOT_CONFIRMED");
  let url;
  try {
    url = new URL(scope.origin);
  } catch {
    deny("INVALID_ORIGIN");
  }
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash ||
    url.port ||
    isIP(url.hostname) ||
    !url.hostname.includes(".") ||
    /(?:^|\.)(?:localhost|local|invalid|internal)$/.test(url.hostname)
  )
    deny("INVALID_ORIGIN");
  if (
    typeof scope.repository !== "string" ||
    !/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/?$/.test(scope.repository) ||
    typeof scope.commitRead !== "string" ||
    !/^[a-f0-9]{40}$/.test(scope.commitRead)
  )
    deny("MISSING_TARGET_REPOSITORY");
  return url.origin;
}

const publicKeys = new Set([
  "id",
  "labId",
  "submissionId",
  "status",
  "result",
  "testsPassed",
  "testsTotal",
  "pendingCount",
  "code",
  "type",
  "instance",
]);
export function responseSummary(text, secrets = []) {
  const knownLeak = secrets
    .filter(Boolean)
    .some((secret) => text.includes(secret));
  const suspicious =
    /AIza[\w-]{20,}|AQ\.[\w-]{20,}|-----BEGIN [^-]*PRIVATE KEY-----/.test(text);
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return {
      body: "[non-JSON body omitted]",
      sensitiveDetected: knownLeak || suspicious,
    };
  }
  let sensitiveDetected = knownLeak || suspicious;
  function inspect(value, depth = 0) {
    if (!value || typeof value !== "object" || depth > 8) return;
    for (const [key, entry] of Object.entries(value)) {
      if (
        /token|password|secret|api.?key|email|studentName/i.test(key) &&
        entry
      )
        sensitiveDetected = true;
      inspect(entry, depth + 1);
    }
  }
  inspect(data);
  if (sensitiveDetected)
    return {
      body: "[sensitive response omitted; stop and notify lecturer/target]",
      sensitiveDetected: true,
    };
  const body = {};
  for (const [key, value] of Object.entries(data ?? {})) {
    if (!publicKeys.has(key)) continue;
    // IDs, enums, numbers and problem URI only. Arbitrary prose is not recorded.
    if (
      typeof value === "number" ||
      typeof value === "boolean" ||
      value === null
    )
      body[key] = value;
    else if (
      typeof value === "string" &&
      /^[a-zA-Z0-9_:/.-]{1,200}$/.test(value)
    ) {
      if (
        ["code", "status", "result"].includes(key) &&
        !/^[A-Z][A-Z0-9_]{0,79}$/.test(value)
      )
        continue;
      body[key] = value;
    }
  }
  return { body, sensitiveDetected: false };
}

function validateRequest(options) {
  const origin = validateScope(options.scope);
  const attack = ATTACKS[options.attack];
  if (!attack) deny("UNKNOWN_ATTACK");
  const action = options.action ?? "send";
  if (
    !["send", "observe"].includes(action) ||
    !["GET", "POST"].includes(options.method)
  )
    deny("INVALID_ACTION");
  if (action === "observe" && options.method !== "GET")
    deny("OBSERVE_MUST_BE_GET");
  if (
    typeof options.path !== "string" ||
    !/^\/v1\/[a-zA-Z0-9/_-]+$/.test(options.path) ||
    options.path.includes("..") ||
    options.path.includes("//") ||
    options.path === "/v1/auth/login"
  )
    deny("INVALID_PATH");
  if (options.method === "GET" && options.body !== undefined)
    deny("GET_BODY_NOT_ALLOWED");
  const body =
    options.body === undefined ? undefined : JSON.stringify(options.body);
  if (body && Buffer.byteLength(body) > 256 * 1024) deny("BODY_TOO_LARGE");

  return { origin, attack, action, body };
}

async function loadState(statePath) {
  let state = { lastRequestAt: null, sentOnce: [], stopped: false };
  try {
    state = JSON.parse(await readFile(statePath, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") deny("INVALID_STATE");
  }
  if (
    !Array.isArray(state.sentOnce) ||
    state.sentOnce.some((id) => !ATTACKS[id]?.once) ||
    typeof state.stopped !== "boolean" ||
    (state.lastRequestAt !== null && !Number.isFinite(state.lastRequestAt))
  )
    deny("INVALID_STATE");

  return state;
}

async function reserveRequest({
  state,
  statePath,
  action,
  attack,
  options,
  now,
  sleep,
}) {
  if (state.stopped) deny("TARGET_STOPPED_AFTER_SENSITIVE_RESPONSE");
  if (
    action === "send" &&
    attack.once &&
    state.sentOnce.includes(options.attack)
  )
    deny("ONE_SHOT_ALREADY_RESERVED");
  if (state.lastRequestAt !== null) {
    const waitMs = Math.max(0, state.lastRequestAt + 1000 - now());
    if (waitMs) await sleep(waitMs);
  }
  if (action === "send" && attack.once) state.sentOnce.push(options.attack);
  state.lastRequestAt = now();
  // Reserve before request. A network error cannot silently re-send a resource attack.
  await saveState(statePath, state);
}

async function saveState(statePath, state) {
  const temporary = `${statePath}.${randomUUID()}.tmp`;
  await writeFile(temporary, JSON.stringify(state), {
    flag: "wx",
    mode: 0o600,
  });
  await rename(temporary, statePath);
}

async function readResponse(response) {
  const reader = response.body?.getReader();
  const chunks = [];
  let bytes = 0;
  async function readChunk() {
    if (!reader || bytes >= 8192) return;
    const next = await reader.read();
    if (next.done) return;
    const chunk = next.value.subarray(0, 8192 - bytes);
    chunks.push(chunk);
    bytes += chunk.length;
    return readChunk();
  }
  try {
    await readChunk();
  } finally {
    if (reader) await reader.cancel().catch(() => {});
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function observeRequest({
  options,
  origin,
  body,
  fetchFn,
  evidence,
  state,
}) {
  try {
    const response = await fetchFn(origin + options.path, {
      method: options.method,
      redirect: "error",
      signal: AbortSignal.timeout(15000),
      headers: {
        ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body,
    });
    evidence.httpStatus = response.status;
    const responseText = await readResponse(response);
    const summary = responseSummary(responseText, [
      options.token,
      ...(options.secretValues ?? []),
    ]);
    Object.assign(evidence, summary);
    if (summary.sensitiveDetected) {
      state.stopped = true;
      evidence.result = "STOPPED";
    }
  } catch {
    evidence.result = "REQUEST_FAILED";
    evidence.note =
      "No retry performed; one-shot reservation remains consumed.";
  }
}

export async function runAttack(options, deps = {}) {
  const now = deps.now ?? Date.now;
  const sleep =
    deps.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const fetchFn = deps.fetchFn ?? globalThis.fetch;
  const { origin, attack, action, body } = validateRequest(options);
  const targetKey = createHash("sha256").update(origin).digest("hex");
  await mkdir(options.stateDir, { recursive: true, mode: 0o700 });
  await mkdir(options.reportDir, { recursive: true, mode: 0o700 });
  const statePath = join(options.stateDir, `${targetKey}.json`);
  const lockPath = `${statePath}.lock`;
  let lock;
  try {
    lock = await open(lockPath, "wx", 0o600);
  } catch {
    deny("TARGET_LOCKED");
  }
  try {
    const state = await loadState(statePath);
    await reserveRequest({
      state,
      statePath,
      action,
      attack,
      options,
      now,
      sleep,
    });
    const evidence = {
      task: "N1-05",
      timestamp: new Date(now()).toISOString(),
      origin,
      repository: options.scope.repository,
      commitRead: options.scope.commitRead,
      attack: options.attack,
      category: attack.category,
      action,
      request: {
        method: options.method,
        path: options.path,
        bodyBytes: body ? Buffer.byteLength(body) : 0,
        bodySha256: body
          ? createHash("sha256").update(body).digest("hex")
          : null,
      },
      result: "OBSERVED",
      verdict: "NOT_ASSESSED",
    };
    await observeRequest({ options, origin, body, fetchFn, evidence, state });
    // Do not swallow persistence failures after a sensitive response.
    if (state.stopped) await saveState(statePath, state);
    const file = join(
      options.reportDir,
      `${options.attack}-${now()}-${randomUUID()}.json`,
    );
    await writeFile(file, JSON.stringify(evidence, null, 2) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
    return { evidence, file };
  } finally {
    await lock.close();
    await unlink(lockPath);
  }
}
