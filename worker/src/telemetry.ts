/**
 * Loaded by main.ts before anything else, so instrumentation can patch modules when it
 * is registered here (contract pa5-interfaces.md, 7.1).
 *
 * Nothing is registered yet: @opentelemetry/api is a no-op and no data leaves the
 * process. A3 registers the SDK, only when OTEL_EXPORTER_OTLP_ENDPOINT is set.
 */

/** Sends what is still buffered. Called once, when the worker stops. */
export async function shutdownTelemetry(): Promise<void> {}
