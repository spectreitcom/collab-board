import {
  COORDINATE_LIMIT,
  EditableElementTypeSchema,
  ELEMENT_MAX_SIZE,
  ORDER_KEY_MAX_LENGTH,
} from '@board/contracts';

import { UserId } from '../../../shared/domain';
import { CanvasElement, type EditContext, ElementId } from '../domain/canvas-element';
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

  it('keeps the other connector label slots when one slot is patched', () => {
    const ctx: EditContext = { actor: UserId.generate(), now: new Date(), rules: zodRules };
    const end = { elementId: null, anchor: 'auto', x: 0, y: 0 };
    const connector = CanvasElement.create(
      'board-1',
      {
        id: ElementId.generate(),
        type: 'CONNECTOR',
        x: 0,
        y: 0,
        width: 100,
        height: 1,
        rotation: 0,
        orderKey: 'a0',
        opacity: 1,
        locked: false,
        visible: true,
        parentId: null,
        properties: {
          source: end,
          target: { ...end, x: 100 },
          routing: 'straight',
          strokeColor: '#111827',
          strokeWidth: 2,
          strokeStyle: 'solid',
          startArrowhead: 'none',
          endArrowhead: 'er-zero-or-many',
          points: [],
        },
      },
      ctx,
    );
    connector.change(1, { properties: { middleLabel: 'yes' } }, ctx);
    connector.change(2, { properties: { endLabel: '0..*' } }, ctx);
    expect(connector.toSnapshot().properties).toMatchObject({
      middleLabel: 'yes',
      endLabel: '0..*',
      endArrowhead: 'er-zero-or-many',
    });
  });
});
