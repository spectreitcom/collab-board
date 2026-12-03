import type { Board, MindMapLayout, ThemeId } from '@board/contracts';
import { Select } from '@board/ui/components/select';
import { cn } from '@board/ui/lib/utils';
import { Link } from '@tanstack/react-router';
import { ChevronLeft, Keyboard, PanelRight, Settings } from 'lucide-react';

import { LAYOUT_OPTIONS, THEME_OPTIONS } from '../model/map-options';
import { updateMapSettings } from '../model/mindmap-commands';
import { type MindMapView, useMindMapStore } from '../stores/mindmap-store';
import { useSidePanelStore } from '../stores/side-panel-store';
import { MindMapSaveStatus } from './mindmap-save-status';

const VIEWS: readonly { value: MindMapView; label: string }[] = [
  { value: 'map', label: 'Map' },
  { value: 'outline', label: 'Outline' },
];

/**
 * Header of the mind map editor (spec "Screen sketch"): back link, board name, the Map / Outline toggle, the layout
 * and theme, the side panel toggle, the shortcuts button, Board settings (details, sharing, members) and the save state.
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
      </div>
    </header>
  );
}
