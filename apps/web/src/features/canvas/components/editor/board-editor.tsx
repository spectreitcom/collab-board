import type { Board, CanvasSnapshot, UserProfile } from '@board/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { cn } from '@board/ui/lib/utils';
import { Link } from '@tanstack/react-router';
import { ChevronLeft, Settings } from 'lucide-react';
import { useEffect, useRef } from 'react';

import { FavoriteButton } from '~/features/boards/components/favorite-button';
import { boardKeys } from '~/features/boards/queries';
import { AccessRevokedNotice } from '~/features/collaboration/components/access-revoked';
import { PresenceBar } from '~/features/collaboration/components/presence-bar';
import { connectBoardSession, trackCursor } from '~/features/collaboration/realtime/board-session';
import { commentKeys } from '~/features/comments/queries';
import { CommentLayer } from '~/features/comments/components/comment-layer';
import { CommentsPanel } from '~/features/comments/components/comments-panel';
import { CommentsPanelButton } from '~/features/comments/components/comments-panel-button';
import { ShowCommentsToggle } from '~/features/comments/components/show-comments-toggle';
import { useCommentComposerStore } from '~/features/comments/composer-store';
import { useShowComments } from '~/features/comments/show-comments';
import { useThreadDeepLink } from '~/features/comments/use-thread-deep-link';
import { NotificationBell } from '~/features/notifications/components/notification-bell';

import { useKeyboardShortcuts } from '../../hooks/use-keyboard-shortcuts';
import { onMediaDragOver, onMediaDrop, useClipboard } from '../../hooks/use-media-input';
import { rememberPointer } from '../../services/media';
import {
  resetEditorStores,
  useCanvasStore,
  useSnapStore,
  useToolStore,
  useViewportStore,
} from '../../stores';
import { connectHistory } from '../../history/history-store';
import { TOOLS } from '../../tools';
import { PropertiesPanel } from '../properties-panel/properties-panel';
import { ToolOptions } from '../properties-panel/tool-options';
import { ToolBar } from '../toolbar/tool-bar';
import { ViewControls } from '../toolbar/zoom-controls';
import { BoardStage } from './board-stage';
import { CanvasContextMenu } from './canvas-context-menu';
import { ElementList } from './element-list';
import { EntityCellEditor } from './entity-cell-editor';
import { UmlClassEditor } from './uml-class-editor';
import { LifelineNameEditor } from './lifeline-name-editor';
import { LaneNameEditor } from './lane-name-editor';
import { EmbedOverlay } from './embed-overlay';
import { ExportDialog } from './export-dialog';
import { FloatingToolbar } from './floating-toolbar';
import { HistoryNotice } from './history-notice';
import { MediaStatus } from './media-status';
import { SaveStatus } from './save-status';
import { ShortcutHelpButton, ShortcutHelpDialog } from './shortcut-help';
import { TextEditorOverlay } from './text-editor-overlay';

/**
 * Client-only board editor (spec sections 23–26). Loaded lazily, never rendered during SSR. Starts from the canvas
 * snapshot; local changes are saved automatically as board operations.
 */
export function BoardEditor({
  board,
  user,
  snapshot,
  threadId,
  onThreadHandled,
}: {
  board: Board;
  user: UserProfile;
  snapshot: CanvasSnapshot;
  /** A comment thread to open once the threads load (notification link). */
  threadId?: string;
  /** The thread link was handled (opened or reported missing); the caller drops it from the URL. */
  onThreadHandled: () => void;
}) {
  const canEdit = board.permissions.canEdit;
  // The API already denies comments on archived boards; the status check keeps the UI right before a refetch.
  const canComment = board.permissions.canComment && board.status !== 'ARCHIVED';
  const queryClient = useQueryClient();
  const [showComments, setShowComments] = useShowComments();
  const panelOpen = useCommentComposerStore((s) => s.panelOpen);

  useEffect(() => {
    resetEditorStores();
    useCanvasStore
      .getState()
      .start({ boardId: board.id, userId: user.id, canEdit, canComment }, snapshot.elements);
    const refreshBoard = () =>
      void queryClient.invalidateQueries({ queryKey: boardKeys.detail(board.id) });
    const disconnect = connectBoardSession(board.id, snapshot, {
      onAccessChanged: ({ canEdit: editable }) => {
        useCanvasStore.getState().setCanEdit(editable);
        refreshBoard();
      },
      onAccessRevoked: () => {
        useCanvasStore.getState().setCanEdit(false);
        useCanvasStore.getState().setCanComment(false);
        queryClient.removeQueries({ queryKey: commentKeys.board(board.id) });
        refreshBoard();
      },
    });
    const stopHistory = connectHistory();
    return () => {
      stopHistory();
      // Sends pending changes from the current model before the stores are cleared.
      disconnect();
      resetEditorStores();
      useCommentComposerStore.getState().reset();
    };
    // The snapshot is only the starting point; permission changes are applied below without discarding the model.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board.id, user.id]);

  useEffect(() => {
    useCanvasStore.getState().setCanEdit(canEdit);
    if (canEdit) return;
    // A commenter keeps the comment tool; losing the comment right is handled below.
    const tool = useToolStore.getState().activeTool;
    if (tool !== 'comment' || !canComment) useToolStore.getState().setTool('select');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a change of the edit right drops the tool
  }, [canEdit]);

  useEffect(() => {
    useCanvasStore.getState().setCanComment(canComment);
    if (canComment) return;
    useCommentComposerStore.getState().close();
    if (useToolStore.getState().activeTool === 'comment') useToolStore.getState().setTool('select');
  }, [canComment]);

  // After the store reset above: effects of one component run in order.
  useThreadDeepLink(board.id, threadId, onThreadHandled);
  useKeyboardShortcuts();
  useClipboard();

  return (
    <div className="flex h-dvh flex-col">
      <EditorHeader board={board} userId={user.id} />
      <div className="flex min-h-0 flex-1">
        <div className="relative flex-1 overflow-hidden">
          <CanvasViewport />
          <CommentLayer
            boardId={board.id}
            showPins={showComments}
            userId={user.id}
            canComment={canComment}
            canManage={board.permissions.canManage}
          />
          <AccessRevokedNotice />
          <EmbedOverlay />
          <TextEditorOverlay />
          <EntityCellEditor />
          <UmlClassEditor />
          <LifelineNameEditor />
          <LaneNameEditor />
          <ElementList />
          <EmptyHint />
          <div className="pointer-events-none absolute inset-y-2 left-3 flex items-center">
            <div className="pointer-events-auto flex max-h-full flex-col">
              <ToolBar />
            </div>
          </div>
          <PropertiesArea />
          <div className="absolute right-3 bottom-3">
            <ViewControls
              extra={<ShowCommentsToggle show={showComments} onChange={setShowComments} />}
            />
          </div>
          <FloatingToolbar />
          <ShortcutHelpDialog />
          <HistoryNotice />
          <div className="absolute bottom-3 left-3">
            <MediaStatus />
          </div>
        </div>
        {panelOpen ? <CommentsPanel boardId={board.id} /> : null}
      </div>
    </div>
  );
}

function EditorHeader({ board, userId }: { board: Board; userId: string }) {
  const canEdit = board.permissions.canEdit;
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
        <SaveStatus />
      ) : (
        <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
          {board.status === 'ARCHIVED' ? 'Archived — read-only' : 'View only'}
        </span>
      )}
      <div className="ml-auto flex items-center gap-1">
        <PresenceBar selfUserId={userId} />
        <ExportDialog boardName={board.name} />
        <ShortcutHelpButton />
        <FavoriteButton board={board} />
        <CommentsPanelButton />
        <NotificationBell />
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

function CanvasViewport() {
  const ref = useRef<HTMLDivElement>(null);
  const ready = useViewportStore((s) => s.screen.width > 0 && s.screen.height > 0);
  const cursor = useToolStore((s) => {
    if (s.interaction.mode === 'PANNING') return 'grabbing';
    if (s.spacePressed) return 'grab';
    return TOOLS[s.activeTool].cursor;
  });

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const update = () =>
      useViewportStore
        .getState()
        .setScreen({ width: element.clientWidth, height: element.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <CanvasContextMenu>
      <div
        ref={ref}
        onPointerMove={(event) => {
          const bounds = event.currentTarget.getBoundingClientRect();
          const point = { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
          rememberPointer(point);
          trackCursor(point);
        }}
        onPointerLeave={() => {
          rememberPointer(null);
          trackCursor(null);
        }}
        onDragOver={onMediaDragOver}
        onDrop={onMediaDrop}
        data-testid="board-canvas"
        className="absolute inset-0 touch-none bg-slate-50 select-none dark:bg-slate-900"
        style={{ cursor }}
      >
        {ready ? <BoardStage /> : null}
      </div>
    </CanvasContextMenu>
  );
}

/** The properties panel scrolls instead of running under the view controls (and the minimap, when shown). */
function PropertiesArea() {
  const minimap = useSnapStore((s) => s.minimap);
  return (
    <div
      className={cn(
        'pointer-events-none absolute top-3 right-3 flex flex-col',
        minimap ? 'bottom-56' : 'bottom-16',
      )}
    >
      <div className="pointer-events-auto grid min-h-0 gap-2 overflow-y-auto rounded-xl">
        <ToolOptions />
        <PropertiesPanel />
      </div>
    </div>
  );
}

function EmptyHint() {
  const empty = useCanvasStore((s) => s.order.length === 0);
  const canEdit = useCanvasStore((s) => s.session?.canEdit ?? false);
  if (!empty) return null;
  return (
    <p className="pointer-events-none absolute inset-x-0 top-1/2 text-center text-sm text-muted-foreground">
      {canEdit
        ? 'Pick a tool on the left, or press N and click to add a sticky note.'
        : 'This board is empty.'}
    </p>
  );
}

export default BoardEditor;
