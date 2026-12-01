import { SessionId } from '../../domain';
import { CryptoRefreshTokenCodec } from './crypto-refresh-token.codec';

describe('CryptoRefreshTokenCodec', () => {
  const codec = new CryptoRefreshTokenCodec();

  it('round-trips the session id and hash', () => {
    const sessionId = SessionId.generate();
    const { token, hash } = codec.generate(sessionId);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(token).not.toContain(hash);
    expect(codec.parse(token)).toEqual({ sessionId, hash });
  });

  it('generates unique secrets', () => {
    const id = SessionId.generate();
    expect(codec.generate(id).token).not.toBe(codec.generate(id).token);
  });

  it.each(['', 'no-dot', 'not-a-uuid.secret', `${SessionId.generate()}.short`])(
    'rejects %j',
    (token) => {
      expect(codec.parse(token)).toBeNull();
    },
  );
});
