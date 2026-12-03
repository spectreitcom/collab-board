import type { MindMapTopic } from '@board/contracts';
import { ChevronRight, X } from 'lucide-react';
import { useMemo } from 'react';

import { TOPIC_PLACEHOLDER } from '../model/measure-topic';
import { useMindMapStore } from '../stores/mindmap-store';

/**
 * The crumbs of a focus: the central topic, then the focus topic's ancestors from the top down, then the focus topic
 * (for a topic in a floating subtree the chain starts at the floating topic, after the central topic). Null without a
 * focus.
 */
function focusPath(
  topics: Readonly<Record<string, MindMapTopic>>,
  rootId: string | null,
  focusId: string | null,
): string[] | null {
  if (rootId === null || focusId === null || !topics[focusId]) return null;
  const path = [focusId];
  const seen = new Set(path);
  for (let current = topics[focusId]?.parentId ?? null; current !== null && !seen.has(current);) {
    seen.add(current);
    path.push(current);
    current = topics[current]?.parentId ?? null;
  }
  if (path.at(-1) !== rootId) path.push(rootId);
  return path.reverse();
}

/**
 * Breadcrumb of the focus (drill down) over the map or outline: root → … → focus. A crumb focuses that topic, the
 * central topic's crumb (and the close button) shows the whole map again.
 */
export function FocusBreadcrumb() {
  const focusId = useMindMapStore((s) => s.focusId);
  const topics = useMindMapStore((s) => s.topics);
  const rootId = useMindMapStore((s) => s.session?.boardId ?? null);
  const enterFocus = useMindMapStore((s) => s.enterFocus);
  const exitFocus = useMindMapStore((s) => s.exitFocus);
  const path = useMemo(() => focusPath(topics, rootId, focusId), [topics, rootId, focusId]);
  if (!path) return null;

  return (
    <nav
      aria-label="Focus path"
      className="absolute top-3 left-3 z-10 flex max-w-[calc(100%-1.5rem)] items-center gap-1 rounded-lg border bg-background/95 p-1 text-xs shadow-sm"
    >
      <ol className="flex min-w-0 items-center overflow-x-auto">
        {path.map((id, index) => {
          const title = topics[id]?.title || TOPIC_PLACEHOLDER;
          const current = id === focusId;
          return (
            <li key={id} className="flex shrink-0 items-center">
              {index > 0 ? (
                <ChevronRight className="size-3.5 text-muted-foreground" aria-hidden />
              ) : null}
              <button
                type="button"
                aria-current={current ? 'location' : undefined}
                title={title}
                onClick={() => (id === rootId ? exitFocus() : enterFocus(id))}
                className={
                  current
                    ? 'max-w-48 truncate rounded px-1.5 py-1 font-medium text-foreground hover:bg-accent'
                    : 'max-w-48 truncate rounded px-1.5 py-1 text-muted-foreground hover:bg-accent hover:text-foreground'
                }
              >
                {title}
              </button>
            </li>
          );
        })}
      </ol>
      <button
        type="button"
        aria-label="Exit focus"
        title="Exit focus (Escape)"
        onClick={exitFocus}
        className="grid size-6 shrink-0 place-items-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
      >
        <X className="size-3.5" aria-hidden />
      </button>
    </nav>
  );
}
