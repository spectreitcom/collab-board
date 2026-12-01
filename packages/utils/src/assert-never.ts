/**
 * Compile-time exhaustiveness check for discriminated unions.
 * Throws if reached at runtime, which means an unhandled variant slipped through.
 */
export function assertNever(value: never, message = 'Unexpected value'): never {
  throw new Error(`${message}: ${JSON.stringify(value)}`);
}
