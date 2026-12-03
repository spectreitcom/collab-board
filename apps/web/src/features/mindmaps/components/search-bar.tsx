import type { MindMapTopic } from '@board/contracts';
import { searchTopics } from '@board/mindmap-engine';
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react';
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';

import { isMenuTarget, isTypingTarget } from '~/features/canvas/hooks/shortcuts';

import { isMacPlatform } from '../hooks/mindmap-shortcuts';
import type { MapLayout } from '../model/use-layout';
import { useMapViewportStore } from '../stores/map-viewport-store';
import { subscribeMindMapChanges, useMindMapStore } from '../stores/mindmap-store';

export interface SearchBarProps {
  map: MapLayout;
  /** Bumped by Mod + F while the bar is open: the field takes the focus again. */
  focusRequest: number;
  onClose: () => void;
}

const store = () => useMindMapStore.getState();

/**
 * Hits of `query` among the topics in view (attached to the map, inside the focus — folded branches included), in
 * document order (root tree first).
 */
function hitsOf(
  topics: Readonly<Record<string, MindMapTopic>>,
  map: Pick<MapLayout, 'tree' | 'scope'>,
  query: string,
): string[] {
  return searchTopics(Object.values(topics), query, map.tree.rootId).filter((id) =>
    map.scope.nodes.has(id),
  );
}

/**
 * Search over titles, notes and labels (spec "Editor (web)", Mod + F), ignoring case and diacritics. Going to a hit
 * selects it and centres the map on it (the outline scrolls to the selected row); hits in folded branches are shown
 * by unfolding their ancestors for the search only — they fold again when the search closes, unless the user edited
 * inside them. Enter / Shift + Enter go to the next / previous hit, Escape closes.
 */
export function SearchBar({ map, focusRequest, onClose }: SearchBarProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [current, setCurrent] = useState<string | null>(null);
  /** The hit the map still has to be centred on (its box appears in the layout after the unfold). */
  const centreOn = useRef<string | null>(null);
  const topics = useMindMapStore((s) => s.topics);

  // Recomputed when topics change (edits while searching).
  const hits = useMemo(() => hitsOf(topics, map, query), [topics, map, query]);
  const position = current === null ? -1 : hits.indexOf(current);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [focusRequest]);

  // Edits inside branches the search unfolded keep them unfolded; closing folds the rest again.
  useEffect(() => {
    const stop = subscribeMindMapChanges((change) =>
      store().keepSearchReveal(change.ids, change.previous),
    );
    return () => {
      stop();
      store().endSearchReveal();
    };
  }, []);

  // Escape closes the search wherever the focus is in the editor (its buttons, the map, the outline) — except where
  // Escape already means something: the field itself, title editing, text fields, menus and dialogs.
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || store().editing) return;
      const target = event.target;
      if (isTypingTarget(target) || isMenuTarget(target)) return;
      if (target instanceof HTMLElement && target.closest('[role="dialog"]')) return;
      event.preventDefault();
      close.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const centrePending = (layout: MapLayout) => {
    const id = centreOn.current;
    if (id === null) return;
    // The outline scrolls to the selected row on its own.
    if (store().view !== 'map') {
      centreOn.current = null;
      return;
    }
    const box = layout.layout.boxes.get(id);
    if (!box) return;
    centreOn.current = null;
    useMapViewportStore.getState().centre(box);
  };
  // A hit in a folded branch has a box once the unfolded map is laid out.
  useEffect(() => centrePending(map));

  /** Only the current hit's folded ancestors are unfolded: the previous hit's branch folds again. */
  const goTo = (id: string | undefined) => {
    if (id === undefined) return;
    setCurrent(id);
    const folding = store().searchRevealed;
    store().endSearchReveal();
    store().revealForSearch(id);
    store().select([id], id);
    centreOn.current = id;
    // When the folding changed, the boxes move: the hit is centred in the next layout.
    if (store().searchRevealed === folding) centrePending(map);
  };

  const step = (dir: 1 | -1) => {
    if (hits.length === 0) return;
    const from = position === -1 ? (dir === 1 ? -1 : 0) : position;
    goTo(hits[(from + dir + hits.length) % hits.length]);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const mod = isMacPlatform() ? event.metaKey : event.ctrlKey;
    if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
      event.preventDefault();
      step(event.shiftKey ? -1 : 1);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    } else if (
      mod &&
      !event.shiftKey &&
      !event.altKey &&
      (event.key.toLowerCase() === 'f' || event.code === 'KeyF')
    ) {
      // Mod + F in the field selects the query instead of opening the browser's find.
      event.preventDefault();
      event.currentTarget.select();
    }
  };

  return (
    <div
      role="search"
      className="absolute top-3 right-3 z-10 flex items-center gap-1 rounded-md border bg-background p-1 shadow"
    >
      <Search className="ml-1 size-4 shrink-0 text-muted-foreground" aria-hidden />
      <input
        ref={inputRef}
        type="search"
        aria-label="Search topics"
        placeholder="Search topics"
        value={query}
        onChange={(event) => {
          const next = event.target.value;
          setQuery(next);
          const found = hitsOf(store().topics, map, next);
          setCurrent(null);
          // No hit (or a cleared query): the previous hit's branch folds again.
          if (found.length === 0) store().endSearchReveal();
          else goTo(found[0]);
        }}
        onKeyDown={onKeyDown}
        className="h-7 w-48 bg-transparent px-1 text-sm outline-none [&::-webkit-search-cancel-button]:hidden"
      />
      {query.trim() !== '' ? (
        <span
          aria-live="polite"
          className="min-w-12 text-center text-xs text-muted-foreground tabular-nums"
        >
          {position + 1 > 0 ? position + 1 : 0} / {hits.length}
        </span>
      ) : null}
      <button
        type="button"
        aria-label="Previous match"
        title="Previous match (Shift + Enter)"
        disabled={hits.length === 0}
        onClick={() => step(-1)}
        className="grid size-7 place-items-center rounded text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40"
      >
        <ChevronUp className="size-4" aria-hidden />
      </button>
      <button
        type="button"
        aria-label="Next match"
        title="Next match (Enter)"
        disabled={hits.length === 0}
        onClick={() => step(1)}
        className="grid size-7 place-items-center rounded text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40"
      >
        <ChevronDown className="size-4" aria-hidden />
      </button>
      <button
        type="button"
        aria-label="Close search"
        title="Close (Escape)"
        onClick={onClose}
        className="grid size-7 place-items-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
      >
        <X className="size-4" aria-hidden />
      </button>
    </div>
  );
}
