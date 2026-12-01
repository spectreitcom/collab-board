import { randomUUID } from 'node:crypto';

declare const brand: unique symbol;
export type Brand<T, B extends string> = T & { readonly [brand]: B };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID.test(value);
}

/** Factory for branded UUID identifiers: `generate()` and `parse()` (null for malformed input). */
export function idType<B extends string>() {
  type Id = Brand<string, B>;
  return {
    generate: (): Id => randomUUID() as Id,
    parse: (value: string): Id | null => (isUuid(value) ? (value as Id) : null),
  };
}

/** Users are referenced by every bounded context, so the identifier lives in the shared kernel. */
export type UserId = Brand<string, 'UserId'>;
export const UserId = idType<'UserId'>();
