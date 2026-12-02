import {
  COORDINATE_LIMIT,
  EditableElementTypeSchema,
  ELEMENT_MAX_SIZE,
  ORDER_KEY_MAX_LENGTH,
} from '@board/contracts';

import * as rules from '../domain/element-rules';
import { ZodElementTypeRules } from './zod-element-type-rules';

describe('ZodElementTypeRules', () => {
  const zodRules = new ZodElementTypeRules();

  it('keeps the domain limits equal to the shared contracts', () => {
    expect(rules.COORDINATE_LIMIT).toBe(COORDINATE_LIMIT);
    expect(rules.ELEMENT_MAX_SIZE).toBe(ELEMENT_MAX_SIZE);
    expect(rules.ORDER_KEY_MAX_LENGTH).toBe(ORDER_KEY_MAX_LENGTH);
    expect([...rules.ELEMENT_TYPES].sort()).toEqual([...EditableElementTypeSchema.options].sort());
  });

  it('validates properties by type and strips unknown keys', () => {
    const text = {
      text: 'Hi',
      color: '#111827',
      fontFamily: 'SANS',
      fontSize: 16,
      textAlign: 'left',
    };
    const ok = zodRules.validateProperties('TEXT', { ...text, extra: 1 });
    expect(ok).toEqual({ ok: true, properties: text });
    const bad = zodRules.validateProperties('TEXT', { ...text, fontSize: 1 });
    expect(bad.ok).toBe(false);
    expect(zodRules.validateProperties('STICKY_NOTE', text).ok).toBe(false);
  });

  it('exposes type-specific minimum sizes', () => {
    expect(zodRules.minSize('STICKY_NOTE')).toEqual({ width: 40, height: 40 });
  });
});
