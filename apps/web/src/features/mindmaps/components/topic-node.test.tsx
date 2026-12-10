import type { TopicStyle } from '@board/contracts';
import {
  NO_INHERITED_LINE,
  resolveTopicStyle,
  THEMES,
  type TopicStyleOverride,
} from '@board/mindmap-engine';
import { act, cleanup, render } from '@testing-library/react';
import Konva from 'konva';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Layer, Stage } from 'react-konva';

import { layoutTopic } from '../model/measure-topic';
import { shapeOutline } from '../model/topic-shapes';
import { FONT_STACKS } from '../model/topic-theme';
import { BOARD, fakeCanvasContext, topic } from '../test-fixtures';
import { TopicNode } from './topic-node';

const asset = vi.hoisted((): { status: 'error' | 'loading' } => ({ status: 'error' }));
vi.mock('~/lib/assets/asset-image', () => ({
  useAssetImage: () => ({ status: asset.status, image: null }),
}));

const styleOf = (override: TopicStyleOverride = {}) =>
  resolveTopicStyle({
    theme: THEMES.default,
    level: 'sub',
    depth: 2,
    branchIndex: null,
    branchColoring: 'NONE',
    lineWidthScale: 1,
    override,
    inheritedLine: NO_INHERITED_LINE,
  });

function renderTopic(
  options: {
    /** The topic's own style (resolved over the default theme). */
    override?: TopicStyle;
    image?: boolean;
    side?: 'RIGHT' | 'INDENT';
    hiddenCount?: number;
    treeIndent?: number;
    foldable?: boolean;
    selected?: boolean;
    canEdit?: boolean;
    onToggleFold?: (id: string) => void;
    onAddChild?: (id: string) => void;
  } = {},
) {
  const style = styleOf(options.override);
  const withImage = topic('a', BOARD, 'a0', {
    title: 'Topic',
    style: options.override ?? {},
    ...(options.image === false ? {} : { image: { assetId: BOARD, width: 180 } }),
  });
  const content = layoutTopic(withImage, style, null, 'MONO');
  render(
    <Stage width={400} height={400}>
      <Layer>
        <TopicNode
          id="a"
          x={0}
          y={0}
          width={content.width}
          height={content.height}
          side={options.side ?? 'RIGHT'}
          treeIndent={options.treeIndent ?? 48}
          topic={withImage}
          style={style}
          content={content}
          selected={options.selected ?? false}
          dimmed={false}
          hiddenCount={options.hiddenCount ?? 0}
          foldable={options.foldable ?? false}
          canEdit={options.canEdit ?? true}
          onToggleFold={options.onToggleFold ?? (() => undefined)}
          onAddChild={options.onAddChild ?? (() => undefined)}
          onOpenNote={() => undefined}
          onOpenLink={() => undefined}
        />
      </Layer>
    </Stage>,
  );
  return { stage: Konva.stages.at(-1)!, content };
}

describe('TopicNode', () => {
  beforeAll(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(fakeCanvasContext);
  });
  afterAll(() => vi.restoreAllMocks());
  afterEach(cleanup);

  it('draws a missing image as a grey box with a broken-image icon at the stored width', () => {
    asset.status = 'error';
    const { stage } = renderTopic();
    const icon = stage.findOne('.broken-image');
    expect(icon).toBeDefined();
    const placeholder = icon!.getParent()!.findOne('Rect')!;
    expect(placeholder.width()).toBe(180);
    expect(placeholder.height()).toBe(135);
  });

  it('draws a grey box without the icon while the image loads', () => {
    asset.status = 'loading';
    const { stage } = renderTopic();
    expect(stage.findOne('.broken-image')).toBeUndefined();
  });

  it('keeps the theme border width of old maps (1.5 px, solid)', () => {
    const { stage } = renderTopic({ image: false });
    const shape = stage.findOne<Konva.Rect>('.topic-shape')!;
    expect(shape.strokeWidth()).toBe(1.5);
    expect(shape.dash()).toBeUndefined();
  });

  it('draws a dashed border of the style width and an underlined title in the map font', () => {
    const { stage } = renderTopic({
      image: false,
      override: { borderWidth: 2, borderStyle: 'DASHED', underline: true, textAlign: 'LEFT' },
    });
    const shape = stage.findOne<Konva.Rect>('.topic-shape')!;
    expect(shape.strokeWidth()).toBe(2);
    expect(shape.dash()).toEqual([6, 4]);
    const title = stage.findOne<Konva.Text>('.topic-title')!;
    expect(title.textDecoration()).toBe('underline');
    expect(title.align()).toBe('left');
    expect(title.fontFamily()).toBe(FONT_STACKS.MONO);
  });

  it('draws a dotted border with round caps and a struck-through, underlined title', () => {
    const { stage } = renderTopic({
      image: false,
      override: { borderWidth: 4, borderStyle: 'DOTTED', underline: true, strikethrough: true },
    });
    const shape = stage.findOne<Konva.Rect>('.topic-shape')!;
    expect(shape.dash()).toEqual([4, 6]);
    expect(shape.lineCap()).toBe('round');
    expect(stage.findOne<Konva.Text>('.topic-title')!.textDecoration()).toBe(
      'underline line-through',
    );
  });

  it('draws no border at border width 0', () => {
    const { stage } = renderTopic({ image: false, override: { borderWidth: 0 } });
    expect(stage.findOne<Konva.Rect>('.topic-shape')!.strokeEnabled()).toBe(false);
  });

  it.each(['DIAMOND', 'HEXAGON', 'PARALLELOGRAM'] as const)(
    'draws a %s as a closed polygon of its outline',
    (shape) => {
      const { stage, content } = renderTopic({ image: false, override: { shape } });
      const line = stage.findOne<Konva.Line>('.topic-shape')!;
      expect(line.getClassName()).toBe('Line');
      expect(line.closed()).toBe(true);
      expect(line.points()).toEqual(shapeOutline(shape, content.width, content.height).points);
    },
  );

  it.each(['DIAMOND', 'HEXAGON', 'PARALLELOGRAM', 'CLOUD'] as const)(
    'a %s takes pointer events over its whole box, corners included',
    (shape) => {
      const { stage, content } = renderTopic({ image: false, override: { shape } });
      const hit = stage.findOne<Konva.Rect>('.topic-hit-area')!;
      expect(hit.getClassName()).toBe('Rect');
      expect(hit.fill()).toBe('transparent');
      expect(hit.listening()).toBe(true);
      expect([hit.x(), hit.y(), hit.width(), hit.height()]).toEqual([
        0,
        0,
        content.width,
        content.height,
      ]);
      // It is the topic's own child, below the outline.
      expect(hit.getParent()!.name()).toBe('topic');
      expect(hit.zIndex()).toBeLessThan(stage.findOne('.topic-shape')!.zIndex());
    },
  );

  it('UNDERLINE keeps the 2 px minimum of old maps, but an explicit border width is drawn as set', () => {
    const underline = (override: TopicStyle) => {
      const { stage } = renderTopic({
        image: false,
        override: { shape: 'UNDERLINE', ...override },
      });
      const line = stage.findOne<Konva.Line>('.topic-underline')!;
      cleanup();
      return line.strokeEnabled() ? line.strokeWidth() : 0;
    };
    // The theme border (1.5 px) on an old map: as before MM2b.
    expect(underline({})).toBe(2);
    expect(underline({ borderWidth: 1 })).toBe(1);
    expect(underline({ borderWidth: 4 })).toBe(4);
    expect(underline({ borderWidth: 0 })).toBe(0);
  });

  it.each([
    ['LEFT', 'left'],
    ['RIGHT', 'right'],
  ] as const)(
    'aligns a one-line title %s at the content edge when the image is wider',
    (textAlign, align) => {
      const { stage, content } = renderTopic({ override: { textAlign } });
      const image = content.image!;
      const title = stage.findOne<Konva.Text>('.topic-title')!;
      expect(title.align()).toBe(align);
      expect(content.lines).toHaveLength(1);
      expect(title.x()).toBeLessThanOrEqual(image.x);
      expect(title.x() + title.width()).toBeGreaterThanOrEqual(image.x + image.width);
      expect(Math.abs(title.x() - image.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(title.x() + title.width() - (image.x + image.width))).toBeLessThanOrEqual(1);
    },
  );

  it('draws a CLOUD from its outline path and a CAPSULE with round ends', () => {
    const cloud = renderTopic({ image: false, override: { shape: 'CLOUD' } });
    const path = cloud.stage.findOne<Konva.Path>('.topic-shape')!;
    expect(path.getClassName()).toBe('Path');
    expect(path.data()).toBe(shapeOutline('CLOUD', cloud.content.width, cloud.content.height).path);
    cleanup();

    const capsule = renderTopic({ image: false, override: { shape: 'CAPSULE' } });
    const rect = capsule.stage.findOne<Konva.Rect>('.topic-shape')!;
    expect(rect.cornerRadius()).toBe(capsule.content.height / 2);
  });

  it('puts the fold badge of a TREE topic in the middle of the actual indent', () => {
    const { stage, content } = renderTopic({
      image: false,
      side: 'INDENT',
      hiddenCount: 3,
      treeIndent: 28,
    });
    const badge = stage.findOne('.fold-badge')!;
    expect(badge.x()).toBe(14);
    expect(badge.y()).toBe(content.height);
  });

  describe('fold control', () => {
    const hover = (stage: Konva.Stage) => {
      stage.findOne('.topic')!.fire('mouseenter');
    };

    it('shows "−" on a hovered topic with children and folds it on click', () => {
      const onToggleFold = vi.fn();
      const { stage, content } = renderTopic({ image: false, foldable: true, onToggleFold });
      expect(stage.findOne('.fold-control')).toBeUndefined();

      act(() => hover(stage));
      const control = stage.findOne('.fold-control')!;
      expect(control.x()).toBe(content.width);
      expect(control.y()).toBe(content.height / 2);
      control.fire('click');
      expect(onToggleFold).toHaveBeenCalledWith('a');
    });

    it('moves the "+" handle beside the fold control so both stay clickable', () => {
      const onAddChild = vi.fn();
      const { stage, content } = renderTopic({ image: false, foldable: true, onAddChild });
      act(() => hover(stage));
      const add = stage.findOne('.add-handle')!;
      expect(add.x()).toBe(content.width);
      expect(add.y()).toBeGreaterThan(content.height / 2 + 20);
      add.fire('click');
      expect(onAddChild).toHaveBeenCalledWith('a');
    });

    it('puts the "+" handle of a TREE topic beside the fold control on the bottom edge', () => {
      const { stage, content } = renderTopic({
        image: false,
        side: 'INDENT',
        treeIndent: 28,
        foldable: true,
      });
      act(() => hover(stage));
      expect(stage.findOne('.fold-control')!.x()).toBe(14);
      expect(stage.findOne('.add-handle')!.x()).toBeGreaterThan(14 + 20);
      expect(stage.findOne('.add-handle')!.y()).toBe(content.height);
    });

    it('shows "−" on a selected topic without hover (touch) and for viewers, without "+"', () => {
      const { stage } = renderTopic({
        image: false,
        foldable: true,
        selected: true,
        canEdit: false,
      });
      expect(stage.findOne('.fold-control')).toBeDefined();
      expect(stage.findOne('.add-handle')).toBeUndefined();
    });

    it('keeps the "+" handle in the control centre of a leaf and draws no "−"', () => {
      const { stage, content } = renderTopic({ image: false });
      act(() => hover(stage));
      expect(stage.findOne('.fold-control')).toBeUndefined();
      expect(stage.findOne('.add-handle')!.y()).toBe(content.height / 2);
    });

    it('shows only the badge on a folded topic', () => {
      const onToggleFold = vi.fn();
      const { stage } = renderTopic({ image: false, foldable: true, hiddenCount: 4, onToggleFold });
      act(() => hover(stage));
      expect(stage.findOne('.fold-control')).toBeUndefined();
      expect(stage.findOne('.add-handle')).toBeUndefined();
      stage.findOne('.fold-badge')!.fire('click');
      expect(onToggleFold).toHaveBeenCalledWith('a');
    });
  });
});
