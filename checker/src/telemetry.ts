import { metrics, SpanStatusCode, trace } from '@opentelemetry/api';
import type { Counter, Histogram, MeterProvider } from '@opentelemetry/api';
import type { ModelCallLog } from '@leetkob/shared';

const INSTRUMENTATION_NAME = '@leetkob/checker';

interface CachedInstruments {
  provider: MeterProvider;
  durationHistogram: Histogram;
  costCounter: Counter;
}

let cachedInstruments: CachedInstruments | null = null;

function getTracer() {
  return trace.getTracer(INSTRUMENTATION_NAME);
}

function getModelInstruments(): CachedInstruments {
  const provider = metrics.getMeterProvider();
  if (cachedInstruments?.provider === provider) {
    return cachedInstruments;
  }
  const meter = metrics.getMeter(INSTRUMENTATION_NAME);
  cachedInstruments = {
    provider,
    durationHistogram: meter.createHistogram('leetkob.model.duration', {
      description: 'Duration of a semantic model call in seconds',
      unit: 's'
    }),
    costCounter: meter.createCounter('leetkob.model.cost', {
      description: 'Estimated semantic model spend in USD',
      unit: 'USD'
    })
  };
  return cachedInstruments;
}

/**
 * Wraps AST hard-rule evaluation in the `checker.hard_rules` span
 * (contract pa5-interfaces.md, 7.2).
 */
export function withHardRulesSpan<T>(
  constraintCount: number,
  work: () => Promise<T>
): Promise<T> {
  return getTracer().startActiveSpan(
    'checker.hard_rules',
    { attributes: { 'leetkob.constraints': constraintCount } },
    async (span) => {
      try {
        return await work();
      } catch (err) {
        span.setStatus({
          code: SpanStatusCode.ERROR,
          message: err instanceof Error ? err.constructor.name : typeof err
        });
        throw err;
      } finally {
        span.end();
      }
    }
  );
}

/**
 * Records `leetkob.model.duration` and `leetkob.model.cost` metrics
 * (contract pa5-interfaces.md, 7.3). Never includes submissionId, prompts, or keys.
 */
export function recordModelCallMetrics(call: ModelCallLog): void {
  try {
    const { durationHistogram, costCounter } = getModelInstruments();
    const durationSec = Math.max(0, call.ms) / 1000;
    durationHistogram.record(durationSec, {
      model: call.model,
      status: call.status
    });

    if (Number.isFinite(call.costUsd) && call.costUsd > 0) {
      costCounter.add(call.costUsd, { model: call.model });
    }
  } catch {
    // Telemetry must never alter a grading result.
  }
}

/**
 * Wraps a single provider call in the `model.call` span with allowlisted GenAI/cost
 * attributes and records checker metrics (contract pa5-interfaces.md, 7.2, 7.3, 7.5).
 */
export function withModelCallSpan<T extends { call: ModelCallLog }>(
  work: () => Promise<T>
): Promise<T> {
  return getTracer().startActiveSpan('model.call', async (span) => {
    try {
      const result = await work();
      const { call } = result;
      span.setAttributes({
        'gen_ai.request.model': call.model,
        'gen_ai.usage.input_tokens': call.inputTokens,
        'gen_ai.usage.output_tokens': call.outputTokens,
        'leetkob.cost_usd': call.costUsd,
        'leetkob.call_status': call.status
      });
      if (call.status !== 'OK') {
        span.setStatus({ code: SpanStatusCode.ERROR, message: call.status });
      }
      recordModelCallMetrics(call);
      return result;
    } catch (err) {
      span.setStatus({
        code: SpanStatusCode.ERROR,
        message: err instanceof Error ? err.constructor.name : typeof err
      });
      throw err;
    } finally {
      span.end();
    }
  });
}
