import type { ModelCallLog, SemanticJudge, SemanticRequest } from '@leetkob/shared';
import {
  buildAnonymizedPrompt,
  isAbortTimeoutError,
  parseJsonResponseText,
  SYSTEM_PROMPT
} from './prompt';
import { activeSpanIds, emitOtlpLog, logContext } from './otlp-log';

export const DEFAULT_FITAI_BASE_URL = 'https://api-fit.hcmus.edu.vn/v1';
export const DEFAULT_FITAI_MODEL = 'Qwen-27B';
const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_OUTPUT_TOKENS = 4096;

const OPENAI_RESPONSE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    verdicts: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          constraintCode: { type: 'string' },
          verdict: { type: 'string', enum: ['PASS', 'VIOLATION', 'UNSURE'] },
          evidence: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                line: { type: 'integer' },
                text: { type: 'string' }
              },
              required: ['line', 'text']
            }
          },
          reason: { type: ['string', 'null'] }
        },
        required: ['constraintCode', 'verdict', 'evidence', 'reason']
      }
    }
  },
  required: ['verdicts']
};

interface OpenAiCompatPricing {
  inputPerMillionUsd: number;
  outputPerMillionUsd: number;
}

const DEFAULT_FITAI_PRICING: OpenAiCompatPricing = {
  inputPerMillionUsd: 0.2,
  outputPerMillionUsd: 0.6
};

export interface OpenAiCompatApiResponse {
  id?: string;
  choices?: Array<{
    message?: {
      content?: string | null;
    };
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    cost?: number;
  };
}

export type OpenAiCompatFetchLike = typeof fetch;

export interface OpenAiCompatJudgeOptions {
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  providerName?: string;
  maxOutputTokens?: number;
  maxRetries?: number;
  retryDelayMs?: number;
  fetchFn?: OpenAiCompatFetchLike;
}

export function calculateFitAiCostUsd(
  inputTokens: number,
  outputTokens: number,
  reportedCost?: number
): number {
  if (
    typeof reportedCost === 'number' &&
    Number.isFinite(reportedCost) &&
    reportedCost >= 0
  ) {
    return Number(reportedCost.toFixed(8));
  }
  const cost =
    (inputTokens / 1_000_000) * DEFAULT_FITAI_PRICING.inputPerMillionUsd +
    (outputTokens / 1_000_000) * DEFAULT_FITAI_PRICING.outputPerMillionUsd;
  return Number(cost.toFixed(8));
}

/**
 * OpenAI-compatible Chat Completions REST adapter (zero extra dependencies).
 * Configured by default for FIT-AI (`https://api-fit.hcmus.edu.vn/v1`, `Qwen-27B`).
 */
export class OpenAiCompatJudge implements SemanticJudge {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  readonly model: string;
  private readonly providerName: string;
  private readonly maxOutputTokens: number;
  private readonly maxRetries: number;
  private readonly retryDelayMs: number;
  private readonly fetchFn: OpenAiCompatFetchLike;

  constructor(opts: OpenAiCompatJudgeOptions = {}) {
    const apiKey = opts.apiKey ?? process.env.FITAI_API_KEY;
    if (!apiKey) {
      throw new Error('FITAI_API_KEY is required when using OpenAiCompatJudge');
    }
    this.apiKey = apiKey;
    this.baseUrl = (
      opts.baseUrl ??
      process.env.FITAI_BASE_URL ??
      DEFAULT_FITAI_BASE_URL
    ).replace(/\/+$/, '');
    this.model = opts.model ?? process.env.FITAI_MODEL ?? DEFAULT_FITAI_MODEL;
    this.providerName = opts.providerName ?? 'fitai';
    this.maxOutputTokens = opts.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS;
    this.maxRetries = opts.maxRetries ?? 0;
    this.retryDelayMs = opts.retryDelayMs ?? 10_000;
    this.fetchFn = opts.fetchFn ?? globalThis.fetch;
  }

  private async fetchWithRetry(
    url: string,
    body: string,
    signal: AbortSignal,
    attempt: number
  ): Promise<Response> {
    const res = await this.fetchFn(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`
      },
      signal,
      body
    });

    if (res.status !== 429 || attempt >= this.maxRetries) {
      if (!res.ok && process.env.NODE_ENV !== 'test') {
        const { traceId, spanId } = activeSpanIds();
        const record = {
          time: new Date().toISOString(),
          level: 'warn',
          service: 'worker',
          msg: 'model.http_error',
          provider: this.providerName,
          status: res.status,
          ...logContext(),
          ...(traceId ? { traceId } : {})
        };
        console.error(JSON.stringify(record));
        emitOtlpLog({ ...record, ...(spanId ? { spanId } : {}) });
      }
      return res;
    }

    const retryAfterSec = Number(res.headers.get('retry-after') ?? '0');
    const waitMs =
      retryAfterSec > 0 ? retryAfterSec * 1000 : this.retryDelayMs * (attempt + 1);
    if (process.env.NODE_ENV !== 'test') {
      const { traceId, spanId } = activeSpanIds();
      const record = {
        time: new Date().toISOString(),
        level: 'warn',
        service: 'worker',
        msg: 'model.rate_limit_retry',
        provider: this.providerName,
        status: 429,
        waitSec: Math.round(waitMs / 1000),
        attempt: attempt + 1,
        maxRetries: this.maxRetries,
        ...logContext(),
        ...(traceId ? { traceId } : {})
      };
      console.error(JSON.stringify(record));
      emitOtlpLog({ ...record, ...(spanId ? { spanId } : {}) });
    }
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    return this.fetchWithRetry(url, body, signal, attempt + 1);
  }

  async judge(
    req: SemanticRequest,
    opts: { timeoutMs: number }
  ): Promise<{ raw: unknown; call: ModelCallLog }> {
    const start = Date.now();
    const prompt = buildAnonymizedPrompt(req);
    const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    const url = `${this.baseUrl}/chat/completions`;
    const body = JSON.stringify({
      model: this.model,
      temperature: 0,
      max_tokens: this.maxOutputTokens,
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: 'verdicts_response',
          strict: true,
          schema: OPENAI_RESPONSE_SCHEMA
        }
      },
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: prompt }
      ]
    });

    try {
      const res = await this.fetchWithRetry(url, body, controller.signal, 0);

      if (!res.ok) {
        return {
          raw: null,
          call: {
            provider: this.providerName,
            model: this.model,
            requestId: res.headers.get('x-request-id') ?? null,
            inputTokens: 0,
            outputTokens: 0,
            ms: Date.now() - start,
            costUsd: 0,
            status: 'API_ERROR',
            prompt
          }
        };
      }

      const data = (await res.json()) as OpenAiCompatApiResponse;
      const inputTokens = data.usage?.prompt_tokens ?? 0;
      const outputTokens = data.usage?.completion_tokens ?? 0;
      const requestId = data.id ?? res.headers.get('x-request-id') ?? null;
      const text = data.choices?.[0]?.message?.content ?? '';

      return {
        raw: parseJsonResponseText(text),
        call: {
          provider: this.providerName,
          model: this.model,
          requestId,
          inputTokens,
          outputTokens,
          ms: Date.now() - start,
          costUsd: calculateFitAiCostUsd(inputTokens, outputTokens, data.usage?.cost),
          status: 'OK',
          prompt
        }
      };
    } catch (err) {
      return {
        raw: null,
        call: {
          provider: this.providerName,
          model: this.model,
          requestId: null,
          inputTokens: 0,
          outputTokens: 0,
          ms: Date.now() - start,
          costUsd: 0,
          status: isAbortTimeoutError(err, controller) ? 'TIMEOUT' : 'API_ERROR',
          prompt
        }
      };
    } finally {
      clearTimeout(timer);
    }
  }
}
