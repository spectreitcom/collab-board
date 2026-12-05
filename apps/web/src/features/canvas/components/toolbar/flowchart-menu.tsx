import { type FlowchartToolId, useToolStyleStore } from '../../stores';
import { FLOWCHART_TOOLS } from './flowchart-tools';
import { ToolMenu } from './tool-menu';

const SYMBOL_PATH: Record<FlowchartToolId, string> = {
  terminator: 'M7 6h10a5 5 0 0 1 0 10H7A5 5 0 0 1 7 6z',
  parallelogram: 'M8 6h12l-4 10H4z',
  subprocess: 'M4 6h16v10H4zM8 6v10M16 6v10',
  preparation: 'M8 6h8l4 5-4 5H8l-4-5z',
};

export function FlowchartSymbolIcon({ symbol }: { symbol: FlowchartToolId }) {
  return (
    <svg
      viewBox="0 0 24 22"
      className="size-4"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinejoin="round"
      strokeLinecap="round"
      data-symbol={symbol}
      aria-hidden
    >
      <path d={SYMBOL_PATH[symbol]} />
    </svg>
  );
}

/** Toolbar button for the flowchart symbols: shows the last used one and opens a fly-out with all four. */
export function FlowchartMenu() {
  const lastTool = useToolStyleStore((s) => s.flowchartTool);
  return (
    <ToolMenu
      label="Flowchart"
      title="Flowchart symbols"
      tools={FLOWCHART_TOOLS}
      triggerIcon={<FlowchartSymbolIcon symbol={lastTool} />}
      icon={(id) => <FlowchartSymbolIcon symbol={id} />}
      onPick={(id) => useToolStyleStore.getState().setFlowchartTool(id)}
    />
  );
}
