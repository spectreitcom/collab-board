import type {
  BoardOperationRequest,
  BoardOperationResult,
  CanvasElement as CanvasElementView,
  CommittedBoardOperation,
  ElementConflict,
  ElementOperation,
} from '@board/contracts';
import { Inject } from '@nestjs/common';
import { CommandHandler, EventBus, type ICommandHandler } from '@nestjs/cqrs';

import {
  CLOCK,
  type Clock,
  TRANSACTION_MANAGER,
  type TransactionManager,
} from '../../../shared/application';
import { DomainException, UserId } from '../../../shared/domain';
import {
  BOARD_REVISIONS,
  type BoardRevisions,
  CANVAS_ELEMENT_REPOSITORY,
  CanvasElement,
  type CanvasElementRepository,
  type EditContext,
  type ElementChangeSet,
  ElementDeletedException,
  ElementId,
  ElementIdTakenException,
  ElementLockedException,
  ELEMENT_TYPE_RULES,
  type ElementTypeRules,
  ElementVersionConflictException,
  type HierarchyNode,
  hierarchyViolation,
  InvalidElementException,
  InvalidParentException,
  MAX_NESTING_DEPTH,
  OPERATION_JOURNAL,
  type OperationJournal,
  OperationIdReusedException,
  unknownAncestors,
} from '../domain';
import { CanvasAccess } from './canvas-access';
import { CanvasOperationsAppliedEvent } from './events';
import { CanvasConflictException, toElementView } from './views';

export class ApplyBoardOperationsCommand {
  constructor(
    readonly actorId: string,
    readonly boardId: string,
    readonly batch: BoardOperationRequest,
  ) {}
}

/** Stored in the journal's `result` column. */
interface StoredResult {
  elements: CanvasElementView[];
}

class BatchBoardMismatchException extends DomainException {
  readonly reason = 'BOARD_MISMATCH';
  readonly category = 'RULE_VIOLATION' as const;
  constructor() {
    super('The operation batch belongs to another board');
  }
}

/** Raised inside the batch for elements that must be reported back with their authoritative state. */
class ConflictSignal extends Error {
  constructor(readonly elementIds: readonly string[]) {
    super('conflict');
  }
}

function changesOf(op: Exclude<ElementOperation, { type: 'CREATE_ELEMENT' }>): ElementChangeSet {
  switch (op.type) {
    case 'UPDATE_ELEMENT':
      return op.payload.changes;
    case 'MOVE_ELEMENT':
    case 'RESIZE_ELEMENT':
    case 'ROTATE_ELEMENT':
    case 'REORDER_ELEMENT':
      return op.payload;
    case 'DELETE_ELEMENT':
    case 'RESTORE_ELEMENT':
      return {};
  }
}

function toHierarchyNode(element: CanvasElement): HierarchyNode {
  return {
    id: element.id,
    type: element.type,
    parentId: element.parentId,
    deleted: element.isDeleted,
  };
}

/**
 * ApplyCanvasOperationsCommand (spec 10.10, 11 "Real-Time Operation Flow", ADR-009/010). Used by REST now and by the
 * WebSocket gateway in Phase 6.
 *
 * In one short transaction: lock the board's canvas state row (serializes commits per board), return the stored
 * result for an already committed `operationId` (idempotency), apply the operations through the element aggregates
 * with per-element optimistic concurrency, persist the elements, increment the revision and journal the batch.
 * The batch is atomic: any conflict or rule violation rolls everything back. A changed board revision alone never
 * rejects a batch — only stale element versions do.
 */
@CommandHandler(ApplyBoardOperationsCommand)
export class ApplyBoardOperationsHandler implements ICommandHandler<
  ApplyBoardOperationsCommand,
  BoardOperationResult
> {
  constructor(
    private readonly access: CanvasAccess,
    @Inject(TRANSACTION_MANAGER) private readonly tx: TransactionManager,
    @Inject(CANVAS_ELEMENT_REPOSITORY) private readonly elements: CanvasElementRepository,
    @Inject(BOARD_REVISIONS) private readonly revisions: BoardRevisions,
    @Inject(OPERATION_JOURNAL) private readonly journal: OperationJournal,
    @Inject(ELEMENT_TYPE_RULES) private readonly rules: ElementTypeRules,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly events: EventBus,
  ) {}

  async execute(command: ApplyBoardOperationsCommand): Promise<BoardOperationResult> {
    const { batch } = command;
    const { boardId } = await this.access.requireEditable(command.boardId, command.actorId);
    if (batch.boardId !== boardId) throw new BatchBoardMismatchException();
    const actor = command.actorId as UserId;

    const committed = await this.tx.run(
      async (): Promise<{
        result: BoardOperationResult;
        operation: CommittedBoardOperation | null;
      }> => {
        const now = this.clock.now();
        const current = await this.revisions.lock(boardId, now);

        const existing = await this.journal.find(boardId, batch.operationId);
        if (existing) {
          if (existing.actorId !== actor) throw new OperationIdReusedException();
          return {
            result: {
              operationId: batch.operationId,
              revision: existing.revision.toString(),
              elements: (existing.result as StoredResult).elements,
              duplicate: true,
            },
            operation: null,
          };
        }

        const changed = await this.apply(boardId, batch.operations, {
          actor,
          now,
          rules: this.rules,
        });
        await this.elements.saveAll(changed);
        const revision = current + 1n;
        await this.revisions.advance(boardId, revision, now);
        const views = changed.map(toElementView);
        const types = new Set(batch.operations.map((op) => op.type));
        await this.journal.append({
          operationId: batch.operationId,
          boardId,
          revision,
          baseRevision: BigInt(batch.baseRevision),
          actorId: actor,
          clientId: batch.clientId,
          type: types.size === 1 ? batch.operations[0]!.type : 'BATCH',
          payload: batch.operations,
          result: { elements: views } satisfies StoredResult,
          createdAt: now,
        });
        return {
          result: {
            operationId: batch.operationId,
            revision: revision.toString(),
            elements: views,
            duplicate: false,
          },
          operation: {
            operationId: batch.operationId,
            revision: revision.toString(),
            actorId: actor,
            clientId: batch.clientId,
            operations: batch.operations,
            elements: views,
            createdAt: now.toISOString(),
          },
        };
      },
    );
    // Published only after the transaction committed (spec 11: never broadcast uncommitted changes).
    if (committed.operation) {
      this.events.publish(new CanvasOperationsAppliedEvent(boardId, committed.operation));
    }
    return committed.result;
  }

  /** Applies the operations in order; returns every changed element (cascaded deletions included). */
  private async apply(
    boardId: string,
    operations: readonly ElementOperation[],
    ctx: EditContext,
  ): Promise<CanvasElement[]> {
    const ids = [...new Set(operations.map((op) => op.elementId))];
    const loaded = new Map<string, CanvasElement>(
      (await this.elements.findByIds(boardId, ids)).map((e) => [e.id, e]),
    );

    const newIds = operations
      .filter((op) => op.type === 'CREATE_ELEMENT' && !loaded.has(op.elementId))
      .map((op) => op.elementId);
    if (await this.elements.existsOnOtherBoard(boardId, newIds))
      throw new ElementIdTakenException();

    const working = new Map<string, CanvasElement>(loaded);
    await this.loadCascadeCandidates(
      boardId,
      operations.filter((op) => op.type === 'DELETE_ELEMENT').map((op) => op.elementId),
      working,
    );
    // Snapshots of the stored state, for conflict responses (aggregates are mutated below).
    const stored = new Map<string, CanvasElement>(
      [...working].map(([id, e]) => [id, CanvasElement.restore(e.toSnapshot())]),
    );

    const changed = new Map<string, CanvasElement>();
    // Locked elements may only go with a deleted container or connected element (cascade), never on their own.
    const lockedDeletes: string[] = [];
    try {
      for (const op of operations) {
        if (op.type === 'CREATE_ELEMENT') {
          if (working.has(op.elementId)) throw new ConflictSignal([op.elementId]);
          const { id, ...draft } = op.payload.element;
          const element = CanvasElement.create(boardId, { ...draft, id: id as ElementId }, ctx);
          working.set(id, element);
          changed.set(id, element);
          continue;
        }
        const element = working.get(op.elementId);
        if (!element) throw new ConflictSignal([op.elementId]);
        switch (op.type) {
          case 'DELETE_ELEMENT':
            if (element.locked) {
              element.assertCurrent(op.expectedVersion);
              lockedDeletes.push(element.id);
              continue;
            }
            element.delete(op.expectedVersion, ctx);
            break;
          case 'RESTORE_ELEMENT':
            element.restoreDeleted(op.expectedVersion, ctx);
            break;
          case 'UPDATE_ELEMENT':
          case 'MOVE_ELEMENT':
          case 'RESIZE_ELEMENT':
          case 'ROTATE_ELEMENT':
          case 'REORDER_ELEMENT':
            element.change(op.expectedVersion, changesOf(op), ctx);
        }
        changed.set(element.id, element);
      }
      this.cascadeDeletions(working, changed, ctx);
      const lockedSurvivor = lockedDeletes.find((id) => !working.get(id)!.isDeleted);
      if (lockedSurvivor) throw new ElementLockedException(lockedSurvivor);
      await this.assertConnectorEndpoints(boardId, changed, working);
      await this.assertHierarchy(boardId, changed, working);
    } catch (error) {
      if (
        error instanceof ConflictSignal ||
        error instanceof ElementVersionConflictException ||
        error instanceof ElementDeletedException
      ) {
        const flagged = error instanceof ConflictSignal ? error.elementIds : [error.elementId];
        throw await this.conflict(boardId, operations, stored, flagged);
      }
      throw error;
    }
    return [...changed.values()];
  }

  /**
   * Loads what deleting `deletedIds` may cascade to (spec 10.13 explicit cascade policy): members of deleted groups
   * and frames (recursively) and connectors attached to any of them.
   */
  private async loadCascadeCandidates(
    boardId: string,
    deletedIds: readonly string[],
    working: Map<string, CanvasElement>,
  ): Promise<void> {
    if (deletedIds.length === 0) return;
    const affected = new Set<string>(deletedIds);
    let parents = [...deletedIds];
    for (let depth = 0; parents.length > 0 && depth < MAX_NESTING_DEPTH; depth++) {
      const children = await this.elements.findLiveChildren(boardId, parents);
      parents = [];
      for (const child of children) {
        if (affected.has(child.id)) continue;
        affected.add(child.id);
        parents.push(child.id);
        if (!working.has(child.id)) working.set(child.id, child);
      }
    }
    const connectors = await this.elements.findConnectorsAttachedTo(boardId, [
      ...affected,
    ] as ElementId[]);
    for (const connector of connectors) {
      if (!working.has(connector.id)) working.set(connector.id, connector);
    }
  }

  /**
   * After the operations: live elements whose container was deleted, and connectors attached to deleted elements,
   * are deleted too — unless the batch moved them elsewhere (ungrouping deletes the group and re-parents its members).
   */
  private cascadeDeletions(
    working: ReadonlyMap<string, CanvasElement>,
    changed: Map<string, CanvasElement>,
    ctx: EditContext,
  ): void {
    const deleted = new Set<string>(
      [...changed.values()].filter((e) => e.isDeleted).map((e) => e.id),
    );
    if (deleted.size === 0) return;
    let found = true;
    while (found) {
      found = false;
      for (const element of working.values()) {
        if (element.isDeleted) continue;
        const orphaned = element.parentId !== null && deleted.has(element.parentId);
        if (!orphaned && !element.isAttachedToAny(deleted)) continue;
        element.deleteByCascade(ctx);
        deleted.add(element.id);
        changed.set(element.id, element);
        found = true;
      }
    }
  }

  /** Spec 10.13: parents are live groups or frames of the board; no nested frames, no cycles. */
  private async assertHierarchy(
    boardId: string,
    changed: ReadonlyMap<string, CanvasElement>,
    working: Map<string, CanvasElement>,
  ): Promise<void> {
    const nodes = [...changed.values()].filter((e) => !e.isDeleted && e.parentId !== null);
    if (nodes.length === 0) return;
    const lookup = (id: string): HierarchyNode | undefined => {
      const element = working.get(id);
      return element && toHierarchyNode(element);
    };
    for (let depth = 0; depth <= MAX_NESTING_DEPTH; depth++) {
      const unknown = [
        ...new Set(nodes.flatMap((e) => unknownAncestors(toHierarchyNode(e), lookup))),
      ];
      if (unknown.length === 0) break;
      const found = await this.elements.findByIds(boardId, unknown);
      for (const element of found) working.set(element.id, element);
      // Ids that are not on this board stay unknown: reported as missing parents below.
      if (found.length < unknown.length) break;
    }
    const missing: string[] = [];
    for (const element of nodes) {
      const violation = hierarchyViolation(toHierarchyNode(element), lookup);
      if (!violation) continue;
      if (violation.kind === 'invalid')
        throw new InvalidParentException(violation.message, element.id);
      missing.push(violation.parentId);
    }
    if (missing.length > 0) throw new ConflictSignal([...new Set(missing)]);
  }

  /** Spec 10.13: connectors reference live elements of the same board. */
  private async assertConnectorEndpoints(
    boardId: string,
    changed: ReadonlyMap<string, CanvasElement>,
    working: Map<string, CanvasElement>,
  ): Promise<void> {
    const connectors = [...changed.values()].filter((e) => e.type === 'CONNECTOR' && !e.isDeleted);
    const refs = [...new Set(connectors.flatMap((c) => c.referencedElementIds))];
    const missing = refs.filter((id) => !working.has(id));
    for (const element of await this.elements.findByIds(boardId, missing))
      working.set(element.id, element);
    const invalid = refs.filter((id) => {
      const target = working.get(id);
      return !target || target.isDeleted;
    });
    if (invalid.length > 0) throw new ConflictSignal(invalid);
    // A self-relation (both ends on one element) is only valid between two columns of an ENTITY or two heights of a
    // LIFELINE (a self-message); the contract guarantees the columns or heights differ.
    for (const connector of connectors) {
      const [source, target] = connector.referencedElementIds;
      const type = source !== undefined ? working.get(source)?.type : undefined;
      if (source !== undefined && source === target && type !== 'ENTITY' && type !== 'LIFELINE') {
        throw new InvalidElementException(
          'A connector can connect an element to itself only between two entity columns or lifeline heights',
          connector.id,
        );
      }
    }
  }

  /** Authoritative states for every element whose expected version no longer matches (or that is missing). */
  private async conflict(
    boardId: string,
    operations: readonly ElementOperation[],
    stored: ReadonlyMap<string, CanvasElement>,
    flagged: readonly string[],
  ): Promise<CanvasConflictException> {
    const ids = new Set(flagged);
    for (const op of operations) {
      if (op.type === 'CREATE_ELEMENT') continue;
      const element = stored.get(op.elementId);
      if (!element || element.version !== op.expectedVersion) ids.add(op.elementId);
    }
    const extra = [...ids].filter((id) => !stored.has(id));
    const fetched = new Map(
      (await this.elements.findByIds(boardId, extra)).map((e) => [e.id as string, e]),
    );
    const conflicts: ElementConflict[] = [...ids].map((elementId) => {
      const element = stored.get(elementId) ?? fetched.get(elementId);
      return { elementId, element: element ? toElementView(element) : null };
    });
    return new CanvasConflictException(conflicts);
  }
}
