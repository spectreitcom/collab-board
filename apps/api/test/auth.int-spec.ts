import type { ErrorResponse, SessionListResponse, UserProfile } from '@board/contracts';
import request from 'supertest';
import type TestAgent from 'supertest/lib/agent';

import { startTestApp, type TestApp } from './support/test-app';

const PASSWORD = 'correct horse battery';

type Agent = TestAgent;

const errorOf = (res: request.Response) => res.body as ErrorResponse;
const profileOf = (res: request.Response) => res.body as UserProfile;
const sessionsOf = (res: request.Response) => (res.body as SessionListResponse).items;

function cookieMap(res: request.Response): Record<string, string> {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  return Object.fromEntries(
    (raw ?? []).map((cookie) => {
      const [pair = ''] = cookie.split(';');
      const index = pair.indexOf('=');
      return [pair.slice(0, index), cookie];
    }),
  );
}

function cookieValue(setCookie: string | undefined): string {
  return decodeURIComponent((setCookie ?? '').split(';')[0]?.split('=').slice(1).join('=') ?? '');
}

describe('Authentication flow (HTTP + PostgreSQL + Redis)', () => {
  let t: TestApp;
  const server = () => t.app.getHttpServer();

  /** A browser-like client: cookie jar + CSRF token. */
  async function browser(): Promise<{ agent: Agent; csrf: string }> {
    const agent = request.agent(server());
    const res = await agent.get('/api/v1/auth/csrf').expect(200);
    return { agent, csrf: (res.body as { csrfToken: string }).csrfToken };
  }

  let emailCounter = 0;
  async function registeredBrowser(email = `user${++emailCounter}@example.com`) {
    const b = await browser();
    const res = await b.agent
      .post('/api/v1/auth/register')
      .set('x-csrf-token', b.csrf)
      .send({ email, password: PASSWORD, displayName: 'Test User' })
      .expect(201);
    return { ...b, email, res };
  }

  beforeAll(async () => {
    t = await startTestApp();
  });

  afterAll(async () => {
    await t?.stop();
  });

  describe('registration', () => {
    it('creates the account, hashes the password with Argon2id and sets session cookies', async () => {
      const { res, email } = await registeredBrowser('ada@example.com');

      const { user } = res.body as { user: UserProfile };
      expect(Object.keys(res.body as object)).toEqual(['user']);
      expect(user).toMatchObject({ email, displayName: 'Test User' });
      expect(user.id).toMatch(/^[0-9a-f-]{36}$/);
      expect(Object.keys(user).sort()).toEqual(['createdAt', 'displayName', 'email', 'id']);

      const cookies = cookieMap(res);
      for (const name of ['board_at', 'board_rt']) {
        expect(cookies[name]).toMatch(/HttpOnly/);
        expect(cookies[name]).toMatch(/SameSite=Lax/);
        expect(cookies[name]).toMatch(/Path=\//);
      }

      const query = await t.postgres.exec([
        'psql',
        '-U',
        t.postgres.getUsername(),
        '-d',
        t.postgres.getDatabase(),
        '-tAc',
        `select password_hash from users where email='${email}'`,
      ]);
      const row = query.output.trim();
      expect(row).toMatch(/^\$argon2id\$/);
      expect(row).not.toContain(PASSWORD);
    });

    it('rejects requests without a CSRF token', async () => {
      const res = await request(server())
        .post('/api/v1/auth/register')
        .set('Cookie', 'board_csrf=abc')
        .send({ email: 'csrf@example.com', password: PASSWORD, displayName: 'X' })
        .expect(403);
      expect(res.body).toMatchObject({ code: 'FORBIDDEN' });
    });

    it('rejects a foreign Origin', async () => {
      const b = await browser();
      await b.agent
        .post('/api/v1/auth/register')
        .set('x-csrf-token', b.csrf)
        .set('Origin', 'https://evil.example')
        .send({ email: 'origin@example.com', password: PASSWORD, displayName: 'X' })
        .expect(403);
    });

    it('validates input with structured details', async () => {
      const b = await browser();
      const res = await b.agent
        .post('/api/v1/auth/register')
        .set('x-csrf-token', b.csrf)
        .send({ email: 'not-an-email', password: 'short', displayName: '', isAdmin: true })
        .expect(400);
      expect(errorOf(res).code).toBe('VALIDATION_FAILED');
      const messages = (errorOf(res).details ?? []).map((d) => d.message).join(' ');
      expect(messages).toMatch(/email/);
      expect(messages).toMatch(/password/);
      expect(messages).toMatch(/isAdmin should not exist/);
    });

    it('rejects a duplicate email case-insensitively', async () => {
      await registeredBrowser('dup@example.com');
      const b = await browser();
      const res = await b.agent
        .post('/api/v1/auth/register')
        .set('x-csrf-token', b.csrf)
        .send({ email: 'DUP@example.com', password: PASSWORD, displayName: 'X' })
        .expect(409);
      expect(res.body).toMatchObject({ code: 'CONFLICT', reason: 'EMAIL_ALREADY_TAKEN' });
    });

    it('maps a concurrent duplicate registration to 409 via the unique index', async () => {
      const [a, b] = await Promise.all([browser(), browser()]);
      const body = { email: 'race@example.com', password: PASSWORD, displayName: 'Race' };
      const statuses = await Promise.all([
        a.agent.post('/api/v1/auth/register').set('x-csrf-token', a.csrf).send(body),
        b.agent.post('/api/v1/auth/register').set('x-csrf-token', b.csrf).send(body),
      ]).then((responses) => responses.map((r) => r.status).sort());
      expect(statuses).toEqual([201, 409]);
    });
  });

  describe('login and current user', () => {
    it('requires authentication for /users/me', async () => {
      const res = await request(server()).get('/api/v1/users/me').expect(401);
      expect(errorOf(res).code).toBe('UNAUTHENTICATED');
    });

    it('logs in and returns the profile', async () => {
      const { email } = await registeredBrowser();
      const b = await browser();
      await b.agent
        .post('/api/v1/auth/login')
        .set('x-csrf-token', b.csrf)
        .send({ email: email.toUpperCase(), password: PASSWORD })
        .expect(200);
      const me = await b.agent.get('/api/v1/users/me').expect(200);
      expect(profileOf(me).email).toBe(email);
    });

    it('returns the same generic error for a wrong password and an unknown email', async () => {
      const { email } = await registeredBrowser();
      const b = await browser();
      const wrong = await b.agent
        .post('/api/v1/auth/login')
        .set('x-csrf-token', b.csrf)
        .send({ email, password: 'wrong password' })
        .expect(401);
      const unknown = await b.agent
        .post('/api/v1/auth/login')
        .set('x-csrf-token', b.csrf)
        .send({ email: 'nobody@example.com', password: 'wrong password' })
        .expect(401);
      expect(wrong.body).toMatchObject({ reason: 'INVALID_CREDENTIALS' });
      expect(errorOf(unknown).message).toBe(errorOf(wrong).message);
    });

    it('accepts a Bearer token without cookies and exempts it from CSRF', async () => {
      const { res } = await registeredBrowser();
      const accessToken = cookieValue(cookieMap(res).board_at);
      await request(server())
        .patch('/api/v1/users/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ displayName: 'Via Bearer' })
        .expect(200)
        .expect((r) => expect(profileOf(r).displayName).toBe('Via Bearer'));
    });
  });

  describe('refresh token rotation', () => {
    it('rotates the refresh token and keeps the session usable', async () => {
      const b = await registeredBrowser();
      const before = cookieValue(cookieMap(b.res).board_rt);
      const res = await b.agent
        .post('/api/v1/auth/refresh')
        .set('x-csrf-token', b.csrf)
        .expect(200);
      const after = cookieValue(cookieMap(res).board_rt);
      expect(after).not.toBe(before);
      await b.agent.get('/api/v1/users/me').expect(200);
    });

    it('treats an immediate replay of the previous token as a concurrent refresh', async () => {
      const b = await registeredBrowser();
      const original = cookieValue(cookieMap(b.res).board_rt);
      await b.agent.post('/api/v1/auth/refresh').set('x-csrf-token', b.csrf).expect(200);

      const replay = await request(server())
        .post('/api/v1/auth/refresh')
        .set('Cookie', [`board_rt=${encodeURIComponent(original)}`, `board_csrf=${b.csrf}`])
        .set('x-csrf-token', b.csrf)
        .expect(401);
      expect(errorOf(replay).reason).toBe('REFRESH_TOKEN_ROTATED');
      await b.agent.get('/api/v1/users/me').expect(200);
    });

    it('revokes the session and its access tokens when an old token is reused', async () => {
      const b = await registeredBrowser();
      const stolen = cookieValue(cookieMap(b.res).board_rt);
      await b.agent.post('/api/v1/auth/refresh').set('x-csrf-token', b.csrf).expect(200);
      await b.agent.post('/api/v1/auth/refresh').set('x-csrf-token', b.csrf).expect(200);

      const attacker = await request(server())
        .post('/api/v1/auth/refresh')
        .set('Cookie', [`board_rt=${encodeURIComponent(stolen)}`, `board_csrf=${b.csrf}`])
        .set('x-csrf-token', b.csrf)
        .expect(401);
      expect(errorOf(attacker).reason).toBe('INVALID_REFRESH_TOKEN');

      // The legitimate client is signed out immediately (Redis deny-list), not when its JWT expires.
      await b.agent.get('/api/v1/users/me').expect(401);
      await b.agent.post('/api/v1/auth/refresh').set('x-csrf-token', b.csrf).expect(401);
    });
  });

  describe('logout and sessions', () => {
    it('logs out, clears cookies and invalidates the refresh token', async () => {
      const b = await registeredBrowser();
      const refreshToken = cookieValue(cookieMap(b.res).board_rt);
      const res = await b.agent.post('/api/v1/auth/logout').set('x-csrf-token', b.csrf).expect(204);
      expect(cookieMap(res).board_at).toMatch(/Expires=Thu, 01 Jan 1970/);

      await b.agent.get('/api/v1/users/me').expect(401);
      await request(server())
        .post('/api/v1/auth/refresh')
        .set('Cookie', [`board_rt=${encodeURIComponent(refreshToken)}`, `board_csrf=${b.csrf}`])
        .set('x-csrf-token', b.csrf)
        .expect(401);
    });

    it('lists sessions and signs out other sessions on password change', async () => {
      const first = await registeredBrowser();
      const second = await browser();
      await second.agent
        .post('/api/v1/auth/login')
        .set('x-csrf-token', second.csrf)
        .send({ email: first.email, password: PASSWORD })
        .expect(200);

      const list = await first.agent.get('/api/v1/users/me/sessions').expect(200);
      expect(sessionsOf(list)).toHaveLength(2);
      expect(sessionsOf(list).filter((s) => s.current)).toHaveLength(1);

      await first.agent
        .post('/api/v1/users/me/password')
        .set('x-csrf-token', first.csrf)
        .send({ currentPassword: PASSWORD, newPassword: 'a brand new passphrase' })
        .expect(204);

      await second.agent.get('/api/v1/users/me').expect(401);
      await first.agent.get('/api/v1/users/me').expect(200);
      const after = await first.agent.get('/api/v1/users/me/sessions').expect(200);
      expect(sessionsOf(after)).toHaveLength(1);
    });

    it("returns 404 when revoking another user's session", async () => {
      const ada = await registeredBrowser();
      const bob = await registeredBrowser();
      const adaSessions = await ada.agent.get('/api/v1/users/me/sessions').expect(200);
      const adaSessionId = sessionsOf(adaSessions)[0]!.id;

      await bob.agent
        .delete(`/api/v1/users/me/sessions/${adaSessionId}`)
        .set('x-csrf-token', bob.csrf)
        .expect(404);
      await ada.agent.get('/api/v1/users/me').expect(200);

      await ada.agent
        .delete(`/api/v1/users/me/sessions/${adaSessionId}`)
        .set('x-csrf-token', ada.csrf)
        .expect(204);
      await ada.agent.get('/api/v1/users/me').expect(401);
    });
  });
});
