import { describe, expect, it } from 'vitest';

import { editingLabel, type InteractionState } from './tool-store';

describe('editingLabel', () => {
  it('returns a stable value for the same interaction (safe as a store selector)', () => {
    const interaction: InteractionState = { mode: 'EDITING_LABEL', elementId: 'c1', slot: 'end' };
    expect(editingLabel(interaction)).toBe(editingLabel(interaction));
    expect(editingLabel(interaction)).toMatchObject({ elementId: 'c1', slot: 'end' });
    expect(editingLabel({ mode: 'IDLE' })).toBeNull();
  });
});
