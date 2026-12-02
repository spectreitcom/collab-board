import type { MindMapTopic } from '@board/contracts';
import { useEffect } from 'react';

import { useMindMapStore } from '../../stores/mindmap-store';
import { useSidePanelStore } from '../../stores/side-panel-store';
import { NoteEditor } from '../note-editor';
import { NoteView } from '../note-view';

/**
 * Notes tab: the primary topic's Markdown note with Edit / Preview (read-only maps show the rendered note). Each
 * commit (blur, Mod + Enter) is one change and one undo step.
 */
export function NotesTab({ topic, canEdit }: { topic: MindMapTopic | null; canEdit: boolean }) {
  const focus = useSidePanelStore((s) => s.noteFocus);
  const focusPending = useSidePanelStore((s) => s.noteFocusPending);
  useEffect(() => {
    if (focusPending) useSidePanelStore.getState().consumeNoteFocus();
  }, [focusPending]);
  if (!topic)
    return <p className="text-sm text-muted-foreground">Select a topic to see its note.</p>;
  if (!canEdit) {
    return topic.note === '' ? (
      <p className="text-sm text-muted-foreground">This topic has no note.</p>
    ) : (
      <NoteView markdown={topic.note} />
    );
  }
  return (
    <NoteEditor
      // A new topic, or the note opened again by its icon or shortcut, starts a fresh field (focused).
      key={`${topic.id}:${focus}`}
      value={topic.note}
      autoFocus={focusPending}
      onCommit={(note) => {
        if (useMindMapStore.getState().session?.canEdit)
          useMindMapStore.getState().updateTopics([topic.id], { note });
      }}
    />
  );
}
