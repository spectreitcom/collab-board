import {
  expandRect,
  type Rect,
  rectsIntersect,
  visibleWorldRect,
  worldToScreen,
} from '@board/canvas-engine';
import { type BranchConnector, childrenOf } from '@board/mindmap-engine';
import type Konva from 'konva';
import type { KonvaEventObject } from 'konva/lib/Node';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Layer, Line, Stage } from 'react-konva';

import { resolveWheel } from '~/features/canvas/utils/wheel';

import { type MapGesture, useMapPointer } from '../hooks/use-map-pointer';
import { branchLineBounds, lineWidthOf, taperedPoints } from '../model/branch-line';
import {
  addChildTopic,
  cancelEditingTopic,
  commitTopicTitle,
  toggleTopicCollapsed,
} from '../model/mindmap-commands';
import { topicPadding } from '../model/measure-topic';
import { MAP_COLORS } from '../model/topic-theme';
import type { MapLayout } from '../model/use-layout';
import { useMapViewportStore } from '../stores/map-viewport-store';
import { subscribeMindMapChanges, useMindMapStore } from '../stores/mindmap-store';
import { useSidePanelStore } from '../stores/side-panel-store';
import { useStructureToolStore } from '../stores/structure-tool-store';
import { BoundaryLayer } from './boundary-layer';
import { DragPreview } from './drag-preview';
import { backgroundPatternStyle } from './map-background';
import { RelationshipHandles } from './relationship-handles';
import { RelationshipLayer } from './relationship-layer';
import { StructureEditorOverlay } from './structure-editor-overlay';
import { SummaryLayer } from './summary-layer';
import { TopicContextMenu } from './topic-context-menu';
import { TopicEditorOverlay } from './topic-editor-overlay';
import { TopicNode } from './topic-node';

/** Extra world margin (screen px) drawn around the visible area, so panning does not show popping boxes. */
const CULL_MARGIN = 200;

/** The note icon on a topic: selects the topic and opens its note in the side panel. */
function openTopicNote(id: string): void {
  useMindMapStore.getState().select([id], id);
  useSidePanelStore.getState().openNote();
}

/** The link icon on a topic: the stored http(s) URL in a new tab, without access to this page. */
function openTopicLink(url: string): void {
  window.open(url, '_blank', 'noopener,noreferrer');
}

/** A branch line in the style of the topic it leads into; root → main lines taper when `taperedBranches` is on. */
export function BranchLine({ map, connector }: { map: MapLayout; connector: BranchConnector }) {
  const style = map.styles.get(connector.to);
  const color = style?.lineColor ?? MAP_COLORS.connector;
  const width = lineWidthOf(map, connector);
  const outline = taperedPoints(map, connector);
  if (outline) {
    if (outline.length === 0) return null;
    return <Line points={outline} closed fill={color} />;
  }
  return (
    <Line
      points={connector.points}
      bezier={connector.lineStyle === 'CURVED'}
      stroke={color}
      strokeWidth={width}
    />
  );
}

/**
 * The map on a Konva stage (spec "Editor (web)"): boundaries, branches, summary brackets, relationships and topic boxes
 * of the visible tree and the floating topics (everything outside the viewport is culled), the drag and selection previews and the title editor. Wheel pans, Mod + wheel zooms around
 * the pointer; the map is fitted and centred on load and when a focus starts (leaving one centres its topic), and
 * the selected topic is kept on screen.
 */
export function MapView({ map }: { map: MapLayout }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Konva.Stage>(null);
  const mapRef = useRef(map);
  useLayoutEffect(() => {
    mapRef.current = map;
  });
  const viewport = useMapViewportStore((s) => s.viewport);
  const screen = useMapViewportStore((s) => s.screen);
  const ready = screen.width > 0 && screen.height > 0;

  const focusMap = useCallback(() => containerRef.current?.focus({ preventScroll: true }), []);
  const { gesture, onPointerDown, onDblClick } = useMapPointer(stageRef, mapRef, focusMap);
  const connecting = useStructureToolStore((s) => s.relationshipFrom !== null);

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const update = () =>
      useMapViewportStore
        .getState()
        .setScreen({ width: element.clientWidth, height: element.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Fit and centre once the screen size is known.
  const fitted = useRef(false);
  useEffect(() => {
    if (!ready || fitted.current) return;
    fitted.current = true;
    useMapViewportStore.getState().fit(map.layout.bounds);
  }, [ready, map.layout.bounds]);

  // Entering or changing the focus lays out another tree: it is fitted and centred like a new map. Leaving it centres
  // the former focus topic at the current zoom (fitting a large map would zoom far out).
  const focusId = useMindMapStore((s) => s.focusId);
  const shownFocus = useRef(focusId);
  useEffect(() => {
    if (shownFocus.current === focusId || !ready) return;
    const former = shownFocus.current;
    shownFocus.current = focusId;
    const viewport = useMapViewportStore.getState();
    const box =
      focusId === null && former !== null ? mapRef.current.layout.boxes.get(former) : undefined;
    if (box) viewport.centre(box);
    else viewport.fit(mapRef.current.layout.bounds);
  }, [focusId, ready]);

  // The selected topic is brought on screen when the selection moves or a local edit changed the map (a new or
  // moved topic) — not on every relayout, so remote changes and folding never pull the view away from the user.
  const revealPending = useRef(false);
  const [revealRequest, setRevealRequest] = useState(0);
  useEffect(() => {
    const request = () => {
      revealPending.current = true;
      setRevealRequest((n) => n + 1);
    };
    const stopSelection = useMindMapStore.subscribe((state, previous) => {
      if (state.primary !== previous.primary) request();
    });
    const stopChanges = subscribeMindMapChanges(request);
    return () => {
      stopSelection();
      stopChanges();
    };
  }, []);
  useEffect(() => {
    if (!revealPending.current || !ready || !fitted.current) return;
    const primary = useMindMapStore.getState().primary;
    const box = primary ? map.layout.boxes.get(primary) : undefined;
    // A topic just created appears in the next layout: the request waits for it.
    if (primary && !box) return;
    revealPending.current = false;
    if (box) useMapViewportStore.getState().reveal(box);
  }, [ready, map, revealRequest]);

  const onWheel = (event: KonvaEventObject<WheelEvent>) => {
    event.evt.preventDefault();
    const anchor = stageRef.current?.getPointerPosition();
    if (!anchor) return;
    const store = useMapViewportStore.getState();
    const action = resolveWheel(event.evt);
    if (action.type === 'zoom') store.zoomAtPoint(anchor, action.factor);
    else store.pan({ x: action.dx, y: action.dy });
  };

  return (
    <>
      <TopicContextMenu>
        <div
          ref={containerRef}
          tabIndex={-1}
          data-testid="mindmap-canvas"
          aria-label="Mind map"
          className="absolute inset-0 touch-none outline-none select-none"
          style={{
            cursor: gesture.panning ? 'grabbing' : connecting ? 'crosshair' : 'default',
            backgroundColor: map.theme.background,
            ...backgroundPatternStyle(
              map.appearance.backgroundPattern,
              map.theme.patternColor,
              viewport,
            ),
          }}
        >
          {ready ? (
            <Stage
              ref={stageRef}
              width={screen.width}
              height={screen.height}
              x={viewport.x}
              y={viewport.y}
              scaleX={viewport.zoom}
              scaleY={viewport.zoom}
              onPointerDown={onPointerDown}
              onDblClick={onDblClick}
              onWheel={onWheel}
            >
              <MapLayers
                map={map}
                view={expandRect(visibleWorldRect(viewport, screen), CULL_MARGIN / viewport.zoom)}
                zoom={viewport.zoom}
                gesture={gesture}
              />
            </Stage>
          ) : null}
        </div>
      </TopicContextMenu>
      {/* Outside the menu trigger: right clicks in the field get the browser's text menu. */}
      <TitleEditor map={map} onDone={focusMap} />
      <StructureEditorOverlay map={map} onDone={focusMap} />
    </>
  );
}

function MapLayers({
  map,
  view,
  zoom,
  gesture,
}: {
  map: MapLayout;
  view: Rect;
  zoom: number;
  gesture: MapGesture;
}) {
  const selection = useMindMapStore((s) => s.selection);
  const topics = useMindMapStore((s) => s.topics);
  const canEdit = useMindMapStore((s) => s.session?.canEdit ?? false);
  const selected = new Set(selection);
  const drag = gesture.drag;

  return (
    <>
      <Layer>
        <BoundaryLayer map={map} view={view} />
      </Layer>
      <Layer listening={false}>
        {map.layout.connectors
          .filter((connector) => rectsIntersect(branchLineBounds(map, connector), view))
          .map((connector) => (
            <BranchLine key={connector.to} map={map} connector={connector} />
          ))}
        <SummaryLayer map={map} view={view} />
      </Layer>
      <Layer>
        <RelationshipLayer map={map} view={view} preview={gesture.handle} />
        {[...map.layout.boxes].map(([id, box]) => {
          const topic = topics[id];
          const style = map.styles.get(id);
          const content = map.contents.get(id);
          if (!topic || !style || !content || !rectsIntersect(box, view)) return null;
          return (
            <TopicNode
              key={id}
              id={id}
              x={box.x}
              y={box.y}
              width={box.width}
              height={box.height}
              side={box.side}
              treeIndent={map.layoutOptions.levelGap.TREE}
              topic={topic}
              style={style}
              content={content}
              selected={selected.has(id)}
              dimmed={drag?.id === id}
              hiddenCount={map.hidden.get(id) ?? 0}
              foldable={id !== map.visible.rootId && childrenOf(map.visible, id).length > 0}
              canEdit={canEdit}
              onToggleFold={toggleTopicCollapsed}
              onAddChild={addChildTopic}
              onOpenNote={openTopicNote}
              onOpenLink={openTopicLink}
            />
          );
        })}
        <RelationshipHandles map={map} zoom={zoom} preview={gesture.handle} />
      </Layer>
      <Layer listening={false}>
        <DragPreview map={map} gesture={gesture} zoom={zoom} />
      </Layer>
    </>
  );
}

/** The title textarea over the title of the topic being edited; focus returns to the map when editing ends. */
function TitleEditor({ map, onDone }: { map: MapLayout; onDone: () => void }) {
  const editing = useMindMapStore((s) => s.editing);
  const topic = useMindMapStore((s) => (editing ? s.topics[editing.id] : undefined));
  const viewport = useMapViewportStore((s) => s.viewport);
  const box = editing ? map.layout.boxes.get(editing.id) : undefined;
  const style = editing ? map.styles.get(editing.id) : undefined;
  const content = editing ? map.contents.get(editing.id) : undefined;
  if (!editing || !topic || !box || !style || !content) return null;
  // The field covers the title with a margin of the box padding (markers, image and labels stay visible).
  const padding = topicPadding(content.font.size);
  const origin = worldToScreen(
    { x: box.x + content.title.x - padding.x, y: box.y + content.title.y - padding.y },
    viewport,
  );
  return (
    <TopicEditorOverlay
      key={`${editing.id}:${editing.initialText ?? ''}`}
      title={topic.title}
      {...(editing.initialText === undefined ? {} : { initialText: editing.initialText })}
      font={content.font}
      textAlign={style.textAlign}
      underline={style.underline}
      strikethrough={style.strikethrough}
      color={style.textColor}
      background={
        style.shape === 'NONE' || style.shape === 'UNDERLINE' ? map.theme.background : style.fill
      }
      padding={padding}
      maxTextWidth={content.titleMaxWidth}
      rect={{
        x: origin.x,
        y: origin.y,
        width: (content.title.width + padding.x * 2) * viewport.zoom,
        height: (content.title.height + padding.y * 2) * viewport.zoom,
      }}
      zoom={viewport.zoom}
      onCommit={(title, then, source) => {
        commitTopicTitle(editing.id, title, then);
        // After a blur the focus stays where the user moved it (a toolbar control, another field).
        if (source === 'keyboard') onDone();
      }}
      onCancel={() => {
        cancelEditingTopic();
        onDone();
      }}
    />
  );
}
