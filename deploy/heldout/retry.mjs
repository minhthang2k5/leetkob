const aborted = () =>
  Object.assign(new Error("MODEL_REQUEST_ABORTED"), { name: "AbortError" });

export function abortableDelay(ms, signal) {
  if (signal?.aborted) return Promise.reject(aborted());
  return new Promise((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
      reject(aborted());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", stop);
      resolve();
    }, ms);
    signal?.addEventListener("abort", stop, { once: true });
    if (signal?.aborted) stop();
  });
}

function retryWait(response, attempt, delayMs, maxDelayMs, now) {
  const header = response.headers.get("retry-after");
  let requested = delayMs * 2 ** attempt;
  if (header !== null) {
    const seconds = Number(header);
    const date = Date.parse(header);
    if (Number.isFinite(seconds) && seconds >= 0) requested = seconds * 1000;
    else if (Number.isFinite(date)) requested = Math.max(0, date - now());
  }
  return Math.min(maxDelayMs, requested);
}

/** One retry owner for held-out only. Adapter retries must be disabled. */
export function createRetryingFetch(
  fetchFn,
  {
    maxRetries = 3,
    delayMs = 15000,
    maxDelayMs = 30000,
    sleep = abortableDelay,
    now = Date.now,
  } = {},
) {
  if (
    !Number.isInteger(maxRetries) ||
    maxRetries < 0 ||
    maxRetries > 5 ||
    ![delayMs, maxDelayMs].every(
      (value) => Number.isFinite(value) && value >= 0,
    )
  )
    throw new Error("INVALID_RETRY_CONFIG");
  const metrics = { attempts: 0, retries: 0 };
  async function attempt(input, init, index) {
    if (init.signal?.aborted) throw aborted();
    metrics.attempts++;
    const response = await fetchFn(input, init);
    const transient =
      response.status === 429 ||
      (response.status >= 500 && response.status <= 599);
    if (!transient || index >= maxRetries) return response;
    // Drain/cancel retry response; its untrusted body is neither logged nor retained.
    await response.body?.cancel();
    await sleep(
      retryWait(response, index, delayMs, maxDelayMs, now),
      init.signal,
    );
    metrics.retries++;
    return attempt(input, init, index + 1);
  }
  const fetch = (input, init = {}) => attempt(input, init, 0);
  return { fetch, metrics };
}
