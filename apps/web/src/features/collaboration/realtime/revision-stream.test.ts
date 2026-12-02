import type { CommittedBoardOperation } from '@board/contracts';
import { describe, expect, it, vi } from 'vitest';

import { RevisionStream } from './revision-stream';

const op = (revision: number) =>
  ({ revision: String(revision), operationId: `op-${revision}` }) as CommittedBoardOperation;

describe('RevisionStream', () => {
  it('applies revisions in order and ignores duplicates', () => {
    const applied: string[] = [];
    const stream = new RevisionStream('3', (o) => applied.push(o.revision), vi.fn());
    stream.receive(op(4));
    stream.receive(op(4));
    stream.receive(op(2));
    stream.receive(op(5));
    expect(applied).toEqual(['4', '5']);
    expect(stream.revision).toBe('5');
  });

  it('buffers out-of-order revisions and reports the gap', () => {
    const applied: string[] = [];
    const onGap = vi.fn();
    const stream = new RevisionStream('0', (o) => applied.push(o.revision), onGap);
    stream.receive(op(3));
    stream.receive(op(2));
    expect(applied).toEqual([]);
    expect(onGap).toHaveBeenLastCalledWith('0');
    expect(stream.waiting).toBe(true);
    // The replay fills the gap; buffered revisions follow.
    stream.receiveAll([op(1), op(2)]);
    expect(applied).toEqual(['1', '2', '3']);
    expect(stream.waiting).toBe(false);
  });

  it('continues after a snapshot', () => {
    const applied: string[] = [];
    const stream = new RevisionStream('0', (o) => applied.push(o.revision), vi.fn());
    stream.receive(op(5));
    stream.receive(op(6));
    stream.reset('5');
    expect(applied).toEqual(['6']);
    expect(stream.revision).toBe('6');
  });
});
