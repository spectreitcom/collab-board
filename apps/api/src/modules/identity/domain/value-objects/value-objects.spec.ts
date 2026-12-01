import {
  InvalidDisplayNameException,
  InvalidEmailException,
  WeakPasswordException,
} from '../exceptions/identity.exceptions';
import { DisplayName, Email, Password, PasswordHash, SessionId, UserId } from './index';

describe('Email', () => {
  it('normalizes case and whitespace', () => {
    expect(Email.create('  Ada@Example.COM ').value).toBe('ada@example.com');
  });

  it.each(['', 'ada', 'ada@', '@example.com', 'ada@example', 'a b@example.com'])(
    'rejects %j',
    (raw) => {
      expect(() => Email.create(raw)).toThrow(InvalidEmailException);
    },
  );

  it('rejects addresses longer than 254 characters', () => {
    expect(() => Email.create(`${'a'.repeat(250)}@example.com`)).toThrow(InvalidEmailException);
  });
});

describe('DisplayName', () => {
  it('trims surrounding whitespace', () => {
    expect(DisplayName.create('  Ada Lovelace ').value).toBe('Ada Lovelace');
  });

  it.each(['', '   ', 'x'.repeat(65), 'bad\u0007name'])('rejects %j', (raw) => {
    expect(() => DisplayName.create(raw)).toThrow(InvalidDisplayNameException);
  });
});

describe('Password', () => {
  it('enforces the length policy', () => {
    expect(() => Password.create('short')).toThrow(WeakPasswordException);
    expect(() => Password.create('x'.repeat(129))).toThrow(WeakPasswordException);
    expect(Password.create('long enough').value).toBe('long enough');
  });

  it('never serializes secrets', () => {
    expect(JSON.stringify({ p: Password.create('long enough') })).not.toContain('long enough');
    expect(JSON.stringify({ h: PasswordHash.fromHashed('$argon2id$abc') })).not.toContain('argon2');
  });
});

describe('identifiers', () => {
  it('generates and parses UUIDs', () => {
    const id = UserId.generate();
    expect(UserId.parse(id)).toBe(id);
    expect(SessionId.parse('not-a-uuid')).toBeNull();
  });
});
