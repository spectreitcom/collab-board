import { startTestApp, type TestApp } from './support/test-app';

/** Retry and failure handling of the outbox processor against PostgreSQL. */
describe('Outbox processor', () => {
  let t: TestApp;
  let attempts = 0;
  let failUntil = Infinity;

  beforeAll(async () => {
    t = await startTestApp();
    /* eslint-disable @typescript-eslint/no-require-imports */
    const { OUTBOX, OUTBOX_HANDLER_REGISTRY, TRANSACTION_MANAGER } =
      require('../src/shared/application') as typeof import('../src/shared/application');
    /* eslint-enable @typescript-eslint/no-require-imports */
    t.app
      .get<import('../src/shared/application').OutboxHandlerRegistry>(OUTBOX_HANDLER_REGISTRY)
      .register({
        name: 'test.flaky',
        eventType: 'test.flaky',
        handle: () => {
          attempts += 1;
          return attempts < failUntil
            ? Promise.reject(new Error(`boom ${attempts}`))
            : Promise.resolve();
        },
      });
    const tx =
      t.app.get<import('../src/shared/application').TransactionManager>(TRANSACTION_MANAGER);
    const outbox = t.app.get<import('../src/shared/application').Outbox>(OUTBOX);
    await tx.run(() =>
      outbox.enqueue([
        { type: 'test.flaky', aggregateType: 'Test', aggregateId: 'agg-1', payload: { n: 1 } },
      ]),
    );
  });

  afterAll(async () => {
    await t?.stop();
  });

  const row = async () =>
    (
      await t.sql(
        `select status, attempts, last_error, next_retry_at > now() from outbox_events where aggregate_id = 'agg-1'`,
      )
    )[0];

  it('schedules a retry with backoff after a failure', async () => {
    await t.drainOutbox();
    expect(await row()).toBe('PENDING\t1\tboom 1\tt');
    // Not due yet: nothing is processed.
    expect(await t.drainOutbox()).toBe(0);
  });

  it('marks the event FAILED after the maximum number of attempts', async () => {
    await t.sql(
      `update outbox_events set attempts = 7, next_retry_at = now() where aggregate_id = 'agg-1'`,
    );
    await t.drainOutbox();
    expect((await row())?.split('\t').slice(0, 2)).toEqual(['FAILED', '8']);
  });

  it('processes the event once the handler succeeds', async () => {
    failUntil = 0;
    await t.sql(
      `update outbox_events set status = 'PENDING', next_retry_at = now() where aggregate_id = 'agg-1'`,
    );
    expect(await t.drainOutbox()).toBe(1);
    expect((await row())?.split('\t')[0]).toBe('PROCESSED');
  });
});
