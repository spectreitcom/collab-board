import type { CommittedBoardOperation } from '@board/contracts';

/**
 * Applies committed batches strictly in revision order (spec 11 "Reconnection"): duplicates and revisions at or below
 * the applied one are ignored, later ones are buffered and a gap is reported so the missing revisions can be fetched.
 */
export class RevisionStream {
  private applied: bigint;
  private readonly buffer = new Map<bigint, CommittedBoardOperation>();

  constructor(
    revision: string,
    private readonly apply: (operation: CommittedBoardOperation) => void,
    private readonly onGap: (afterRevision: string) => void,
  ) {
    this.applied = BigInt(revision);
  }

  get revision(): string {
    return this.applied.toString();
  }

  /** True while later revisions wait for missing ones. */
  get waiting(): boolean {
    return this.buffer.size > 0;
  }

  receive(operation: CommittedBoardOperation): void {
    const revision = BigInt(operation.revision);
    if (revision <= this.applied) return;
    this.buffer.set(revision, operation);
    this.drain();
    if (this.buffer.size > 0) this.onGap(this.revision);
  }

  /** Replayed batches from the journal (`board:sync:request`). */
  receiveAll(operations: readonly CommittedBoardOperation[]): void {
    for (const operation of operations) {
      const revision = BigInt(operation.revision);
      if (revision > this.applied) this.buffer.set(revision, operation);
    }
    this.drain();
  }

  /** A snapshot replaced the state: continue after its revision. */
  reset(revision: string): void {
    this.applied = BigInt(revision);
    for (const key of [...this.buffer.keys()]) if (key <= this.applied) this.buffer.delete(key);
    this.drain();
  }

  private drain(): void {
    for (;;) {
      const next = this.buffer.get(this.applied + 1n);
      if (!next) return;
      this.buffer.delete(this.applied + 1n);
      this.applied += 1n;
      this.apply(next);
    }
  }
}
