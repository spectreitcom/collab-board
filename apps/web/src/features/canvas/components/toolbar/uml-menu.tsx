import { ToolMenu } from './tool-menu';
import { UML_TOOLS, type UmlToolId } from './uml-tools';

const UML_PATH: Record<UmlToolId, string> = {
  'uml-class': 'M4 3h16v16H4zM4 8h16M4 13h16',
};

export function UmlIcon({ tool }: { tool: UmlToolId }) {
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
      <path d={UML_PATH[tool]} />
    </svg>
  );
}

/** Toolbar button for UML elements (class; state and sequence elements join it later). */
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
