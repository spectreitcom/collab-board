/*
 * Value rules for canvas elements (spec 10.9, 10.13). Mirrors the limits published in `@board/contracts`
 * (canvas/elements) — `zod-element-type-rules.spec.ts` checks that both stay equal.
 */

/** Element types the server accepts today (lines and arrows are connectors). */
export const ELEMENT_TYPES = [
  'STICKY_NOTE',
  'TEXT',
  'RECTANGLE',
  'ELLIPSE',
  'DIAMOND',
  'TRIANGLE',
  'TERMINATOR',
  'PARALLELOGRAM',
  'SUBPROCESS',
  'PREPARATION',
  'FINAL_STATE',
  'INTERMEDIATE_EVENT',
  'GATEWAY_EXCLUSIVE',
  'GATEWAY_PARALLEL',
  'GATEWAY_INCLUSIVE',
  'IMAGE',
  'LINK',
  'ENTITY',
  'UML_CLASS',
  'LIFELINE',
  'FREEHAND',
  'CONNECTOR',
  'FRAME',
  'GROUP',
] as const;
export type ElementType = (typeof ELEMENT_TYPES)[number];

export function isElementType(value: string): value is ElementType {
  return (ELEMENT_TYPES as readonly string[]).includes(value);
}

export const COORDINATE_LIMIT = 1_000_000;
export const ELEMENT_MAX_SIZE = 100_000;
export const ORDER_KEY_MAX_LENGTH = 128;
export const MAX_NESTING_DEPTH = 16;
const ORDER_KEY = /^[0-9A-Za-z]+$/;

/** Element-specific properties: JSON data validated per type by `ElementTypeRules`. */
export type ElementPropertiesData = Readonly<Record<string, unknown>>;

export type PropertiesValidation =
  { ok: true; properties: ElementPropertiesData } | { ok: false; message: string };

export const ELEMENT_TYPE_RULES = Symbol('ElementTypeRules');

/**
 * Type-specific rules (spec 10.13: "Element properties must be validated according to their type", "Element
 * dimensions must respect type-specific constraints"). Implemented in infrastructure with the shared schemas.
 */
export interface ElementTypeRules {
  validateProperties(type: ElementType, properties: unknown): PropertiesValidation;
  minSize(type: ElementType): { width: number; height: number };
}

export interface Geometry {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
}

/** Returns a violation message, or null when the geometry is valid. */
export function geometryViolation(
  type: ElementType,
  geometry: Geometry,
  rules: ElementTypeRules,
): string | null {
  const { x, y, width, height, rotation } = geometry;
  if (![x, y, width, height, rotation].every(Number.isFinite))
    return 'Coordinates must be finite numbers';
  if (Math.abs(x) > COORDINATE_LIMIT || Math.abs(y) > COORDINATE_LIMIT)
    return 'The element is outside the board';
  if (width > ELEMENT_MAX_SIZE || height > ELEMENT_MAX_SIZE) return 'The element is too large';
  const min = rules.minSize(type);
  if (width < min.width || height < min.height)
    return `${type} must be at least ${min.width}×${min.height}`;
  if (rotation < 0 || rotation >= 360) return 'Rotation must be in [0, 360)';
  return null;
}

export function isValidOpacity(opacity: number): boolean {
  return Number.isFinite(opacity) && opacity >= 0 && opacity <= 1;
}

export function isValidOrderKey(key: string): boolean {
  return key.length > 0 && key.length <= ORDER_KEY_MAX_LENGTH && ORDER_KEY.test(key);
}
