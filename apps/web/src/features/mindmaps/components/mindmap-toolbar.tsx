import type { Board, MindMapLayout, ThemeId } from '@board/contracts';
import { Select } from '@board/ui/components/select';
import { cn } from '@board/ui/lib/utils';
import { Link } from '@tanstack/react-router';
import {
  Braces,
  ChevronLeft,
  Keyboard,
  PanelRight,
  Settings,
  Spline,
  SquareDashed,
} from 'lucide-react';
import type { ReactNode } from 'react';

import { NotificationBell } from '~/features/notifications/components/notification-bell';

import { LAYOUT_OPTIONS, THEME_OPTIONS } from '../model/map-options';
import { updateMapSettings } from '../model/mindmap-commands';
import {
  addBoundaryToSelection,
  addSummaryToSelection,
  cancelRelationship,
  startRelationship,
} from '../model/structure-commands';
import { type MindMapView, useMindMapStore } from '../stores/mindmap-store';
import { useSidePanelStore } from '../stores/side-panel-store';
import { useStructureToolStore } from '../stores/structure-tool-store';
import { MindMapMoreMenu } from './mindmap-more-menu';
import { MindMapSaveStatus } from './mindmap-save-status';

const VIEWS: readonly { value: MindMapView; label: string }[] = [
  { value: 'map', label: 'Map' },
  { value: 'outline', label: 'Outline' },
];

/**
 * Header of the mind map editor (spec "Screen sketch"): back link, board name, the Map / Outline toggle, the layout
 * and theme, the side panel toggle, the shortcuts button, Board settings (details, sharing, members), the `⋯` menu
 * (Export) and the save state.
 */
export function MindMapToolbar({
  board,
  onShowShortcuts,
}: {
  board: Board;
  onShowShortcuts: () => void;
}) {
  const canEdit = useMindMapStore((s) => s.session?.canEdit ?? false);
  const view = useMindMapStore((s) => s.view);
  const setView = useMindMapStore((s) => s.setView);
  const layout = useMindMapStore((s) => s.settings?.layout ?? 'MAP');
  const theme = useMindMapStore((s) => s.settings?.theme ?? 'default');
  const panelOpen = useSidePanelStore((s) => s.open);
  const togglePanel = useSidePanelStore((s) => s.toggle);

  return (
    <header className="flex h-12 shrink-0 items-center gap-3 border-b bg-background px-3">
      <Link
        to="/workspaces/$workspaceId"
        params={{ workspaceId: board.workspaceId }}
        className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ChevronLeft className="size-4" aria-hidden />
        {board.workspaceName}
      </Link>
      <h1 className="truncate text-sm font-semibold">{board.name}</h1>
      {canEdit ? (
        <MindMapSaveStatus />
      ) : (
        <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
          {board.status === 'ARCHIVED' ? 'Archived — read-only' : 'View only'}
        </span>
      )}
      <div className="ml-auto flex items-center gap-2">
        <div role="group" aria-label="View" className="flex rounded-md border p-0.5">
          {VIEWS.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={view === option.value}
              onClick={() => setView(option.value)}
              className={cn(
                'rounded px-2.5 py-1 text-xs font-medium',
                view === option.value
                  ? 'bg-accent text-foreground'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
        <Select
          aria-label="Layout"
          value={layout}
          disabled={!canEdit}
          onChange={(event) => updateMapSettings({ layout: event.target.value as MindMapLayout })}
          className="h-8 w-40 text-xs"
        >
          {LAYOUT_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>
        <Select
          aria-label="Theme"
          value={theme}
          disabled={!canEdit}
          onChange={(event) => updateMapSettings({ theme: event.target.value as ThemeId })}
          className="h-8 w-32 text-xs"
        >
          {THEME_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>
        <button
          type="button"
          onClick={togglePanel}
          aria-pressed={panelOpen}
          className={cn(
            'grid size-8 place-items-center rounded-md hover:bg-accent hover:text-foreground',
            panelOpen ? 'bg-accent text-foreground' : 'text-muted-foreground',
          )}
          aria-label="Side panel"
          title="Side panel: format, markers, notes"
        >
          <PanelRight className="size-4" aria-hidden />
        </button>
        <button
          type="button"
          onClick={onShowShortcuts}
          className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
          aria-label="Keyboard shortcuts"
          title="Keyboard shortcuts"
        >
          <Keyboard className="size-4" aria-hidden />
        </button>
        <Link
          to="/boards/$boardId/settings"
          params={{ boardId: board.id }}
          className="flex h-8 items-center gap-1.5 rounded-md px-2 text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <Settings className="size-4" aria-hidden />
          Board settings
        </Link>
        <NotificationBell />
        <MindMapMoreMenu boardName={board.name} />
      </div>
    </header>
  );
}

function ToolButton({
  label,
  hint,
  icon,
  pressed,
  disabled,
  onClick,
}: {
  label: string;
  hint: string;
  icon: ReactNode;
  pressed?: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={hint}
      {...(pressed === undefined ? {} : { 'aria-pressed': pressed })}
      className={cn(
        'flex h-8 items-center gap-1.5 rounded-md px-2 text-xs font-medium hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-50',
        pressed ? 'bg-accent text-foreground' : 'text-muted-foreground',
      )}
    >
      {icon}
      {label}
    </button>
  );
}

/**
 * Bottom tools of the map (spec "Screen sketch"): `Relationship` (the tool from the selected topic; pressed while it
 * is on, with a hint), `Boundary` and `Summary` around the selected siblings. Disabled on read-only maps and with no
 * topic selected.
 */
export function StructureTools() {
  const canEdit = useMindMapStore((s) => s.session?.canEdit ?? false);
  const hasTopic = useMindMapStore((s) => s.primary !== null);
  const connecting = useStructureToolStore((s) => s.relationshipFrom !== null);
  const disabled = !canEdit || !hasTopic;
  return (
    <div
      role="toolbar"
      aria-label="Structure"
      className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-lg border bg-background p-1 shadow-sm"
    >
      <ToolButton
        label="Relationship"
        hint="Relationship from the selected topic, then click the other topic (Mod + R)"
        icon={<Spline className="size-4" aria-hidden />}
        pressed={connecting}
        disabled={!canEdit || (!hasTopic && !connecting)}
        onClick={() => (connecting ? cancelRelationship() : startRelationship())}
      />
      <ToolButton
        label="Boundary"
        hint="Boundary around the selected sibling topics (Mod + Shift + B)"
        icon={<SquareDashed className="size-4" aria-hidden />}
        disabled={disabled}
        onClick={() => addBoundaryToSelection()}
      />
      <ToolButton
        label="Summary"
        hint="Summary of the selected sibling topics (Mod + ])"
        icon={<Braces className="size-4" aria-hidden />}
        disabled={disabled}
        onClick={() => addSummaryToSelection()}
      />
      {connecting ? (
        <span role="status" className="px-2 text-xs text-muted-foreground">
          Click a topic to connect it. Esc cancels.
        </span>
      ) : null}
    </div>
  );
}
