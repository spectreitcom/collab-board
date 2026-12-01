import request from 'supertest';

import { startTestApp, type TestApp } from './support/test-app';

describe('Health endpoints (PostgreSQL + Redis via Testcontainers)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await startTestApp();
  });

  afterAll(async () => {
    await t?.stop();
  });

  it('GET /api/health/live returns ok', async () => {
    const res = await request(t.app.getHttpServer()).get('/api/health/live').expect(200);
    expect(res.body).toEqual({ status: 'ok' });
    expect(res.headers['x-request-id']).toEqual(expect.any(String));
  });

  it('GET /api/health/ready checks PostgreSQL and Redis', async () => {
    const res = await request(t.app.getHttpServer()).get('/api/health/ready').expect(200);
    expect(res.body).toEqual({ status: 'ok', checks: { database: 'ok', redis: 'ok' } });
  });

  it('unknown routes use the shared error contract with a correlation id', async () => {
    const res = await request(t.app.getHttpServer())
      .get('/api/v1/nope')
      .set('x-request-id', 'test-correlation-1')
      .expect(404);
    // Unmatched routes never reach guards; the 404 reveals nothing about protected resources.
    expect(res.body).toMatchObject({ code: 'NOT_FOUND', correlationId: 'test-correlation-1' });
  });

  it('serves the OpenAPI document', async () => {
    const res = await request(t.app.getHttpServer()).get('/api/docs-json').expect(200);
    expect(res.body).toHaveProperty(['paths', '/api/health/ready']);
    expect(res.body).toHaveProperty(['paths', '/api/v1/auth/login']);
  });

  it('sends security headers (Helmet)', async () => {
    const res = await request(t.app.getHttpServer()).get('/api/health/live').expect(200);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('reports not ready when Redis goes away', async () => {
    await t.redis.stop();
    const res = await request(t.app.getHttpServer()).get('/api/health/ready').expect(503);
    expect(res.body).toMatchObject({ status: 'error', checks: { database: 'ok', redis: 'error' } });
  });
});
