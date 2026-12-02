import type { FreehandTool } from '@board/contracts';

import { HIGHLIGHTER_COLORS, PEN_COLORS, TEXT_COLORS } from '../../model/element-model';
import { useCanvasStore, useToolStore, useToolStyleStore } from '../../stores';
import { ColorSwatches, Section, StrokeWidthChoice, TextStyleControls } from './style-controls';

const PANEL = 'grid w-60 gap-4 rounded-xl border bg-background p-3 text-sm shadow-sm [&>*]:min-w-0';

/**
 * Options of the active drawing or text tool: colour and width of new pen and highlighter strokes, style of new text
 * boxes. Remembered per browser; elements already on the board are changed in the properties panel.
 */
export function ToolOptions() {
  const canEdit = useCanvasStore((s) => s.session?.canEdit ?? false);
  const tool = useToolStore((s) => s.activeTool);
  if (!canEdit) return null;
  if (tool === 'pen' || tool === 'highlighter') return <StrokeOptions tool={tool} />;
  if (tool === 'text') return <TextOptions />;
  return null;
}

function StrokeOptions({ tool }: { tool: FreehandTool }) {
  const style = useToolStyleStore((s) => s[tool]);
  const setStroke = useToolStyleStore((s) => s.setStroke);
  const name = tool === 'pen' ? 'Pen' : 'Highlighter';
  return (
    <aside aria-label={`${name} options`} className={PANEL}>
      <p className="font-medium">{name}</p>
      <Section title="Colour">
        <ColorSwatches
          label={`${name} colour`}
          palette={tool === 'pen' ? PEN_COLORS : HIGHLIGHTER_COLORS}
          value={style.color}
          onChange={(color) => setStroke(tool, { color })}
        />
      </Section>
      <Section title="Stroke">
        <StrokeWidthChoice
          tool={tool}
          value={style.width}
          onChange={(width) => setStroke(tool, { width })}
        />
      </Section>
    </aside>
  );
}

function TextOptions() {
  const text = useToolStyleStore((s) => s.text);
  const setText = useToolStyleStore((s) => s.setText);
  return (
    <aside aria-label="Text options" className={PANEL}>
      <p className="font-medium">Text</p>
      <Section title="Text">
        <TextStyleControls value={text} onChange={setText} />
      </Section>
      <Section title="Text colour">
        <ColorSwatches
          label="Text colour"
          palette={TEXT_COLORS}
          value={text.color}
          onChange={(color) => setText({ color })}
        />
      </Section>
    </aside>
  );
}
