export type { Box, HitShape, HitTarget, Point, Rect, Size, Viewport, ZoomLimits } from './types.js';
export {
  DEFAULT_ZOOM_LIMITS,
  IDENTITY_VIEWPORT,
  clampZoom,
  panBy,
  screenToWorld,
  visibleWorldRect,
  worldToScreen,
  zoomAt,
  zoomBy,
  zoomToFit,
} from './viewport.js';
export {
  boundingRect,
  boxCenter,
  boxCorners,
  expandRect,
  normalizeRotation,
  rectContainsPoint,
  rectContainsRect,
  rectFromPoints,
  rectsIntersect,
  rotatePoint,
  toLocal,
  unionRects,
} from './geometry.js';
export {
  parallelogramSlant,
  polygonPoints,
  preparationDepth,
  subprocessInset,
} from './flowchart.js';
export { hitTestBox, idsInRect, topmostHit } from './hit-test.js';
export {
  applyScale,
  constrainTransformBox,
  resizeKeepingRatio,
  rotateAroundCenter,
  snapRotation,
  snapToGrid,
  translateBox,
} from './transform.js';
export {
  MAX_ORDER_KEY_LENGTH,
  compareByOrder,
  compareOrderKeys,
  keyAbove,
  keysAbove,
  rebalanceOrder,
  reorder,
  sortByOrder,
  type Ordered,
  type ReorderAction,
} from './ordering.js';
export { cullRegion, cullTargets, gridLines, gridSpacing, SceneIndex } from './scene.js';
export {
  distanceToPolyline,
  distanceToSegment,
  flatToPoints,
  pointsBounds,
  pointsToFlat,
  scaleFlatPoints,
  simplifyPolyline,
} from './polyline.js';
export {
  entityHeight,
  entityLayout,
  entityRowAt,
  entityRowRect,
  type EntityLayout,
} from './entity.js';
export {
  umlClassHeight,
  umlClassHitAt,
  umlClassLayout,
  umlClassRowRect,
  type UmlClassHit,
  type UmlClassLayout,
  type UmlClassSectionId,
  type UmlClassShape,
} from './uml-class.js';
export {
  ACTIVATION_WIDTH,
  activationAt,
  lifelineAnchorY,
  lifelineLayout,
  lifelineRow,
  type LifelineLayout,
} from './lifeline.js';
export {
  ORTHOGONAL_MARGIN,
  anchorPoint,
  connectorBounds,
  connectorRoute,
  isSelfLoop,
  resolveConnector,
  routeBounds,
  selfLoopRoute,
  type Anchor,
  type AnchorSide,
  type ConnectorEnd,
  type ConnectorRoute,
  type ConnectorRouting,
  type ResolvedConnector,
} from './connector.js';
export {
  alignRects,
  distributeRects,
  type AlignMode,
  type DistributeAxis,
  type Placed,
} from './align.js';
export { snapRectToGrid, snapToElements, type SnapGuide, type SnapResult } from './snapping.js';
export {
  LABEL_END_DISTANCE,
  LABEL_SIDE_OFFSET,
  flattenRoute,
  labelPosition,
  nearestLabelSlot,
  outwardDirection,
  pointAtDistance,
  polylineLength,
  trimPolyline,
  type LabelSlot,
} from './connector-path.js';
export {
  arrowheadGeometry,
  arrowheadSize,
  type ArrowheadGeometry,
  type ArrowheadKind,
  type HeadFill,
  type HeadPrimitive,
} from './arrowheads.js';
export { NEXT_STEP_GAP, NEXT_STEP_MAX_TRIES, nextStepRect, oppositeSide } from './next-step.js';
export * from './pool.js';
