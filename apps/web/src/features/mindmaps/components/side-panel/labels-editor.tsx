import { LABEL_MAX_LENGTH, type MindMapTopic } from '@board/contracts';
import { Input } from '@board/ui/components/input';
import { X } from 'lucide-react';
import { useState } from 'react';

import { labelError } from '../../model/topic-content';
import { useMindMapStore } from '../../stores/mindmap-store';
import { PanelPopover } from './panel-popover';

/**
 * Labels of the primary topic (spec "Labels"): chips with a remove button and a field that adds a label on Enter.
 * Labels are trimmed, 1–50 characters, unique ignoring case, at most 10. Each add or remove is one undo step.
 */
export function LabelsEditor({ topic, onClose }: { topic: MindMapTopic; onClose: () => void }) {
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const setLabels = (labels: string[]) =>
    useMindMapStore.getState().updateTopics([topic.id], { labels });

  const add = () => {
    const problem = labelError(topic.labels, draft);
    setError(problem);
    if (problem) return;
    setLabels([...topic.labels, draft.trim()]);
    setDraft('');
  };

  return (
    <PanelPopover title="Labels" onClose={onClose}>
      <Input
        aria-label="New label"
        placeholder="Add a label and press Enter"
        value={draft}
        maxLength={LABEL_MAX_LENGTH}
        aria-invalid={error !== null}
        onChange={(event) => {
          setDraft(event.target.value);
          setError(null);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            add();
          }
        }}
        className="h-8"
      />
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
      {topic.labels.length > 0 ? (
        <ul aria-label="Topic labels" className="flex flex-wrap gap-1">
          {topic.labels.map((label) => (
            <li
              key={label}
              className="flex items-center gap-1 rounded-full bg-muted py-0.5 pr-1 pl-2 text-xs"
            >
              {label}
              <button
                type="button"
                aria-label={`Remove label ${label}`}
                onClick={() => setLabels(topic.labels.filter((existing) => existing !== label))}
                className="grid size-4 place-items-center rounded-full hover:bg-accent"
              >
                <X className="size-3" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">No labels yet.</p>
      )}
    </PanelPopover>
  );
}
