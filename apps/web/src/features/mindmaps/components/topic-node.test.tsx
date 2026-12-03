import { NO_INHERITED_LINE, resolveTopicStyle, THEMES } from '@board/mindmap-engine';
import { cleanup, render } from '@testing-library/react';
import Konva from 'konva';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Layer, Stage } from 'react-konva';

import { layoutTopic } from '../model/measure-topic';
import { BOARD, fakeCanvasContext, topic } from '../test-fixtures';
import { TopicNode } from './topic-node';

const asset = vi.hoisted((): { status: 'error' | 'loading' } => ({ status: 'error' }));
vi.mock('~/lib/assets/asset-image', () => ({
  useAssetImage: () => ({ status: asset.status, image: null }),
}));

const style = resolveTopicStyle({
  theme: THEMES.default,
  level: 'sub',
  depth: 2,
  branchIndex: null,
  branchColoring: 'NONE',
  lineWidthScale: 1,
  override: {},
  inheritedLine: NO_INHERITED_LINE,
});

function renderTopic() {
  const withImage = topic('a', BOARD, 'a0', { image: { assetId: BOARD, width: 180 } });
  const content = layoutTopic(withImage, style, null);
  render(
    <Stage width={400} height={400}>
      <Layer>
        <TopicNode
          id="a"
          x={0}
          y={0}
          width={content.width}
          height={content.height}
          side="RIGHT"
          topic={withImage}
          style={style}
          content={content}
          selected={false}
          dimmed={false}
          hiddenCount={0}
          canEdit
          onExpand={() => undefined}
          onAddChild={() => undefined}
          onOpenNote={() => undefined}
          onOpenLink={() => undefined}
        />
      </Layer>
    </Stage>,
  );
  return Konva.stages.at(-1)!;
}

describe('TopicNode', () => {
  beforeAll(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(fakeCanvasContext);
  });
  afterAll(() => vi.restoreAllMocks());
  afterEach(cleanup);

  it('draws a missing image as a grey box with a broken-image icon at the stored width', () => {
    asset.status = 'error';
    const stage = renderTopic();
    const icon = stage.findOne('.broken-image');
    expect(icon).toBeDefined();
    const placeholder = icon!.getParent()!.findOne('Rect')!;
    expect(placeholder.width()).toBe(180);
    expect(placeholder.height()).toBe(135);
  });

  it('draws a grey box without the icon while the image loads', () => {
    asset.status = 'loading';
    const stage = renderTopic();
    expect(stage.findOne('.broken-image')).toBeUndefined();
  });
});
