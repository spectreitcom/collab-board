import {
  NO_INHERITED_LINE,
  resolveTopicStyle,
  THEMES,
  type TopicStyleOverride,
} from '@board/mindmap-engine';
import { cleanup, render } from '@testing-library/react';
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
    override?: TopicStyleOverride;
    image?: boolean;
    side?: 'RIGHT' | 'INDENT';
    hiddenCount?: number;
    treeIndent?: number;
  } = {},
) {
  const style = styleOf(options.override);
  const withImage = topic('a', BOARD, 'a0', {
    title: 'Topic',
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
          selected={false}
          dimmed={false}
          hiddenCount={options.hiddenCount ?? 0}
          canEdit
          onExpand={() => undefined}
          onAddChild={() => undefined}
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
});
