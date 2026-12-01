import {
  EmailAlreadyTakenException,
  InvalidCredentialsException,
  InvalidRefreshTokenException,
  RefreshTokenAlreadyRotatedException,
  SessionNotFoundException,
  UserId,
  UserRegistered,
  UserSessionRevoked,
  WeakPasswordException,
} from '../domain';
import {
  ChangePasswordCommand,
  ChangePasswordHandler,
  GetUserSessionsHandler,
  GetUserSessionsQuery,
  LoginUserCommand,
  LoginUserHandler,
  LogoutUserCommand,
  LogoutUserHandler,
  RefreshSessionCommand,
  RefreshSessionHandler,
  RegisterUserCommand,
  RegisterUserHandler,
  RevokeSessionCommand,
  RevokeSessionHandler,
  UpdateUserProfileCommand,
  UpdateUserProfileHandler,
} from './index';
import {
  createIdentityTestContext,
  passthroughTransactions,
  testAuthSettings,
} from './testing/identity.fakes';

const client = { userAgent: 'jest', ipAddress: '127.0.0.1' };

function setup() {
  const ctx = createIdentityTestContext();
  const bus = ctx.events.asEventBus();
  return {
    ...ctx,
    register: new RegisterUserHandler(
      ctx.users,
      ctx.hasher,
      passthroughTransactions,
      ctx.clock,
      ctx.issuer,
      bus,
    ),
    login: new LoginUserHandler(ctx.users, ctx.hasher, ctx.clock, ctx.issuer),
    refresh: new RefreshSessionHandler(
      ctx.sessions,
      ctx.users,
      ctx.codec,
      ctx.revocations,
      testAuthSettings,
      passthroughTransactions,
      ctx.clock,
      ctx.issuer,
      bus,
    ),
    logout: new LogoutUserHandler(ctx.sessions, ctx.codec, ctx.revocations, ctx.clock, bus),
    updateProfile: new UpdateUserProfileHandler(ctx.users, ctx.clock, bus),
    changePassword: new ChangePasswordHandler(
      ctx.users,
      ctx.sessions,
      ctx.hasher,
      ctx.revocations,
      passthroughTransactions,
      ctx.clock,
      bus,
    ),
    revoke: new RevokeSessionHandler(ctx.sessions, ctx.revocations, ctx.clock, bus),
    listSessions: new GetUserSessionsHandler(ctx.sessions, ctx.clock),
  };
}

async function registered(t: ReturnType<typeof setup>, email = 'ada@example.com') {
  return t.register.execute(new RegisterUserCommand(email, 'correct horse', 'Ada', client));
}

describe('RegisterUserHandler', () => {
  it('creates the user, starts a session and publishes UserRegistered', async () => {
    const t = setup();
    const result = await registered(t);

    expect(result.user).toMatchObject({ email: 'ada@example.com', displayName: 'Ada' });
    expect(t.sessions.rows.size).toBe(1);
    expect(result.tokens.refreshToken.startsWith(result.sessionId)).toBe(true);
    expect(t.users.rows.get(result.user.id)?.passwordHash.value).toBe('hashed:correct horse');
    expect(t.events.published.some((e) => e instanceof UserRegistered)).toBe(true);
  });

  it('rejects a duplicate email (case-insensitive)', async () => {
    const t = setup();
    await registered(t);
    await expect(registered(t, 'ADA@example.com')).rejects.toBeInstanceOf(
      EmailAlreadyTakenException,
    );
  });

  it('enforces the password policy', async () => {
    const t = setup();
    await expect(
      t.register.execute(new RegisterUserCommand('ada@example.com', 'short', 'Ada', client)),
    ).rejects.toBeInstanceOf(WeakPasswordException);
  });
});

describe('LoginUserHandler', () => {
  it('signs in with valid credentials', async () => {
    const t = setup();
    await registered(t);
    const result = await t.login.execute(
      new LoginUserCommand('Ada@Example.com', 'correct horse', client),
    );
    expect(result.user.email).toBe('ada@example.com');
    expect(t.sessions.rows.size).toBe(2);
  });

  it('rejects a wrong password with the generic error', async () => {
    const t = setup();
    await registered(t);
    await expect(
      t.login.execute(new LoginUserCommand('ada@example.com', 'wrong password', client)),
    ).rejects.toBeInstanceOf(InvalidCredentialsException);
  });

  it('performs dummy work for unknown or malformed emails', async () => {
    const t = setup();
    await expect(
      t.login.execute(new LoginUserCommand('nobody@example.com', 'whatever', client)),
    ).rejects.toBeInstanceOf(InvalidCredentialsException);
    await expect(
      t.login.execute(new LoginUserCommand('not-an-email', 'x', client)),
    ).rejects.toBeInstanceOf(InvalidCredentialsException);
    expect(t.hasher.dummyVerifications).toBe(1);
  });
});

describe('RefreshSessionHandler', () => {
  it('rotates the refresh token and issues a new access token', async () => {
    const t = setup();
    const first = await registered(t);
    t.clock.advance(60_000);

    const second = await t.refresh.execute(new RefreshSessionCommand(first.tokens.refreshToken));

    expect(second.sessionId).toBe(first.sessionId);
    expect(second.tokens.refreshToken).not.toBe(first.tokens.refreshToken);
  });

  it('reports a concurrent refresh without revoking the session', async () => {
    const t = setup();
    const first = await registered(t);
    const second = await t.refresh.execute(new RefreshSessionCommand(first.tokens.refreshToken));
    t.clock.advance(5_000);

    await expect(
      t.refresh.execute(new RefreshSessionCommand(first.tokens.refreshToken)),
    ).rejects.toBeInstanceOf(RefreshTokenAlreadyRotatedException);
    await expect(
      t.refresh.execute(new RefreshSessionCommand(second.tokens.refreshToken)),
    ).resolves.toBeDefined();
  });

  it('revokes the session when a rotated token is reused later (theft)', async () => {
    const t = setup();
    const first = await registered(t);
    const second = await t.refresh.execute(new RefreshSessionCommand(first.tokens.refreshToken));
    t.clock.advance(testAuthSettings.refreshGraceMs + 1);

    await expect(
      t.refresh.execute(new RefreshSessionCommand(first.tokens.refreshToken)),
    ).rejects.toBeInstanceOf(InvalidRefreshTokenException);
    // The legitimate holder is signed out too, and access tokens are deny-listed.
    await expect(
      t.refresh.execute(new RefreshSessionCommand(second.tokens.refreshToken)),
    ).rejects.toBeInstanceOf(InvalidRefreshTokenException);
    expect(t.revocations.ids.has(first.sessionId)).toBe(true);
    expect(t.events.published.some((e) => e instanceof UserSessionRevoked)).toBe(true);
  });

  it('rejects malformed, unknown and expired tokens', async () => {
    const t = setup();
    const first = await registered(t);
    await expect(t.refresh.execute(new RefreshSessionCommand('garbage'))).rejects.toBeInstanceOf(
      InvalidRefreshTokenException,
    );
    t.clock.advance(testAuthSettings.refreshTokenTtlMs);
    await expect(
      t.refresh.execute(new RefreshSessionCommand(first.tokens.refreshToken)),
    ).rejects.toBeInstanceOf(InvalidRefreshTokenException);
  });
});

describe('LogoutUserHandler', () => {
  it('revokes the current session and deny-lists it', async () => {
    const t = setup();
    const auth = await registered(t);
    await t.logout.execute(new LogoutUserCommand(auth.sessionId, null));

    await expect(
      t.refresh.execute(new RefreshSessionCommand(auth.tokens.refreshToken)),
    ).rejects.toBeInstanceOf(InvalidRefreshTokenException);
    expect(t.revocations.ids.has(auth.sessionId)).toBe(true);
  });

  it('works with only a refresh token and is idempotent', async () => {
    const t = setup();
    const auth = await registered(t);
    await t.logout.execute(new LogoutUserCommand(null, auth.tokens.refreshToken));
    await expect(
      t.logout.execute(new LogoutUserCommand(null, auth.tokens.refreshToken)),
    ).resolves.toBeUndefined();
    await expect(t.logout.execute(new LogoutUserCommand(null, null))).resolves.toBeUndefined();
  });

  it('ignores a refresh token that does not match the named session', async () => {
    const t = setup();
    const auth = await registered(t);
    await t.logout.execute(new LogoutUserCommand(null, `${auth.sessionId}.forged`));
    expect(t.revocations.ids.size).toBe(0);
  });
});

describe('profile and sessions', () => {
  it('updates the display name', async () => {
    const t = setup();
    const auth = await registered(t);
    const view = await t.updateProfile.execute(
      new UpdateUserProfileCommand(UserId.parse(auth.user.id)!, '  Ada L.  '),
    );
    expect(view.displayName).toBe('Ada L.');
  });

  it('changes the password and signs out other sessions only', async () => {
    const t = setup();
    const current = await registered(t);
    const other = await t.login.execute(
      new LoginUserCommand('ada@example.com', 'correct horse', client),
    );
    const userId = UserId.parse(current.user.id)!;

    await t.changePassword.execute(
      new ChangePasswordCommand(
        userId,
        current.sessionId as never,
        'correct horse',
        'battery staple',
      ),
    );

    const active = await t.listSessions.execute(
      new GetUserSessionsQuery(userId, current.sessionId),
    );
    expect(active.map((s) => s.id)).toEqual([current.sessionId]);
    expect(active[0]?.current).toBe(true);
    expect(t.revocations.ids.has(other.sessionId)).toBe(true);
    await expect(
      t.login.execute(new LoginUserCommand('ada@example.com', 'battery staple', client)),
    ).resolves.toBeDefined();
  });

  it('requires the current password to change it', async () => {
    const t = setup();
    const auth = await registered(t);
    await expect(
      t.changePassword.execute(
        new ChangePasswordCommand(
          UserId.parse(auth.user.id)!,
          auth.sessionId as never,
          'nope',
          'battery staple',
        ),
      ),
    ).rejects.toBeInstanceOf(InvalidCredentialsException);
  });

  it("cannot revoke another user's session", async () => {
    const t = setup();
    const ada = await registered(t, 'ada@example.com');
    const bob = await registered(t, 'bob@example.com');

    await expect(
      t.revoke.execute(new RevokeSessionCommand(UserId.parse(bob.user.id)!, ada.sessionId)),
    ).rejects.toBeInstanceOf(SessionNotFoundException);
    await expect(
      t.revoke.execute(new RevokeSessionCommand(UserId.parse(ada.user.id)!, ada.sessionId)),
    ).resolves.toBeUndefined();
    expect(t.revocations.ids.has(ada.sessionId)).toBe(true);
  });
});
