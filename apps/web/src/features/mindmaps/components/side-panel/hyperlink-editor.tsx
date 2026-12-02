import { type MindMapTopic, normalizeUserUrl } from '@board/contracts';
import { Input } from '@board/ui/components/input';
import { useEffect, useRef, useState } from 'react';

import { useMindMapStore } from '../../stores/mindmap-store';
import { PanelPopover } from './panel-popover';

/** Longest hyperlink the API accepts (`WebUrlSchema`). */
const HYPERLINK_MAX_LENGTH = 2048;

/**
 * Saves an address typed but not saved yet to its own topic when the popover goes away. Invalid drafts are dropped,
 * and so is an emptied field (removing a link takes Save or "Remove link").
 */
function saveLeftDraft(topicId: string, draft: string): void {
  const state = useMindMapStore.getState();
  const topic = state.topics[topicId];
  const url = normalizeUserUrl(draft);
  if (!state.session?.canEdit || !topic || !url || url.length > HYPERLINK_MAX_LENGTH) return;
  if (url !== topic.hyperlink) state.updateTopics([topicId], { hyperlink: url });
}

/**
 * The primary topic's hyperlink (http/https only; `example.com` becomes `https://example.com/`). Saving or removing
 * is one undo step; the link icon on the topic opens it in a new tab. A valid address left in the field is saved
 * when the popover goes away (another topic selected, a press outside); Escape discards it.
 */
export function HyperlinkEditor({ topic, onClose }: { topic: MindMapTopic; onClose: () => void }) {
  const [draft, setDraft] = useState(topic.hyperlink ?? '');
  const [error, setError] = useState<string | null>(null);
  /**
   * `done`: the draft was saved, removed or discarded (nothing is left to save when the popover goes away).
   * `opened`: the field's value when the popover opened — an untouched field saves nothing (a link changed elsewhere
   * meanwhile is not reverted).
   */
  const left = useRef({ draft, opened: draft, done: false });
  const setHyperlink = (hyperlink: string | null) => {
    left.current.done = true;
    useMindMapStore.getState().updateTopics([topic.id], { hyperlink });
  };

  useEffect(() => {
    left.current.draft = draft;
  });
  const topicId = topic.id;
  useEffect(
    () => () => {
      const { draft: last, opened, done } = left.current;
      if (!done && last !== opened && last.trim() !== '') saveLeftDraft(topicId, last);
    },
    [topicId],
  );
  const cancel = () => {
    left.current.done = true;
    onClose();
  };

  const save = () => {
    if (draft.trim() === '') {
      setHyperlink(null);
      onClose();
      return;
    }
    const url = normalizeUserUrl(draft);
    if (!url) {
      setError('Enter a web address (http or https).');
      return;
    }
    // Normalising may lengthen the address (percent-encoding); the API accepts at most this many characters.
    if (url.length > HYPERLINK_MAX_LENGTH) {
      setError(`Links can be at most ${HYPERLINK_MAX_LENGTH} characters.`);
      return;
    }
    setHyperlink(url);
    onClose();
  };

  return (
    <PanelPopover title="Hyperlink" onClose={onClose} onCancel={cancel}>
      <form
        className="flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <Input
          aria-label="Link address"
          placeholder="https://example.com"
          value={draft}
          aria-invalid={error !== null}
          onChange={(event) => {
            setDraft(event.target.value);
            setError(null);
          }}
          className="h-8"
        />
        {error ? (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        ) : null}
        <div className="flex justify-end gap-2">
          {topic.hyperlink ? (
            <button
              type="button"
              onClick={() => {
                setHyperlink(null);
                onClose();
              }}
              className="rounded-md border px-2 py-1 text-xs"
            >
              Remove link
            </button>
          ) : null}
          <button
            type="submit"
            className="rounded-md bg-primary px-2 py-1 text-xs text-primary-foreground"
          >
            Save
          </button>
        </div>
      </form>
    </PanelPopover>
  );
}
