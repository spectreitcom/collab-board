import type { BpmnToolId } from '../../stores';
import { BPMN_TOOLS } from './bpmn-tools';
import { ToolMenu } from './tool-menu';

const DIAMOND = 'M12 2.5l9 8.5-9 8.5-9-8.5z';

/** Outline paths (stroked) of each item's icon; `bold` draws the outline thicker. */
const BPMN_ICON: Record<BpmnToolId, { stroke: string; bold?: boolean }> = {
  'bpmn-task': { stroke: 'M6 5h12a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3z' },
  'bpmn-start': { stroke: 'M12 4a7 7 0 1 1 0 14a7 7 0 1 1 0-14z' },
  'bpmn-intermediate': {
    stroke: 'M12 3a8 8 0 1 1 0 16a8 8 0 1 1 0-16zM12 6a5 5 0 1 1 0 10a5 5 0 1 1 0-10z',
  },
  'bpmn-end': { stroke: 'M12 5a6 6 0 1 1 0 12a6 6 0 1 1 0-12z', bold: true },
  'bpmn-exclusive': { stroke: `${DIAMOND}M9.5 8.5l5 5M14.5 8.5l-5 5` },
  'bpmn-parallel': { stroke: `${DIAMOND}M12 7.5v7M8.5 11h7` },
  'bpmn-inclusive': { stroke: `${DIAMOND}M12 8a3 3 0 1 1 0 6a3 3 0 1 1 0-6z` },
  'bpmn-pool': { stroke: 'M2 4h20v14H2zM6 4v14M6 11h16' },
};

export function BpmnIcon({ tool }: { tool: BpmnToolId }) {
  const icon = BPMN_ICON[tool];
  return (
    <svg
      viewBox="0 0 24 22"
      className="size-4"
      fill="none"
      stroke="currentColor"
      strokeWidth={icon.bold ? 3 : 1.75}
      strokeLinejoin="round"
      strokeLinecap="round"
      data-bpmn={tool}
      aria-hidden
    >
      <path d={icon.stroke} />
    </svg>
  );
}

/** Toolbar button for business process symbols: tasks, events, gateways and pools with lanes. */
export function BpmnMenu() {
  return (
    <ToolMenu
      label="BPMN"
      title="Business process elements"
      tools={BPMN_TOOLS}
      triggerIcon={<BpmnIcon tool="bpmn-exclusive" />}
      icon={(id) => <BpmnIcon tool={id} />}
    />
  );
}
