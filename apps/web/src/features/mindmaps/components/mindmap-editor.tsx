import type { Board, MindMapSnapshot, MindMapViewState, UserProfile } from '@board/contracts';
import { navigate } from '@board/mindmap-engine';
import { useEffect, useState } from 'react';

import { connectMindMapHistory } from '../history/connect-mindmap-history';
import { useMindMapKeyboard } from '../hooks/use-mindmap-keyboard';
import { useViewState } from '../hooks/use-view-state';
import { useMapLayout } from '../model/use-layout';
import { useMapViewportStore } from '../stores/map-viewport-store';
import { useMindMapStore } from '../stores/mindmap-store';
import { connectMindMapSync } from '../sync/connect-mindmap-sync';
import { MapView } from './map-view';
import { type MindMapConflict, MindMapNotices } from './mindmap-notices';
import { MindMapShortcutsDialog } from './mindmap-shortcuts-dialog';
import { MindMapToolbar } from './mindmap-toolbar';

export interface MindMapEditorProps {
  board: Board;
  user: UserProfile;
  snapshot: MindMapSnapshot;
  viewState: MindMapViewState;
}

/**
 * Client-only mind map editor (spec "Editor (web)"), loaded lazily and never rendered during SSR. Starts the store from
 * the snapshot and the user's folding, saves changes through the mind map sync (offline queue included), records undo
 * history and saves folding as view state.
 */
export function MindMapEditor({ board, user, snapshot, viewState }: MindMapEditorProps) {
  const canEdit = board.permissions.canEdit;
  const [conflict, setConflict] = useState<MindMapConflict | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const ready = useMindMapStore((s) => s.session?.boardId === board.id);
  const view = useMindMapStore((s) => s.view);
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
    });
    return () => {
      stopHistory();
      // Sends what is left from the current model before the store is cleared.
      connection.disconnect();
      useMindMapStore.getState().reset();
      useMapViewportStore.getState().reset();
    };
    // The snapshot and view state are only the starting point of the session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board.id, user.id]);

  useMindMapKeyboard({
    navigate: (from, direction) =>
      map ? navigate(map.visible, map.layout, from, direction) : from,
    onSelectRoot: (rootId) => {
      const box = map?.layout.boxes.get(rootId);
      if (box) useMapViewportStore.getState().centre(box);
    },
    onHelp: () => setShortcutsOpen(true),
  });

  return (
    <div className="flex h-dvh flex-col">
      <MindMapToolbar board={board} onShowShortcuts={() => setShortcutsOpen(true)} />
      <div className="relative flex-1 overflow-hidden">
        {ready && map ? (
          view === 'map' ? (
            <MapView map={map} />
          ) : (
            <p className="absolute inset-x-0 top-1/2 text-center text-sm text-muted-foreground">
              Placeholder: the outline view is not available yet.
            </p>
          )
        ) : null}
        <MindMapNotices conflict={conflict} onDismissConflict={() => setConflict(null)} />
      </div>
      <MindMapShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
    </div>
  );
}

export default MindMapEditor;
