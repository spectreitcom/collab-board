export class InvariantError extends Error {
  override readonly name = 'InvariantError';
}

/**
 * Asserts a condition that must hold for the program to be correct.
 * Not intended for validating user input — use Zod schemas or domain rules for that.
 */
export function invariant(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new InvariantError(message);
  }
}
