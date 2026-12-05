import type { BpmnToolId } from '../../stores';
import type { ToolMenuItem } from './tool-menu';

export const BPMN_TOOLS: ReadonlyArray<ToolMenuItem<BpmnToolId>> = [
  { id: 'bpmn-task', label: 'Task', role: 'A unit of work' },
  { id: 'bpmn-start', label: 'Start event', role: 'Where the process starts' },
  { id: 'bpmn-intermediate', label: 'Intermediate event', role: 'Something happens on the way' },
  { id: 'bpmn-end', label: 'End event', role: 'Where the process ends' },
  { id: 'bpmn-exclusive', label: 'Exclusive gateway', role: 'Exactly one path (XOR)' },
  { id: 'bpmn-parallel', label: 'Parallel gateway', role: 'All paths at once (AND)' },
  { id: 'bpmn-inclusive', label: 'Inclusive gateway', role: 'One or more paths (OR)' },
  { id: 'bpmn-pool', label: 'Pool', role: 'Lanes for who does what' },
];
