import { describe, expect, it } from 'vitest';

import { assertNever, clamp, invariant, InvariantError } from './index.js';

describe('clamp', () => {
  it('returns the value when it is within range', () => {
    expect(clamp(5, 0, 10)).toBe(5);
  });

  it('clamps to the bounds', () => {
    expect(clamp(-1, 0, 10)).toBe(0);
    expect(clamp(11, 0, 10)).toBe(10);
  });

  it('rejects an inverted range', () => {
    expect(() => clamp(1, 10, 0)).toThrow(RangeError);
  });
});

describe('invariant', () => {
  it('does nothing when the condition holds', () => {
    expect(() => invariant(true, 'never')).not.toThrow();
  });

  it('throws InvariantError when the condition fails', () => {
    expect(() => invariant(0, 'boom')).toThrow(InvariantError);
  });
});

describe('assertNever', () => {
  it('throws when reached at runtime', () => {
    expect(() => assertNever('x' as never)).toThrow('Unexpected value: "x"');
  });
});
