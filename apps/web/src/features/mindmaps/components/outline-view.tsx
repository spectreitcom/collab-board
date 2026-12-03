import { isSummaryTopic } from '@board/mindmap-engine';
import { cn } from '@board/ui/lib/utils';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useCallback, useEffect, useRef } from 'react';

import { useTitleField } from '../hooks/use-title-field';
import { TOPIC_PLACEHOLDER } from '../model/measure-topic';
import {
  cancelEditingTopic,
  commitTopicTitle,
  startEditingTopic,
  toggleTopicCollapsed,
} from '../model/mindmap-commands';
import { outlineChildren } from '../model/outline-navigation';
import type { MapLayout } from '../model/use-layout';
import { useMindMapStore } from '../stores/mindmap-store';

const rowId = (id: string) => `outline-topic-${id}`;
const FLOATING_HEADING_ID = 'outline-floating-heading';
/** Prefix of summary topic rows. */
const SUMMARY_PREFIX = 'Σ ';

/**
 * The outliner view of the same map (spec "Outliner view"): the visible topics as a nested tree in the DOM, sharing the
 * store, the commands and the window keyboard of the map. Only the arrows differ: ↑ / ↓ move by rows, ← / → to the
 * parent / first child (the editor passes the row navigation). Rows are selected with a click, edited with a double
 * click or the keyboard and folded with their chevron; the tree keeps the focus (the selected row is its active
 * descendant). Summary topics follow the last member of their summary (prefixed `Σ`); floating topics are listed
 * after the main tree under a `Floating topics` heading. Relationships and boundaries are not shown. While focused, the
 * focus topic is the root of the outline (and floating topics are not listed).
 */
export function OutlineView({ map }: { map: MapLayout }) {
  const treeRef = useRef<HTMLUListElement>(null);
  const primary = useMindMapStore((s) => s.primary);
  const focusTree = useCallback(() => treeRef.current?.focus({ preventScroll: true }), []);

  useEffect(() => {
    focusTree();
  }, [focusTree]);

  // The selected row is kept on screen when the selection moves.
  useEffect(() => {
    if (!primary) return;
    document
      .getElementById(rowId(primary))
      ?.querySelector(':scope > [data-outline-row]')
      ?.scrollIntoView?.({ block: 'nearest' });
  }, [primary]);

  const active = primary && map.visible.nodes.has(primary) ? rowId(primary) : undefined;
  return (
    <div className="absolute inset-0 overflow-auto bg-background">
      <ul
        ref={treeRef}
        role="tree"
        aria-label="Outline"
        aria-activedescendant={active}
        tabIndex={0}
        className="mx-auto max-w-3xl px-4 py-6 outline-none"
      >
        <OutlineItem id={map.visible.rootId} level={1} map={map} onDone={focusTree} />
        {map.visible.floating.length > 0 ? (
          <li role="none" className="mt-6">
            <div
              id={FLOATING_HEADING_ID}
              className="mb-1 px-2 text-xs font-medium tracking-wide text-muted-foreground uppercase"
            >
              Floating topics
            </div>
            <ul role="group" aria-labelledby={FLOATING_HEADING_ID}>
              {map.visible.floating.map((id) => (
                <OutlineItem key={id} id={id} level={1} map={map} onDone={focusTree} />
              ))}
            </ul>
          </li>
        ) : null}
      </ul>
    </div>
  );
}

interface OutlineItemProps {
  id: string;
  /** `aria-level`: the central topic is 1. */
  level: number;
  map: MapLayout;
  /** Editing ended from the keyboard or a fold was clicked: the focus goes back to the tree. */
  onDone: () => void;
}

function OutlineItem({ id, level, map, onDone }: OutlineItemProps) {
  const title = useMindMapStore((s) => s.topics[id]?.title ?? '');
  const selected = useMindMapStore((s) => s.selection.includes(id));
  const editing = useMindMapStore((s) => (s.editing?.id === id ? s.editing : null));
  const select = useMindMapStore((s) => s.select);

  const children = outlineChildren(map.visible, id);
  const hasChildren = outlineChildren(map.tree, id).length > 0;
  const prefix = isSummaryTopic(map.tree, id) ? SUMMARY_PREFIX : '';
  // The central topic (and the focus topic, the root while focused) is never folded.
  const foldable = hasChildren && id !== map.visible.rootId;
  const folded = map.hidden.has(id);
  const labelId = `${rowId(id)}-title`;

  return (
    <li
      id={rowId(id)}
      role="treeitem"
      aria-level={level}
      aria-expanded={hasChildren ? !folded : undefined}
      aria-selected={selected}
      {...(editing ? { 'aria-label': prefix + title } : { 'aria-labelledby': labelId })}
    >
      <div
        data-outline-row
        onClick={() => select([id], id)}
        onDoubleClick={() => startEditingTopic(id)}
        className={cn(
          'flex items-start gap-1 rounded-md py-0.5 pr-2',
          selected ? 'bg-blue-100 dark:bg-blue-950' : 'hover:bg-accent',
        )}
        style={{ paddingLeft: (level - 1) * 20 }}
      >
        {foldable ? (
          <button
            type="button"
            tabIndex={-1}
            aria-label={folded ? 'Expand' : 'Collapse'}
            onClick={(event) => {
              event.stopPropagation();
              toggleTopicCollapsed(id);
              onDone();
            }}
            className="mt-0.5 grid size-5 shrink-0 place-items-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            {folded ? (
              <ChevronRight className="size-4" aria-hidden />
            ) : (
              <ChevronDown className="size-4" aria-hidden />
            )}
          </button>
        ) : (
          <span className="size-5 shrink-0" aria-hidden />
        )}
        {editing ? (
          <OutlineTitleEditor
            key={`${id}:${editing.initialText ?? ''}`}
            id={id}
            title={title}
            {...(editing.initialText === undefined ? {} : { initialText: editing.initialText })}
            onDone={onDone}
          />
        ) : (
          <span
            id={labelId}
            className={cn(
              'min-w-0 flex-1 py-0.5 text-sm whitespace-pre-wrap break-words',
              id === map.visible.rootId && 'text-base font-semibold',
              title === '' && 'text-muted-foreground',
            )}
          >
            {prefix}
            {title === '' ? TOPIC_PLACEHOLDER : title}
          </span>
        )}
      </div>
      {children.length > 0 ? (
        <ul role="group">
          {children.map((child) => (
            <OutlineItem key={child} id={child} level={level + 1} map={map} onDone={onDone} />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

/** The inline title field of a row, with the same commit semantics as the map's overlay. */
function OutlineTitleEditor({
  id,
  title,
  initialText,
  onDone,
}: {
  id: string;
  title: string;
  initialText?: string;
  onDone: () => void;
}) {
  const field = useTitleField({
    title,
    ...(initialText === undefined ? {} : { initialText }),
    onCommit: (value, then, source) => {
      commitTopicTitle(id, value, then);
      // After a blur the focus stays where the user moved it.
      if (source === 'keyboard') onDone();
    },
    onCancel: () => {
      cancelEditingTopic();
      onDone();
    },
  });
  return (
    <textarea
      {...field.props}
      rows={Math.max(1, field.value.split('\n').length)}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      className="min-w-0 flex-1 resize-none rounded border border-blue-600 bg-background px-1 py-0.5 text-sm outline-none"
    />
  );
}
