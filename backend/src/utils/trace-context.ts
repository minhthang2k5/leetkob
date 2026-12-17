import { context, propagation } from '@opentelemetry/api';

/**
 * The W3C `traceparent` of the active span, stored with a submission so the worker can
 * continue the trace (contract pa5-interfaces.md, 7.2). Null when telemetry is off.
 */
export function currentTraceparent(): string | null {
  const carrier: Record<string, string> = {};
  propagation.inject(context.active(), carrier);
  return carrier.traceparent ?? null;
}
