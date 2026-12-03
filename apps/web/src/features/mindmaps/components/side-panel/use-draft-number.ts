import { useEffect, useRef, useState } from 'react';

interface DraftRules {
  shown: string;
  parse: (draft: string) => number | null;
  isChange: (value: number) => boolean;
}

/** The value to commit for an unmounted field's `draft`, or null (untouched, not a number or no change). */
function pendingValue(draft: string, { shown, parse, isChange }: DraftRules): number | null {
  if (draft === shown) return null;
  const value = parse(draft);
  return value !== null && isChange(value) ? value : null;
}

/**
 * Draft of a number field that is committed on Enter, blur or unmount (one change per edit). Only a draft the user
 * edited is committed: an untouched field shows `shown` and never writes it back, even when `parse` would round it.
 * A draft still typed when the field goes away (another topic was selected first) is committed to its topics.
 */
export function useDraftNumber({
  shown,
  parse,
  format = String,
  isChange,
  onCommit,
}: {
  /** The value shown while the user is not editing. */
  shown: string;
  /** A valid value from a draft (rounded / clamped), or null when it is not a number. */
  parse: (draft: string) => number | null;
  format?: (value: number) => string;
  /** Whether committing `value` changes anything. */
  isChange: (value: number) => boolean;
  onCommit: (value: number) => void;
}): { draft: string; setDraft: (draft: string) => void; commit: () => void } {
  const [draft, setDraft] = useState(shown);
  const [synced, setSynced] = useState(shown);
  if (shown !== synced) {
    setSynced(shown);
    setDraft(shown);
  }
  const latest = useRef({ draft, shown, parse, isChange, onCommit });
  useEffect(() => {
    latest.current = { draft, shown, parse, isChange, onCommit };
  });
  useEffect(
    () => () => {
      const value = pendingValue(latest.current.draft, latest.current);
      if (value !== null) latest.current.onCommit(value);
    },
    [],
  );

  const commit = () => {
    if (draft === shown) return;
    const value = parse(draft);
    if (value === null) {
      setDraft(shown);
      return;
    }
    setDraft(format(value));
    if (isChange(value)) onCommit(value);
  };
  return { draft, setDraft, commit };
}
