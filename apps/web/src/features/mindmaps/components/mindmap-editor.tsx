import type { Board, MindMapSnapshot, MindMapViewState, UserProfile } from '@board/contracts';
import { navigate } from '@board/mindmap-engine';
import { useEffect, useState } from 'react';

import { connectMindMapHistory } from '../history/connect-mindmap-history';
import { useMindMapKeyboard } from '../hooks/use-mindmap-keyboard';
import { useViewState } from '../hooks/use-view-state';
import { navigateOutline } from '../model/outline-navigation';
import { useMapLayout } from '../model/use-layout';
import { useMapViewportStore } from '../stores/map-viewport-store';
import { useMindMapStore } from '../stores/mindmap-store';
import { useSidePanelStore } from '../stores/side-panel-store';
import { connectMindMapSync } from '../sync/connect-mindmap-sync';
import { FocusBreadcrumb } from './focus-breadcrumb';
import { MapView } from './map-view';
import { type MindMapConflict, MindMapNotices } from './mindmap-notices';
import { MindMapShortcutsDialog } from './mindmap-shortcuts-dialog';
import { MindMapToolbar, StructureTools } from './mindmap-toolbar';
import { OutlineView } from './outline-view';
import { SearchBar } from './search-bar';
import { SidePanel } from './side-panel/side-panel';
import { ZenExitButton } from './zen-exit-button';

export interface MindMapEditorProps {
  board: Board;
  user: UserProfile;
  snapshot: MindMapSnapshot;
  viewState: MindMapViewState;
}

/**
 * Client-only mind map editor (spec "Editor (web)"), loaded lazily and never rendered during SSR. Starts the store from
 * the snapshot and the user's folding, saves changes through the mind map sync (offline queue included), records undo
 * history and saves folding as view state. Focus shows a breadcrumb over the view; zen hides the toolbar, the bottom
 * tools, the side panel and the breadcrumb.
 */
export function MindMapEditor({ board, user, snapshot, viewState }: MindMapEditorProps) {
  const canEdit = board.permissions.canEdit;
  const [conflict, setConflict] = useState<MindMapConflict | null>(null);
  const [persistWarning, setPersistWarning] = useState<string | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  /** Search bar: closed, or open with a focus request counter (Mod + F again focuses it). */
  const [search, setSearch] = useState<number | null>(null);
  const ready = useMindMapStore((s) => s.session?.boardId === board.id);
  const view = useMindMapStore((s) => s.view);
  const zen = useMindMapStore((s) => s.zen);
  const panelOpen = useSidePanelStore((s) => s.open);
  const map = useMapLayout();

  useViewState(board.id);

  useEffect(() => {
    useMapViewportStore.getState().reset();
    useMindMapStore
      .getState()
      .start({ boardId: board.id, userId: user.id, canEdit }, snapshot, viewState.collapsed);
    const stopHistory = connectMindMapHistory();
    const connection = connectMindMapSync(board.id, snapshot, user.id, {
      onConflict: (message, lostText) =>
        setConflict({ message, ...(lostText ? { lostText } : {}) }),
      onPersistFailure: setPersistWarning,
    });
    return () => {
      stopHistory();
      setPersistWarning(null);
      // Sends what is left from the current model before the store is cleared.
      connection.disconnect();
      useMindMapStore.getState().reset();
      useMapViewportStore.getState().reset();
    };
    // The snapshot and view state are only the starting point of the session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board.id, user.id]);

  useMindMapKeyboard({
    // Spatial on the map; by rows in the outline.
    navigate: (from, direction) => {
      if (!map) return from;
      return view === 'outline'
        ? navigateOutline(map.visible, from, direction)
        : navigate(map.visible, map.layout, from, direction);
    },
    onSelectRoot: (rootId) => {
      if (view !== 'map') return;
      const box = map?.layout.boxes.get(rootId);
      if (box) useMapViewportStore.getState().centre(box);
    },
    onHelp: () => setShortcutsOpen(true),
    onSearch: () => setSearch((request) => (request ?? 0) + 1),
    searchOpen: search !== null,
  });

  return (
    <div className="flex h-dvh flex-col">
      {zen ? (
        <ZenExitButton />
      ) : (
        <MindMapToolbar board={board} onShowShortcuts={() => setShortcutsOpen(true)} />
      )}
      <div className="flex flex-1 overflow-hidden">
        <div className="relative flex-1 overflow-hidden">
          {ready && map ? view === 'map' ? <MapView map={map} /> : <OutlineView map={map} /> : null}
          {ready && map && view === 'map' && !zen ? <StructureTools /> : null}
          {ready && map && !zen ? <FocusBreadcrumb /> : null}
          {ready && map && search !== null ? (
            <SearchBar map={map} focusRequest={search} onClose={() => setSearch(null)} />
          ) : null}
          <MindMapNotices
            conflict={conflict}
            onDismissConflict={() => setConflict(null)}
            persistWarning={persistWarning}
          />
        </div>
        {ready && panelOpen && !zen ? <SidePanel map={map} /> : null}
      </div>
      <MindMapShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
    </div>
  );
}

export default MindMapEditor;
