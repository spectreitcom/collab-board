import { randomUUID } from 'node:crypto';

declare const brand: unique symbol;
type Brand<T, B extends string> = T & { readonly [brand]: B };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isUuid(value: string): boolean {
  return UUID.test(value);
}

export type UserId = Brand<string, 'UserId'>;
export const UserId = {
  generate: (): UserId => randomUUID() as UserId,
  /** Returns null for malformed input (e.g. ids taken from tokens or URLs). */
  parse: (value: string): UserId | null => (isUuid(value) ? (value as UserId) : null),
};

export type SessionId = Brand<string, 'SessionId'>;
export const SessionId = {
  generate: (): SessionId => randomUUID() as SessionId,
  parse: (value: string): SessionId | null => (isUuid(value) ? (value as SessionId) : null),
};
