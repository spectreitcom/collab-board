import {
  type CanvasElement,
  type ConnectorEndpoint,
  type ConnectorRouting,
  type ElementProperties,
  LIFELINE_MAX_ACTIVATIONS,
  FRAME_TITLE_MAX_LENGTH,
  type FreehandTool,
  type LinkPreview,
  CONNECTOR_LABEL_FIELD,
  ELEMENT_TEXT_MAX_LENGTH,
  CONNECTOR_LABEL_MAX_LENGTH,
  type ConnectorLabelSlot,
  type FrameElement,
  connectorLabel,
} from '@board/contracts';
import {
  type AnchorSide,
  anchorPoint,
  boundingRect,
  distanceToPolyline,
  hitTestBox,
  type HitTarget,
  keyAbove,
  keysAbove,
  nextStepRect,
  oppositeSide,
  type Point,
  type Rect,
  reorder,
  type ReorderAction,
  toLocal,
  unionRects,
  worldToScreen,
} from '@board/canvas-engine';

import { useCommentComposerStore } from '~/features/comments/composer-store';

import {
  type ElementPatch,
  type EntityEditTarget,
  type UmlClassEditTarget,
  IDLE,
  isEditingElement,
  type ToolId,
  useCanvasStore,
  useMediaStore,
  useSelectionStore,
  useToolStore,
  useToolStyleStore,
  useViewportStore,
} from '../stores';
import { canAttach, canConnect, defaultErHeads } from './connectors';
import { entityCellAt } from './entity-layout';
import { umlClassPartAt } from './uml-class-layout';
import { laneHeaderAt } from './pool-layout';
import {
  activationAround,
  isOnLifeline,
  lifelinePartAt,
  lifelineYAt,
  MESSAGE_KIND_STYLE,
} from './lifeline-layout';
import {
  type BoxElementType,
  createConnectorElement,
  createElement,
  createFrameElement,
  createFreehandElement,
  createImageElement,
  createLinkElement,
  type ElementContext,
  hitShapeOf,
  isNextStepSource,
  isTextElementType,
  linkCardHeight,
  newUmlMemberId,
  PEN_STYLE,
  type TextAppearance,
  textOf,
  toBox,
} from './element-model';
import {
  ancestorsOf,
  frameMembership,
  isEffectivelyLocked,
  isWithinSelection,
  outermostGroup,
  removalSet,
  selectionTarget,
  withDescendants,
} from './hierarchy';
import { breakUndoMerge } from '../history/history-store';
import { measureText } from '../utils/text-measure';

/*
 * Editor commands: the only place that changes the canvas model in response to user intent. Shortcuts, the
 * properties panel and tools call these, so read-only and lock rules live in one place.
 */

const DUPLICATE_OFFSET = 24;

const canvas = () => useCanvasStore.getState();
const selection = () => useSelectionStore.getState();

export function canEdit(): boolean {
  return canvas().session?.canEdit ?? false;
}

export function canComment(): boolean {
  return canvas().session?.canComment ?? false;
}

/** Elements in render order (bottom to top). */
export function orderedElements(): CanvasElement[] {
  const { elements, order } = canvas();
  return order.map((id) => elements[id]!);
}

export function selectedElements(): CanvasElement[] {
  const { elements } = canvas();
  return selection()
    .selectedIds.map((id) => elements[id])
    .filter((e): e is CanvasElement => e !== undefined);
}

/**
 * Selected elements that normal editing may change (locked ones, also inside locked groups, are skipped — spec
 * 10.13).
 */
export function editableSelection(): CanvasElement[] {
  if (!canEdit()) return [];
  const { elements } = canvas();
  return selectedElements().filter((e) => !isEffectivelyLocked(elements, e.id));
}

/** Hit targets in render order. Groups are not drawn — their members are hit instead. */
export function hitTargets(): HitTarget[] {
  return orderedElements()
    .filter((e) => e.visible && e.type !== 'GROUP')
    .map((e) => ({ id: e.id, box: toBox(e), shape: hitShapeOf(e.type) }));
}

/** Frame `parentId` for top-level items after they moved or a frame changed (only changes). */
export function membershipPatches(ids: Iterable<string>): Record<string, ElementPatch> {
  const { elements, order } = canvas();
  const patches: Record<string, ElementPatch> = {};
  for (const [id, parentId] of frameMembership(elements, order, ids)) {
    if (!isEffectivelyLocked(elements, id)) patches[id] = { parentId };
  }
  return patches;
}

/** Ids of top-level items (outside groups) — candidates for joining or leaving frames. */
function topLevelIds(): string[] {
  const { elements } = canvas();
  return Object.values(elements)
    .filter(
      (e) => e.type !== 'FRAME' && (e.parentId === null || elements[e.parentId]?.type === 'FRAME'),
    )
    .map((e) => e.id);
}

/** Context for a new element on top of the board, or null on read-only boards. */
export function newElementContext(): ElementContext | null {
  const session = canvas().session;
  if (!session?.canEdit) return null;
  return {
    boardId: session.boardId,
    userId: session.userId,
    orderKey: keyAbove(orderedElements()),
    now: new Date(),
  };
}

/** Adds a new element; elements placed inside a frame become its members. */
function insert(element: CanvasElement, select = true): CanvasElement {
  const { elements, order } = canvas();
  let placed = element;
  if (element.type !== 'FRAME' && element.parentId === null) {
    const parentId = frameMembership({ ...elements, [element.id]: element }, order, [
      element.id,
    ]).get(element.id);
    if (parentId) placed = { ...element, parentId };
  }
  canvas().add([placed]);
  if (select) selection().select([placed.id]);
  return placed;
}

/**
 * Frame tool (spec 24 FrameTool): top-level elements under the new frame become its members (one change). With `pool`
 * the frame is a BPMN pool with two lanes (spec 8b.5).
 */
export function addFrame(rect: Rect, pool = false): CanvasElement | null {
  const context = newElementContext();
  if (!context) return null;
  const { elements, order } = canvas();
  const isPool = (e: CanvasElement) => e.type === 'FRAME' && e.properties.lanes !== undefined;
  const count = Object.values(elements).filter(
    (e) => e.type === 'FRAME' && isPool(e) === pool,
  ).length;
  const plain = createFrameElement(rect, `${pool ? 'Pool' : 'Frame'} ${count + 1}`, context);
  // A pool starts with two equal lanes; a lane's size is its height (a relative weight, spec 8b.5).
  const frame: FrameElement = pool
    ? {
        ...plain,
        properties: {
          ...plain.properties,
          backgroundColor: '#ffffff',
          lanes: [1, 2].map((n) => ({
            id: newUmlMemberId(),
            name: `Lane ${n}`,
            size: rect.height / 2,
          })),
        },
      }
    : plain;
  const states = new Map<string, CanvasElement | null>([[frame.id, frame]]);
  const withFrame = { ...elements, [frame.id]: frame };
  for (const [id, parentId] of frameMembership(withFrame, [...order, frame.id], topLevelIds())) {
    if (!isEffectivelyLocked(elements, id)) states.set(id, { ...elements[id]!, parentId });
  }
  canvas().restoreStates(states);
  selection().select([frame.id]);
  return frame;
}

/** After a frame moved or was resized: elements now inside it join it, elements now outside leave it. */
export function refreshFrameMembership(): void {
  const patches = membershipPatches(topLevelIds());
  if (Object.keys(patches).length > 0) updateElements(patches);
}

/** New text boxes take the text tool's style; other types their defaults. */
/** A new box element; `properties` (a tool preset's overrides) replace the type's defaults. */
export function addElement(
  type: BoxElementType,
  rect: Rect,
  properties?: Partial<ElementProperties>,
): CanvasElement | null {
  const context = newElementContext();
  if (!context) return null;
  const element = createElement(type, rect, context, useToolStyleStore.getState().text);
  return insert(
    properties
      ? ({ ...element, properties: { ...element.properties, ...properties } } as CanvasElement)
      : element,
  );
}

/** Widest a pasted text box gets before its lines wrap (world units). */
export const PASTED_TEXT_MAX_WIDTH = 480;

/**
 * Pasted plain text becomes a text box centred on `centre`, styled like the text tool and sized to its content (long
 * lines wrap at `PASTED_TEXT_MAX_WIDTH`).
 */
export function addTextAt(text: string, centre: Point): CanvasElement | null {
  const content = text.replace(/\r\n?/g, '\n').slice(0, ELEMENT_TEXT_MAX_LENGTH);
  const context = newElementContext();
  if (!context || content.trim() === '') return null;
  const appearance = useToolStyleStore.getState().text;
  const layout = { text: content, fontFamily: 'SANS' as const, ...appearance };
  let size = measureText(layout);
  if (size.width > PASTED_TEXT_MAX_WIDTH) size = measureText(layout, PASTED_TEXT_MAX_WIDTH);
  const width = Math.ceil(size.width) + 1;
  const height = Math.ceil(size.height);
  const element = createElement(
    'TEXT',
    { x: centre.x - width / 2, y: centre.y - height / 2, width, height },
    context,
    appearance,
  );
  if (element.type !== 'TEXT') return null;
  return insert({ ...element, properties: { ...element.properties, text: content } });
}

/**
 * Changes the style of text boxes (one undo step). Their height follows the new size so no line is clipped. Picking a
 * text style applies its preset size and weight.
 */
export function updateTextAppearance(ids: readonly string[], patch: Partial<TextAppearance>): void {
  const { elements } = canvas();
  const patches: Record<string, ElementPatch> = {};
  for (const id of ids) {
    const element = elements[id];
    if (element?.type !== 'TEXT' || isEffectivelyLocked(elements, id)) continue;
    const properties = { ...element.properties, ...patch };
    const height = measureText(properties, element.width).height;
    patches[id] =
      Math.abs(height - element.height) > 0.5
        ? { properties: patch, height }
        : { properties: patch };
  }
  if (Object.keys(patches).length > 0) updateElements(patches);
}

export function addImage(
  centre: Point,
  image: { assetId: string; width: number; height: number; alt: string },
): CanvasElement | null {
  const context = newElementContext();
  return context ? insert(createImageElement(centre, image, context)) : null;
}

export function addLink(centre: Point, preview: LinkPreview): CanvasElement | null {
  const context = newElementContext();
  return context ? insert(createLinkElement(centre, preview, context)) : null;
}

/** Applies a fetched preview to a link card; the card grows when a picture or video appears. */
export function applyLinkPreview(id: string, preview: LinkPreview): void {
  const element = canvas().elements[id];
  if (element?.type !== 'LINK') return;
  const height = linkCardHeight(preview);
  updateElements({
    [id]: {
      y: element.y - (height - element.height) / 2,
      height,
      properties: {
        url: preview.url,
        title: preview.title.slice(0, 300),
        description: preview.description.slice(0, 1_000),
        siteName: preview.siteName.slice(0, 120),
        imageAssetId: preview.imageAssetId,
        embed: preview.embed,
      },
    },
  });
}

/** Pen and highlighter strokes are not selected after drawing, so drawing can continue. */
export function addFreehand(points: readonly Point[], tool: FreehandTool): CanvasElement | null {
  const context = newElementContext();
  if (!context || points.length === 0) return null;
  const style = useToolStyleStore.getState()[tool];
  return insert(
    createFreehandElement(points, tool, { ...PEN_STYLE[tool], ...style }, context),
    false,
  );
}

/**
 * Topmost element a connector end at `point` may attach to, skipping `excludeId` (the other end's element) unless it
 * is an entity: two of its columns may be joined by a self-relation. With `strict` the excluded element is always
 * skipped.
 */
export function attachableElementAt(
  point: Point,
  excludeId?: string | null,
  strict = false,
): string | null {
  const { elements } = canvas();
  // Entities (self-relations) and lifelines (self-messages) may be both ends of a connector.
  const selfAllowed = (type: CanvasElement['type'] | undefined) =>
    type === 'ENTITY' || type === 'LIFELINE';
  const excluded =
    excludeId && (strict || !selfAllowed(elements[excludeId]?.type)) ? excludeId : null;
  const targets = hitTargets().filter((t) => t.id !== excluded && canAttach(elements[t.id]));
  for (let i = targets.length - 1; i >= 0; i--) {
    const target = targets[i]!;
    if (hitTestBox(point, target.box, target.shape, 2)) return target.id;
  }
  return null;
}

export function addConnector(
  source: ConnectorEndpoint,
  target: ConnectorEndpoint,
  routing: ConnectorRouting = 'straight',
): CanvasElement | null {
  const context = newElementContext();
  if (!context) return null;
  const { elements } = canvas();
  if (!canConnect(source, target, elements)) return null;
  const created = createConnectorElement(source, target, context, routing);
  const heads = defaultErHeads(source, target, elements);
  if (isOnLifeline(source, elements) && isOnLifeline(target, elements)) {
    // A sequence message: straight and synchronous, whatever the tool's routing.
    return insert({
      ...created,
      properties: {
        ...created.properties,
        routing: 'straight',
        startArrowhead: 'none',
        ...MESSAGE_KIND_STYLE.synchronous,
      },
    });
  }
  return insert(heads ? { ...created, properties: { ...created.properties, ...heads } } : created);
}

const NEXT_STEP_IGNORED_OBSTACLES: ReadonlySet<CanvasElement['type']> = new Set([
  'FRAME',
  'GROUP',
  'CONNECTOR',
  'FREEHAND',
]);

/**
 * Adds a copy of the source (same size and style, empty text) beside it, joined by a connector, then starts editing
 * the new step's text. One undo step. Returns null when the source cannot grow a step (read-only, locked, hidden,
 * rotated, or not a next-step type).
 */
export function addNextStep(sourceId: string, side: AnchorSide): CanvasElement | null {
  const context = newElementContext();
  if (!context) return null;
  const { elements } = canvas();
  const source = elements[sourceId];
  if (!source || !source.visible || source.rotation !== 0) return null;
  if (!isNextStepSource(source.type) || isEffectivelyLocked(elements, sourceId)) return null;

  const obstacles = orderedElements()
    .filter((e) => e.visible && e.id !== sourceId && !NEXT_STEP_IGNORED_OBSTACLES.has(e.type))
    .map((e) => boundingRect(toBox(e)));
  const rect = nextStepRect(
    { x: source.x, y: source.y, width: source.width, height: source.height },
    side,
    obstacles,
  );

  const [stepKey, connectorKey] = keysAbove(orderedElements(), 2) as [string, string];
  const created = createElement(source.type as BoxElementType, rect, {
    ...context,
    orderKey: stepKey,
  });
  const step = {
    ...created,
    properties: { ...source.properties, text: '' },
    parentId: source.parentId,
  } as CanvasElement;

  const targetSide = oppositeSide(side);
  const from = anchorPoint(toBox(source), side);
  const to = anchorPoint(toBox(step), targetSide);
  const unplaced = createConnectorElement(
    { elementId: source.id, anchor: side, ...from },
    { elementId: step.id, anchor: targetSide, ...to },
    { ...context, orderKey: connectorKey },
  );
  // Like a hand-drawn connector, it joins the frame it lies in (never a group).
  const connectorFrame = frameMembership(
    { ...elements, [step.id]: step, [unplaced.id]: unplaced },
    [...canvas().order, step.id, unplaced.id],
    [unplaced.id],
  ).get(unplaced.id);
  const connector = connectorFrame ? { ...unplaced, parentId: connectorFrame } : unplaced;

  canvas().add([step, connector]);
  selection().select([step.id]);
  const tools = useToolStore.getState();
  tools.setTool('select');
  tools.setInteraction({ mode: 'EDITING_TEXT', elementId: step.id });
  revealRect(rect);
  return step;
}

/** Keep the new step this far from the screen edge when it is panned into view (screen px). */
const REVEAL_MARGIN = 48;

/** Pans the viewport the minimal distance so `rect` (world) lies inside the screen with a margin; no-op when it does. */
function revealRect(rect: Rect): void {
  const { viewport, screen, pan } = useViewportStore.getState();
  if (screen.width <= 0 || screen.height <= 0) return;
  const topLeft = worldToScreen({ x: rect.x, y: rect.y }, viewport);
  const right = topLeft.x + rect.width * viewport.zoom;
  const bottom = topLeft.y + rect.height * viewport.zoom;
  const shift = (start: number, end: number, size: number): number => {
    // A step larger than the screen keeps its start edge visible.
    if (end - start > size - 2 * REVEAL_MARGIN) return REVEAL_MARGIN - start;
    if (start < REVEAL_MARGIN) return REVEAL_MARGIN - start;
    if (end > size - REVEAL_MARGIN) return size - REVEAL_MARGIN - end;
    return 0;
  };
  const delta = {
    x: shift(topLeft.x, right, screen.width),
    y: shift(topLeft.y, bottom, screen.height),
  };
  if (delta.x !== 0 || delta.y !== 0) pan(delta);
}

/** Moves one end of a connector: attaches it to the element under `point`, or leaves it free there. */
export function moveConnectorEnd(id: string, end: 'source' | 'target', point: Point): void {
  const connector = canvas().elements[id];
  if (connector?.type !== 'CONNECTOR') return;
  const other = end === 'source' ? connector.properties.target : connector.properties.source;
  const { elements } = canvas();
  // Dragging an end attaches to whole elements, so it never lands on the other end's element — except a message end
  // on a lifeline, which attaches at the new height (also on its own lifeline: a self-message).
  const onLifeline =
    other.lifelineY !== undefined && elements[other.elementId ?? '']?.type === 'LIFELINE';
  const elementId = attachableElementAt(point, other.elementId, !onLifeline);
  const lifelineY = elementId ? lifelineYAt(elementId, point) : null;
  const endpoint: ConnectorEndpoint = {
    elementId,
    anchor: 'auto',
    x: point.x,
    y: point.y,
    ...(lifelineY !== null ? { lifelineY } : {}),
  };
  const [source, target] = end === 'source' ? [endpoint, other] : [other, endpoint];
  if (!canConnect(source, target, elements)) return;
  updateElements({ [id]: { properties: { [end]: endpoint } } });
}

/** Deletes pen and highlighter strokes within `radius` of `point` (world units). */
export function eraseStrokesAt(point: Point, radius: number): void {
  if (!canEdit()) return;
  const hits = orderedElements().filter((element) => {
    if (element.type !== 'FREEHAND' || element.locked || !element.visible) return false;
    const reach = element.properties.strokeWidth / 2 + radius;
    if (!hitTestBox(point, toBox(element), 'rect', reach)) return false;
    return distanceToPolyline(toLocal(point, toBox(element)), element.properties.points) <= reach;
  });
  if (hits.length === 0) return;
  removeElements(hits.map((e) => e.id));
}

/** Removes elements with their members, and groups left empty (one change). */
function removeElements(ids: readonly string[]): void {
  if (ids.length === 0) return;
  canvas().remove([...removalSet(canvas().elements, ids)]);
  selection().retain(new Set(canvas().order));
}

export function updateElements(patches: Record<string, ElementPatch>): void {
  if (!canEdit()) return;
  const { elements } = canvas();
  const allowed: Record<string, ElementPatch> = {};
  for (const [id, patch] of Object.entries(patches)) {
    const element = elements[id];
    if (!element) continue;
    // Locked elements only accept the unlock itself.
    const unlockOnly = Object.keys(patch).length === 1 && patch.locked !== undefined;
    if (isEffectivelyLocked(elements, id) && !unlockOnly) continue;
    allowed[id] = patch;
  }
  if (Object.keys(allowed).length > 0) canvas().update(allowed);
}

/** Applies a style patch to the selection; selected groups pass it on to their members. */
export function updateSelection(patch: ElementPatch | ((e: CanvasElement) => ElementPatch)): void {
  const { elements } = canvas();
  const patches: Record<string, ElementPatch> = {};
  const targets = withDescendants(
    elements,
    editableSelection().map((e) => e.id),
  );
  for (const id of targets) {
    const element = elements[id]!;
    if (element.type === 'GROUP') continue;
    // Members of a selected frame keep their own style.
    if (!selection().selectedIds.includes(id) && !insideSelectedGroup(id)) continue;
    patches[id] = typeof patch === 'function' ? patch(element) : patch;
  }
  updateElements(patches);
}

function insideSelectedGroup(id: string): boolean {
  const selected = new Set(selection().selectedIds);
  for (const ancestor of ancestorsOf(canvas().elements, id)) {
    if (ancestor.type !== 'GROUP') return false;
    if (selected.has(ancestor.id)) return true;
  }
  return false;
}

export function setSelectionLocked(locked: boolean): void {
  if (!canEdit()) return;
  const patches: Record<string, ElementPatch> = {};
  for (const element of selectedElements()) patches[element.id] = { locked };
  canvas().update(patches);
}

/** Deletes the selection; groups and frames go with their members (spec 10.13 cascade policy). */
export function deleteSelection(): void {
  removeElements(editableSelection().map((e) => e.id));
}

export function deleteElement(id: string): void {
  if (!canEdit()) return;
  removeElements([id]);
}

export function duplicateSelection(): void {
  const source = canEdit() ? selectedElements() : [];
  if (source.length === 0) return;
  const { elements } = canvas();
  const ids = withDescendants(
    elements,
    source.map((e) => e.id),
  );
  const copies = cloneElements(
    orderedElements().filter((e) => ids.has(e.id)),
    { x: DUPLICATE_OFFSET, y: DUPLICATE_OFFSET },
    'keep',
  );
  if (copies.length === 0) return;
  canvas().add(copies.map((c) => c.element));
  const roots = new Set(source.map((e) => e.id));
  selection().select(copies.filter((c) => roots.has(c.sourceId)).map((c) => c.element.id));
}

/**
 * Copies of `originals` (in order) with fresh ids, moved by `offset`, on top of the board. Parents inside the set
 * follow the copies; parents outside it are kept (`keep`: duplicating inside a group or frame) or dropped
 * (`detach`: pasting). Connector ends attached to copied elements follow the copies; other attached ends stay
 * (`keep`) or become free ends (`detach`).
 */
export function cloneElements(
  originals: readonly CanvasElement[],
  offset: Point,
  outside: 'keep' | 'detach',
): { sourceId: string; element: CanvasElement }[] {
  const session = canvas().session;
  if (!session || originals.length === 0) return [];
  const { elements } = canvas();
  const keys = keysAbove(orderedElements(), originals.length);
  const now = new Date().toISOString();
  const newIds = new Map(originals.map((element) => [element.id, crypto.randomUUID()]));
  return originals.map((element, index) => {
    const parentId =
      element.parentId === null
        ? null
        : (newIds.get(element.parentId) ??
          (outside === 'keep' && elements[element.parentId] ? element.parentId : null));
    const copy: CanvasElement = {
      ...structuredClone(element),
      id: newIds.get(element.id)!,
      boardId: session.boardId,
      x: element.x + offset.x,
      y: element.y + offset.y,
      orderKey: keys[index]!,
      parentId,
      locked: false,
      version: 1,
      createdBy: session.userId,
      updatedBy: session.userId,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };
    if (copy.type === 'CONNECTOR') {
      for (const end of [copy.properties.source, copy.properties.target]) {
        if (end.elementId && newIds.has(end.elementId)) end.elementId = newIds.get(end.elementId)!;
        else if (end.elementId && (outside === 'detach' || !elements[end.elementId])) {
          // A free end has no column to follow.
          end.elementId = null;
          delete end.columnId;
        }
        end.x += offset.x;
        end.y += offset.y;
      }
    }
    return { sourceId: element.id, element: copy };
  });
}

/** Moves the selection (groups and frames with their members), then updates frame membership. */
export function moveSelection(dx: number, dy: number): void {
  translateElements(
    editableSelection().map((e) => e.id),
    dx,
    dy,
  );
}

/** Moves `ids` with their members by (dx, dy) and updates frame membership — one change. */
export function translateElements(ids: readonly string[], dx: number, dy: number): void {
  if (dx === 0 && dy === 0) return;
  translateEach(new Map(ids.map((id) => [id, { x: dx, y: dy }])));
}

/** Moves each item (with its members) by its own delta and updates frame membership — one change. */
export function translateEach(moves: ReadonlyMap<string, Point>): void {
  if (!canEdit() || moves.size === 0) return;
  const { elements } = canvas();
  const patches: Record<string, ElementPatch> = {};
  for (const [root, delta] of moves) {
    for (const id of withDescendants(elements, [root])) {
      const element = elements[id]!;
      if (patches[id] || element.type === 'CONNECTOR' || isEffectivelyLocked(elements, id))
        continue;
      patches[id] = { x: element.x + delta.x, y: element.y + delta.y };
    }
  }
  // Membership is evaluated at the new positions.
  const moved: Record<string, CanvasElement> = { ...elements };
  for (const [id, patch] of Object.entries(patches)) {
    moved[id] = { ...moved[id]!, x: patch.x!, y: patch.y! };
  }
  for (const [id, parentId] of frameMembership(moved, canvas().order, moves.keys())) {
    if (!isEffectivelyLocked(elements, id)) patches[id] = { ...patches[id], parentId };
  }
  updateElements(patches);
}

export function nudgeSelection(dx: number, dy: number): void {
  moveSelection(dx, dy);
}

export function reorderSelection(action: ReorderAction): void {
  const ids = editableSelection().map((e) => e.id);
  if (ids.length === 0) return;
  const changes = reorder(orderedElements(), ids, action);
  if (changes.size > 0) canvas().setOrderKeys(changes);
}

/** Selects every top-level item (whole groups and frames with their contents). */
export function selectAll(): void {
  selection().select(
    orderedElements()
      .filter((e) => e.visible && e.parentId === null)
      .map((e) => e.id),
  );
}

/**
 * Right click: the context menu acts on the clicked item — it is selected unless it already belongs to the selection
 * (then the whole selection stays). A right click on empty canvas clears the selection.
 */
export function selectForContextMenu(targetId: string | null): void {
  if (!targetId) {
    selection().clear();
    return;
  }
  const { elements } = canvas();
  if (!elements[targetId]) return;
  if (!isWithinSelection(elements, targetId, selection().selectedIds)) {
    selection().select([outermostGroup(elements, targetId)]);
  }
}

/** Commenting needs its own permission (commenters cannot edit); every other tool besides select and hand needs edit. */
export function setTool(tool: ToolId): void {
  if (tool === 'comment') {
    if (!canComment()) return;
  } else if (!canEdit() && tool !== 'select' && tool !== 'hand') return;
  useToolStore.getState().setTool(tool);
}

/**
 * Escape: stop a playing video, leave the current gesture, close an open comment composer or thread, then the
 * selection, then the active tool.
 */
export function cancel(): void {
  const media = useMediaStore.getState();
  if (media.playingId) {
    media.stop();
    return;
  }
  const tools = useToolStore.getState();
  if (tools.interaction.mode !== 'IDLE') {
    tools.setInteraction(IDLE);
    return;
  }
  const comments = useCommentComposerStore.getState();
  if (comments.anchor || comments.openThreadId) {
    comments.close();
    comments.closeThread();
    return;
  }
  if (selection().selectedIds.length > 0) {
    selection().clear();
    return;
  }
  tools.setTool('select');
}

export function contentBounds(): Rect | null {
  return unionRects(orderedElements().map((e) => boundingRect(toBox(e))));
}

export function zoomToContent(): void {
  useViewportStore.getState().fit(contentBounds());
}

/**
 * Ends text editing: empty text elements are removed, everything else keeps the new text. Text elements also take
 * `contentHeight` (their measured content height), so wrapped lines are never clipped.
 */
export function commitText(id: string, text: string, contentHeight?: number): void {
  const element = canvas().elements[id];
  const tools = useToolStore.getState();
  if (tools.interaction.mode === 'EDITING_TEXT' && tools.interaction.elementId === id) {
    tools.setInteraction(IDLE);
  }
  if (!element || !canEdit()) return;
  if (element.type === 'FRAME') {
    const title = text.trim().slice(0, FRAME_TITLE_MAX_LENGTH);
    if (title !== element.properties.title) updateElements({ [id]: { properties: { title } } });
    return;
  }
  const current = textOf(element);
  // Entity and class names and lines commit through their own commands, not as `text`.
  if (current === null || element.type === 'ENTITY' || element.type === 'UML_CLASS') return;
  if (element.type === 'TEXT' && text.trim() === '') {
    deleteElement(id);
    return;
  }
  const patch: ElementPatch = {};
  if (text !== current) patch.properties = { text };
  if (
    element.type === 'TEXT' &&
    contentHeight !== undefined &&
    Math.abs(contentHeight - element.height) > 0.5
  ) {
    patch.height = contentHeight;
  }
  if (Object.keys(patch).length > 0) updateElements({ [id]: patch });
}

/**
 * Double click: edit the element's text (or a frame's title) unless it is locked, has no text, or the board is
 * read-only.
 */
export function startTextEditing(id: string): void {
  const element = canvas().elements[id];
  if (!element || isEffectivelyLocked(canvas().elements, id) || !canEdit()) return;
  if (!isTextElementType(element.type) && element.type !== 'FRAME') return;
  selection().select([id]);
  useToolStore.getState().setInteraction({ mode: 'EDITING_TEXT', elementId: id });
}

/** Double click on a connector: edit the label slot nearest the click. */
export function startConnectorLabelEditing(id: string, slot: ConnectorLabelSlot): void {
  const element = canvas().elements[id];
  if (element?.type !== 'CONNECTOR' || isEffectivelyLocked(canvas().elements, id) || !canEdit()) {
    return;
  }
  selection().select([id]);
  useToolStore.getState().setInteraction({ mode: 'EDITING_LABEL', elementId: id, slot });
}

/** Ends label editing; changes only the edited slot (one undo step), and nothing if the text is unchanged. */
export function commitConnectorLabel(id: string, slot: ConnectorLabelSlot, text: string): void {
  const tools = useToolStore.getState();
  const editing = tools.interaction;
  if (editing.mode === 'EDITING_LABEL' && editing.elementId === id && editing.slot === slot) {
    tools.setInteraction(IDLE);
  }
  const element = canvas().elements[id];
  if (element?.type !== 'CONNECTOR' || !canEdit()) return;
  const label = text.trimEnd().slice(0, CONNECTOR_LABEL_MAX_LENGTH);
  if (label === connectorLabel(element.properties, slot)) return;
  updateElements({ [id]: { properties: { [CONNECTOR_LABEL_FIELD[slot]]: label } } });
}

/** Opens the in-place entity editor on the header (`'name'`) or a column cell. */
export function startEntityEditing(id: string, target: EntityEditTarget): void {
  const element = canvas().elements[id];
  if (element?.type !== 'ENTITY' || isEffectivelyLocked(canvas().elements, id) || !canEdit()) {
    return;
  }
  selection().select([id]);
  useToolStore.getState().setInteraction({ mode: 'EDITING_ENTITY', elementId: id, target });
}

/** Opens the in-place class editor on the name, a member, or a new member to insert. */
export function startUmlClassEditing(id: string, target: UmlClassEditTarget): void {
  const element = canvas().elements[id];
  if (element?.type !== 'UML_CLASS' || isEffectivelyLocked(canvas().elements, id) || !canEdit()) {
    return;
  }
  selection().select([id]);
  useToolStore.getState().setInteraction({ mode: 'EDITING_UML_CLASS', elementId: id, target });
}

/** Opens the in-place name editor of a lifeline. */
export function startLifelineEditing(id: string): void {
  const element = canvas().elements[id];
  if (element?.type !== 'LIFELINE' || isEffectivelyLocked(canvas().elements, id) || !canEdit()) {
    return;
  }
  selection().select([id]);
  useToolStore.getState().setInteraction({ mode: 'EDITING_LIFELINE', elementId: id });
}

/** Adds an activation bar centred on the world point's height (one undo step); false when nothing was added. */
export function addActivationAt(id: string, point: Point): boolean {
  const element = canvas().elements[id];
  if (element?.type !== 'LIFELINE' || !canEdit()) return false;
  const { activations } = element.properties;
  if (activations.length >= LIFELINE_MAX_ACTIVATIONS) return false;
  const bar = activationAround(element, point.y - element.y, newUmlMemberId());
  if (!bar) return false;
  breakUndoMerge();
  updateElements({ [id]: { properties: { activations: [...activations, bar] } } });
  breakUndoMerge();
  return true;
}

/**
 * Double click: selects inside a selected group; otherwise edits text (or a frame title, or the entity cell under
 * `point`, in world coordinates), plays a video card in place, or opens a link card in a new tab.
 */
/** Opens the in-place name editor of a pool lane (spec 8b.5). */
export function startLaneEditing(id: string, laneId: string): void {
  const element = canvas().elements[id];
  if (element?.type !== 'FRAME' || isEffectivelyLocked(canvas().elements, id) || !canEdit()) return;
  if (!element.properties.lanes?.some((lane) => lane.id === laneId)) return;
  selection().select([id]);
  useToolStore.getState().setInteraction({ mode: 'EDITING_LANE', elementId: id, laneId });
}

export function activateElement(id: string, point?: Point): void {
  // A double-click that ends the click creating an element (the create tool has just opened its editor, or another
  // gesture is running) must not start editing what lies underneath, e.g. the pool the new task was placed in. Inside
  // the element being edited it still moves the editor (another entity cell or class line).
  const { interaction } = useToolStore.getState();
  if (interaction.mode !== 'IDLE' && !isEditingElement(interaction, id)) return;
  const { elements } = canvas();
  const element = elements[id];
  if (!element) return;
  if (outermostGroup(elements, id) !== id && !selection().selectedIds.includes(id)) {
    selection().select([selectionTarget(elements, id, selection().selectedIds)]);
    return;
  }
  if (element.type === 'LINK') {
    if (element.properties.embed) useMediaStore.getState().play(id);
    else window.open(element.properties.url, '_blank', 'noopener,noreferrer');
    return;
  }
  if (element.type === 'ENTITY') {
    const cell = point ? entityCellAt(element, point) : null;
    if (cell === 'header') {
      startEntityEditing(id, 'name');
      return;
    }
    const column = cell ? element.properties.columns[cell.row] : undefined;
    if (cell && column) startEntityEditing(id, { columnId: column.id, cell: cell.cell });
    return;
  }
  if (element.type === 'LIFELINE') {
    // The head renames; the line adds an activation bar there.
    const part = point ? lifelinePartAt(element, point) : 'head';
    if (part === 'head' || part === null || !point) startLifelineEditing(id);
    else if (!isEffectivelyLocked(elements, id)) addActivationAt(id, point);
    return;
  }
  if (element.type === 'FRAME' && point) {
    const laneId = laneHeaderAt(element, point);
    if (laneId) {
      startLaneEditing(id, laneId);
      return;
    }
  }
  if (element.type === 'UML_CLASS') {
    const part = point ? umlClassPartAt(element, point) : null;
    if (part === 'name' || part === null) startUmlClassEditing(id, 'name');
    else if ('memberId' in part) startUmlClassEditing(id, part);
    // An empty spot of a compartment adds a member at its end.
    else startUmlClassEditing(id, { insertInto: part.section, after: null });
    return;
  }
  startTextEditing(id);
}
