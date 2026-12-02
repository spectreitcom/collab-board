import { ELEMENT_MIN_SIZE, ELEMENT_PROPERTIES_SCHEMAS } from '@board/contracts';
import { Injectable } from '@nestjs/common';

import type {
  ElementPropertiesData,
  ElementType,
  ElementTypeRules,
  PropertiesValidation,
} from '../domain';

/** Type-specific element rules from the schemas shared with the editor (`@board/contracts`). */
@Injectable()
export class ZodElementTypeRules implements ElementTypeRules {
  validateProperties(type: ElementType, properties: unknown): PropertiesValidation {
    const result = ELEMENT_PROPERTIES_SCHEMAS[type].safeParse(properties);
    if (result.success) return { ok: true, properties: result.data as ElementPropertiesData };
    const issue = result.error.issues[0];
    const path = issue?.path.join('.');
    return {
      ok: false,
      message: `Invalid ${type} properties${path ? ` (${path})` : ''}: ${issue?.message ?? 'invalid'}`,
    };
  }

  minSize(type: ElementType): { width: number; height: number } {
    return ELEMENT_MIN_SIZE[type];
  }
}
