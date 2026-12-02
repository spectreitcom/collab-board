import { AggregateRoot, type Brand, idType, type UserId } from '../../../shared/domain';
import {
  ElementDeletedException,
  ElementLockedException,
  ElementNotDeletedException,
  ElementVersionConflictException,
  InvalidElementException,
  InvalidParentException,
  UnsupportedElementTypeException,
} from './canvas.exceptions';
import {
  type ElementPropertiesData,
  type ElementType,
  type ElementTypeRules,
  type Geometry,
  geometryViolation,
  isElementType,
  isValidOpacity,
  isValidOrderKey,
} from './element-rules';

export type ElementId = Brand<string, 'ElementId'>;
export const ElementId = idType<'ElementId'>();

export interface CanvasElementProps extends Geometry {
  id: ElementId;
  boardId: string;
  type: ElementType;
  orderKey: string;
  opacity: number;
  locked: boolean;
  visible: boolean;
  parentId: string | null;
  properties: ElementPropertiesData;
  version: number;
  createdBy: UserId;
  updatedBy: UserId;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

/** What a client may set on a new element (the rest is assigned by the server). */
export interface NewElementInput extends Geometry {
  id: ElementId;
  type: string;
  orderKey: string;
  opacity: number;
  locked: boolean;
  visible: boolean;
  parentId: string | null;
  properties: unknown;
}

/** Changed fields; `properties` is merged into the current properties. */
export interface ElementChangeSet {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  rotation?: number;
  opacity?: number;
  locked?: boolean;
  visible?: boolean;
  orderKey?: string;
  properties?: Readonly<Record<string, unknown>>;
}

export interface EditContext {
  actor: UserId;
  now: Date;
  rules: ElementTypeRules;
}

/**
 * A graphical element of a board (spec 10.2) — its own aggregate with an independent lifecycle and identity; the
 * canvas as a whole is not an aggregate. Every committed change increments `version` (optimistic concurrency,
 * ADR-009). Deletion is soft (`deletedAt`), so elements can be restored.
 */
export class CanvasElement extends AggregateRoot<ElementId> {
  private constructor(private props: CanvasElementProps) {
    super(props.id);
  }

  static create(boardId: string, input: NewElementInput, ctx: EditContext): CanvasElement {
    if (!isElementType(input.type)) throw new UnsupportedElementTypeException(input.type);
    const props: CanvasElementProps = {
      id: input.id,
      boardId,
      type: input.type,
      x: input.x,
      y: input.y,
      width: input.width,
      height: input.height,
      rotation: input.rotation,
      orderKey: input.orderKey,
      opacity: input.opacity,
      locked: input.locked,
      visible: input.visible,
      parentId: input.parentId,
      properties: CanvasElement.validProperties(input.id, input.type, input.properties, ctx.rules),
      version: 1,
      createdBy: ctx.actor,
      updatedBy: ctx.actor,
      createdAt: ctx.now,
      updatedAt: ctx.now,
      deletedAt: null,
    };
    CanvasElement.assertValid(props, ctx.rules);
    return new CanvasElement(props);
  }

  static restore(props: CanvasElementProps): CanvasElement {
    return new CanvasElement({ ...props });
  }

  get boardId(): string {
    return this.props.boardId;
  }
  get type(): ElementType {
    return this.props.type;
  }
  get version(): number {
    return this.props.version;
  }
  get isDeleted(): boolean {
    return this.props.deletedAt !== null;
  }

  /** Elements a connector is attached to (spec 10.6). Empty for other element types. */
  get referencedElementIds(): string[] {
    if (this.props.type !== 'CONNECTOR') return [];
    const ids: string[] = [];
    for (const end of ['source', 'target'] as const) {
      const endpoint = this.props.properties[end];
      if (typeof endpoint === 'object' && endpoint !== null && 'elementId' in endpoint) {
        const { elementId } = endpoint;
        if (typeof elementId === 'string') ids.push(elementId);
      }
    }
    return ids;
  }

  get locked(): boolean {
    return this.props.locked;
  }

  /** Throws unless the element is live and at `expectedVersion`. */
  assertCurrent(expectedVersion: number): void {
    this.assertEditable(expectedVersion);
  }

  get parentId(): string | null {
    return this.props.parentId;
  }

  isAttachedToAny(ids: ReadonlySet<string>): boolean {
    return this.referencedElementIds.some((id) => ids.has(id));
  }

  /** Applies a normal editing change (move, resize, rotate, reorder, property edits, lock/unlock). */
  change(expectedVersion: number, changes: ElementChangeSet, ctx: EditContext): void {
    this.assertEditable(expectedVersion);
    // A locked element accepts only being unlocked.
    if (this.props.locked && !(changes.locked === false && Object.keys(changes).length === 1)) {
      throw new ElementLockedException(this.id);
    }
    const { properties, ...fields } = changes;
    const next: CanvasElementProps = { ...this.props };
    for (const [key, value] of Object.entries(fields)) {
      if (value !== undefined) Object.assign(next, { [key]: value });
    }
    if (properties) {
      next.properties = CanvasElement.validProperties(
        this.id,
        this.props.type,
        { ...this.props.properties, ...properties },
        ctx.rules,
      );
    }
    CanvasElement.assertValid(next, ctx.rules);
    this.props = next;
    this.touch(ctx);
  }

  delete(expectedVersion: number, ctx: EditContext): void {
    this.assertEditable(expectedVersion);
    if (this.props.locked) throw new ElementLockedException(this.id);
    this.props.deletedAt = ctx.now;
    this.touch(ctx);
  }

  /**
   * Deletion caused by deleting a connected element or a container (spec 10.13: explicit cascade policy — connectors
   * are deleted with the elements they are attached to, members with their group or frame, regardless of their own
   * lock).
   */
  deleteByCascade(ctx: EditContext): void {
    if (this.isDeleted) return;
    this.props.deletedAt = ctx.now;
    this.touch(ctx);
  }

  restoreDeleted(expectedVersion: number, ctx: EditContext): void {
    this.assertVersion(expectedVersion);
    if (!this.isDeleted) throw new ElementNotDeletedException(this.id);
    this.props.deletedAt = null;
    this.touch(ctx);
  }

  toSnapshot(): CanvasElementProps {
    return { ...this.props };
  }

  private assertVersion(expectedVersion: number): void {
    if (expectedVersion !== this.props.version) throw new ElementVersionConflictException(this.id);
  }

  private assertEditable(expectedVersion: number): void {
    this.assertVersion(expectedVersion);
    if (this.isDeleted) throw new ElementDeletedException(this.id);
  }

  private touch(ctx: EditContext): void {
    this.props.version += 1;
    this.props.updatedBy = ctx.actor;
    this.props.updatedAt = ctx.now;
  }

  private static validProperties(
    id: string,
    type: ElementType,
    properties: unknown,
    rules: ElementTypeRules,
  ): ElementPropertiesData {
    const result = rules.validateProperties(type, properties);
    if (!result.ok) throw new InvalidElementException(result.message, id);
    return result.properties;
  }

  private static assertValid(props: CanvasElementProps, rules: ElementTypeRules): void {
    const violation = geometryViolation(props.type, props, rules);
    if (violation) throw new InvalidElementException(violation, props.id);
    if (!isValidOpacity(props.opacity))
      throw new InvalidElementException('Opacity must be between 0 and 1', props.id);
    if (!isValidOrderKey(props.orderKey))
      throw new InvalidElementException('Invalid order key', props.id);
    // Rules that need the parent (its type, cycles) are checked for the whole batch (`hierarchyViolation`).
    if (props.parentId === props.id)
      throw new InvalidParentException('An element cannot contain itself', props.id);
  }
}
