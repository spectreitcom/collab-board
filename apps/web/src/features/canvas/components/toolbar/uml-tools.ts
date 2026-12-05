import type { ToolMenuItem } from './tool-menu';

export type UmlToolId = 'uml-class';

export const UML_TOOLS: ReadonlyArray<ToolMenuItem<UmlToolId>> = [
  { id: 'uml-class', label: 'Class', role: 'Name, attributes and methods' },
];
