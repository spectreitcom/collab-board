import request from 'supertest';

import { startTestApp, type TestApp } from './support/test-app';

describe('Rate limiting (Redis-backed)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await startTestApp({ AUTH_RATE_LIMIT_PER_MINUTE: '3', RATE_LIMIT_PER_MINUTE: '1000' });
  });

  afterAll(async () => {
    await t?.stop();
  });

  it('limits credential endpoints per IP and reports RATE_LIMITED', async () => {
    const agent = request.agent(t.app.getHttpServer());
    const { csrfToken } = (await agent.get('/api/v1/auth/csrf').expect(200)).body as {
      csrfToken: string;
    };
    const attempt = () =>
      agent
        .post('/api/v1/auth/login')
        .set('x-csrf-token', csrfToken)
        .send({ email: 'nobody@example.com', password: 'whatever' });

    for (let i = 0; i < 3; i++) await attempt().expect(401);
    const limited = await attempt().expect(429);
    expect(limited.body).toMatchObject({ code: 'RATE_LIMITED' });
    expect(limited.headers['retry-after-auth']).toBeDefined();
  });

  it('does not apply the strict limit to other endpoints', async () => {
    for (let i = 0; i < 5; i++)
      await request(t.app.getHttpServer()).get('/api/v1/auth/csrf').expect(200);
  });
});
