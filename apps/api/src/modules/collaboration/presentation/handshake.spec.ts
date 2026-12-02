import { handshakeToken, readCookie } from './handshake';

describe('WebSocket handshake', () => {
  it('reads cookies', () => {
    expect(readCookie('a=1; board_at=tok%3D; b=2', 'board_at')).toBe('tok=');
    expect(readCookie('board_atx=1', 'board_at')).toBeNull();
    expect(readCookie(undefined, 'board_at')).toBeNull();
  });

  it('prefers the session cookie and falls back to auth.token', () => {
    expect(handshakeToken({ headers: { cookie: 'board_at=c' }, auth: { token: 't' } })).toBe('c');
    expect(handshakeToken({ headers: {}, auth: { token: 't' } })).toBe('t');
    expect(handshakeToken({ headers: {}, auth: { token: 5 } })).toBeNull();
  });
});
