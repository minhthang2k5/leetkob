import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import {
  context,
  propagation,
  ROOT_CONTEXT,
  trace,
  TraceFlags
} from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { core } from '@opentelemetry/sdk-node';
import app from '../../src/app';
import { submit } from '../../src/services/submissions.service';
import { currentTraceparent } from '../../src/utils/trace-context';
import { prisma } from '../../src/utils/prisma';
import { SEED_DATA } from '../../prisma/seed';
import { TEST_TOKENS } from '../helpers/test-tokens';
import { disconnectTestDatabase, resetTestDatabase } from '../helpers/test-db';

// docs/contract/pa5-interfaces.md, 7.1 and 7.2.
const labId = SEED_DATA.labs.ready.id;
const { student } = SEED_DATA.users;
const CODE = 'int main() {}';
const spanContext = {
  traceId: '0af7651916cd43dd8448eb211c80319c',
  spanId: 'b7ad6b7169203331',
  traceFlags: TraceFlags.SAMPLED
};
const TRACEPARENT = `00-${spanContext.traceId}-${spanContext.spanId}-01`;

describe('Trace context of a submission (PA#5, 7.2)', () => {
  beforeEach(async () => {
    context.disable();
    propagation.disable();
    await resetTestDatabase();
  });

  afterAll(async () => {
    context.disable();
    propagation.disable();
    await disconnectTestDatabase();
  });

  it('is null while telemetry is off, and the submission works as before', async () => {
    expect(currentTraceparent()).toBeNull();
    const res = await request(app)
      .post(`/v1/labs/${labId}/submissions`)
      .set('Authorization', `Bearer ${TEST_TOKENS.STUDENT}`)
      .send({ code: CODE });
    expect(res.status).toBe(202);
    expect(res.body).not.toHaveProperty('traceparent');
    expect(
      await prisma.submission.findUniqueOrThrow({ where: { id: res.body.id } })
    ).toMatchObject({ traceparent: null });
  });

  it('stores the active span, and never returns it', async () => {
    context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
    propagation.setGlobalPropagator(new core.W3CTraceContextPropagator());

    const created = await context.with(
      trace.setSpanContext(ROOT_CONTEXT, spanContext),
      () => submit({ id: student.id, name: student.name, role: 'STUDENT' }, labId, CODE)
    );

    expect(created).not.toHaveProperty('traceparent');
    expect(
      await prisma.submission.findUniqueOrThrow({ where: { id: created.id } })
    ).toMatchObject({ traceparent: TRACEPARENT });
  });
});
