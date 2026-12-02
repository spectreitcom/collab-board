import { type MindMapTopic, normalizeUserUrl } from '@board/contracts';
import { Input } from '@board/ui/components/input';
import { useState } from 'react';

import { useMindMapStore } from '../../stores/mindmap-store';
import { PanelPopover } from './panel-popover';

/** Longest hyperlink the API accepts (`WebUrlSchema`). */
const HYPERLINK_MAX_LENGTH = 2048;

/**
 * The primary topic's hyperlink (http/https only; `example.com` becomes `https://example.com/`). Saving or removing
 * is one undo step; the link icon on the topic opens it in a new tab.
 */
export function HyperlinkEditor({ topic, onClose }: { topic: MindMapTopic; onClose: () => void }) {
  const [draft, setDraft] = useState(topic.hyperlink ?? '');
  const [error, setError] = useState<string | null>(null);
  const setHyperlink = (hyperlink: string | null) =>
    useMindMapStore.getState().updateTopics([topic.id], { hyperlink });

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
    <PanelPopover title="Hyperlink" onClose={onClose}>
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
