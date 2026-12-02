import type { CanvasElement as CanvasElementView, ElementConflict } from '@board/contracts';

import { DomainException } from '../../../shared/domain';
import type { CanvasElement } from '../domain';

/**
 * Maps the aggregate to the shared element contract. Properties were validated against the type's schema when they
 * were written, so the (type, properties) pair matches one member of the contract union.
 */
export function toElementView(element: CanvasElement): CanvasElementView {
  const s = element.toSnapshot();
  return {
    ...s,
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
    deletedAt: s.deletedAt?.toISOString() ?? null,
  } as unknown as CanvasElementView;
}

/**
 * A batch was rejected because elements changed since the client saw them (spec 11 "Conflict Resolution").
 * Nothing from the batch was applied; `conflicts` carries the authoritative states.
 */
export class CanvasConflictException extends DomainException {
  readonly reason = 'ELEMENT_VERSION_CONFLICT';
  readonly category = 'VERSION_CONFLICT' as const;
  override readonly extensions: { conflicts: ElementConflict[] };

  constructor(conflicts: ElementConflict[]) {
    super('Some elements were changed by someone else; nothing was saved');
    this.extensions = { conflicts };
  }

  get conflicts(): ElementConflict[] {
    return this.extensions.conflicts;
  }
}
