import type { INestApplication } from '@nestjs/common';
import { AUTH_COOKIES, type ErrorResponse } from '@board/contracts';
import request from 'supertest';
import type TestAgent from 'supertest/lib/agent';
import type { App } from 'supertest/types';

export const PASSWORD = 'correct horse battery';

/** A signed-in browser-like client: cookie jar + CSRF header on every state-changing call. */
export interface TestUser {
  id: string;
  email: string;
  /** Session access token (the `board_at` cookie), e.g. for WebSocket handshakes. */
  accessToken: string;
  agent: TestAgent;
  get(path: string): request.Test;
  post(path: string, body?: object): request.Test;
  patch(path: string, body?: object): request.Test;
  put(path: string, body?: object): request.Test;
  delete(path: string): request.Test;
}

let counter = 0;

export async function signUp(app: INestApplication<App>, name = 'user'): Promise<TestUser> {
  const agent = request.agent(app.getHttpServer());
  const { csrfToken } = (await agent.get('/api/v1/auth/csrf').expect(200)).body as {
    csrfToken: string;
  };
  const email = `${name}-${++counter}-${Date.now()}@example.com`;
  const res = await agent
    .post('/api/v1/auth/register')
    .set('x-csrf-token', csrfToken)
    .send({ email, password: PASSWORD, displayName: name })
    .expect(201);
  const id = (res.body as { user: { id: string } }).user.id;
  const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const accessToken =
    cookies
      .find((c) => c.startsWith(`${AUTH_COOKIES.accessToken}=`))
      ?.split(';')[0]
      ?.slice(AUTH_COOKIES.accessToken.length + 1) ?? '';
  const api = (p: string) => `/api/v1${p}`;
  return {
    id,
    email,
    accessToken,
    agent,
    get: (p) => agent.get(api(p)),
    post: (p, body) =>
      agent
        .post(api(p))
        .set('x-csrf-token', csrfToken)
        .send(body ?? {}),
    patch: (p, body) =>
      agent
        .patch(api(p))
        .set('x-csrf-token', csrfToken)
        .send(body ?? {}),
    put: (p, body) =>
      agent
        .put(api(p))
        .set('x-csrf-token', csrfToken)
        .send(body ?? {}),
    delete: (p) => agent.delete(api(p)).set('x-csrf-token', csrfToken),
  };
}

export const errorOf = (res: request.Response) => res.body as ErrorResponse;
export function bodyOf<T>(res: request.Response): T {
  return res.body as T;
}
