/**
 * Explicit transaction boundary for use cases (spec section 37: "Keep transaction boundaries explicit").
 * Repositories used inside `run` automatically join the transaction.
 */
export const TRANSACTION_MANAGER = Symbol('TransactionManager');

export interface TransactionOptions {
  /** Longest the transaction may run before it is rolled back (the Prisma default is 5 s). */
  timeoutMs?: number;
}

export interface TransactionManager {
  /** Options apply to the outermost transaction only; a nested `run` joins the active one. */
  run<T>(work: () => Promise<T>, options?: TransactionOptions): Promise<T>;
  /**
   * Runs `callback` once the active (outermost) transaction has committed — never on rollback — or right away outside a
   * transaction. For side effects that must not be seen before the data (e.g. real-time pushes). Errors are logged.
   */
  afterCommit(callback: () => void | Promise<void>): void;
}
