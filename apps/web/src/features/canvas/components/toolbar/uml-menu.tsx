import { ToolMenu } from './tool-menu';
import { UML_TOOLS, type UmlToolId } from './uml-tools';

/** Outline paths (stroked) and filled paths of each item's icon. */
const UML_ICON: Record<UmlToolId, { stroke?: string; fill?: string }> = {
  'uml-class': { stroke: 'M4 3h16v16H4zM4 8h16M4 13h16' },
  'uml-state': { stroke: 'M8 5h8a4 4 0 0 1 4 4v4a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V9a4 4 0 0 1 4-4z' },
  'uml-initial': { fill: 'M12 5.5a5.5 5.5 0 1 1 0 11a5.5 5.5 0 1 1 0-11z' },
  'uml-final': {
    stroke: 'M12 3.5a7.5 7.5 0 1 1 0 15a7.5 7.5 0 1 1 0-15z',
    fill: 'M12 7.5a3.5 3.5 0 1 1 0 7a3.5 3.5 0 1 1 0-7z',
  },
  'uml-choice': { stroke: 'M12 4l7 7-7 7-7-7z' },
  'uml-fork': { fill: 'M3 9.5h18v3H3z' },
  'uml-lifeline': { stroke: 'M6 2h12v6H6zM12 10v2M12 14v2M12 18v2' },
  'uml-actor': {
    stroke: 'M12 2.5a2.5 2.5 0 1 1 0 5a2.5 2.5 0 1 1 0-5zM12 7.5v6M8 10h8M8.5 19l3.5-5.5 3.5 5.5',
  },
};

export function UmlIcon({ tool }: { tool: UmlToolId }) {
  const icon = UML_ICON[tool];
  return (
    <svg
      viewBox="0 0 24 22"
      className="size-4"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinejoin="round"
      strokeLinecap="round"
      data-uml={tool}
      aria-hidden
    >
      {icon.stroke ? <path d={icon.stroke} /> : null}
      {icon.fill ? <path d={icon.fill} fill="currentColor" stroke="none" /> : null}
    </svg>
  );
}

/** Toolbar button for UML elements: the class, the state diagram symbols and the sequence diagram lifelines. */
export function UmlMenu() {
  return (
    <ToolMenu
      label="UML"
      title="UML elements"
      tools={UML_TOOLS}
      triggerIcon={<UmlIcon tool="uml-class" />}
      icon={(id) => <UmlIcon tool={id} />}
    />
  );
}
