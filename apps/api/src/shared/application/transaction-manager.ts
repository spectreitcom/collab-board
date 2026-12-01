/**
 * Explicit transaction boundary for use cases (spec section 37: "Keep transaction boundaries explicit").
 * Repositories used inside `run` automatically join the transaction.
 */
export const TRANSACTION_MANAGER = Symbol('TransactionManager');

export interface TransactionManager {
  run<T>(work: () => Promise<T>): Promise<T>;
}
