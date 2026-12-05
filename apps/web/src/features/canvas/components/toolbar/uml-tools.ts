import type { ToolMenuItem } from './tool-menu';

export type UmlToolId =
  | 'uml-class'
  | 'uml-state'
  | 'uml-initial'
  | 'uml-final'
  | 'uml-choice'
  | 'uml-fork'
  | 'uml-lifeline'
  | 'uml-actor';

export const UML_TOOLS: ReadonlyArray<ToolMenuItem<UmlToolId>> = [
  { id: 'uml-class', label: 'Class', role: 'Name, attributes and methods' },
  { id: 'uml-state', label: 'State', role: 'A state of a state machine' },
  { id: 'uml-initial', label: 'Initial state', role: 'Where the state machine starts' },
  { id: 'uml-final', label: 'Final state', role: 'Where the state machine ends' },
  { id: 'uml-choice', label: 'Choice', role: 'Branch on a guard' },
  { id: 'uml-fork', label: 'Fork / join', role: 'Split into or join parallel paths' },
  { id: 'uml-lifeline', label: 'Lifeline', role: 'A participant of a sequence diagram' },
  { id: 'uml-actor', label: 'Actor', role: 'A lifeline with a stick figure' },
];
