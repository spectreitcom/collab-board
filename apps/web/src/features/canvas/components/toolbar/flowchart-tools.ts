import type { ShapeElementType } from '@board/contracts';

import type { FlowchartToolId } from '../../stores';

export interface FlowchartToolInfo {
  id: FlowchartToolId;
  type: ShapeElementType;
  label: string;
  role: string;
}

export const FLOWCHART_TOOLS: ReadonlyArray<FlowchartToolInfo> = [
  { id: 'terminator', type: 'TERMINATOR', label: 'Start / end', role: 'Start or end of the flow' },
  {
    id: 'parallelogram',
    type: 'PARALLELOGRAM',
    label: 'Input / output',
    role: 'Read or print data',
  },
  { id: 'subprocess', type: 'SUBPROCESS', label: 'Subprocess', role: 'Call a defined procedure' },
  { id: 'preparation', type: 'PREPARATION', label: 'Loop', role: 'Repeat or prepare' },
];
