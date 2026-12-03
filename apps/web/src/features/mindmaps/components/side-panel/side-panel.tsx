import { ASSET_MIME_TYPES, TOPIC_IMAGE_WIDTH_MAX, TOPIC_IMAGE_WIDTH_MIN } from '@board/contracts';
import { cn } from '@board/ui/lib/utils';
import { ImagePlus, Link2, Tag, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';

import { editTargetsOf } from '../../model/mindmap-commands';
import { removeTopicImage, setTopicImageWidth, uploadTopicImage } from '../../model/topic-image';
import type { MapLayout } from '../../model/use-layout';
import { DEFAULT_APPEARANCE } from '../../model/use-layout';
import { useMindMapStore } from '../../stores/mindmap-store';
import { type SidePanelTab, useSidePanelStore } from '../../stores/side-panel-store';
import { FormatTab } from './format-tab';
import { HyperlinkEditor } from './hyperlink-editor';
import { LabelsEditor } from './labels-editor';
import { MarkersTab } from './markers-tab';
import { NotesTab } from './notes-tab';

const TABS: readonly { value: SidePanelTab; label: string }[] = [
  { value: 'format', label: 'Format' },
  { value: 'markers', label: 'Markers' },
  { value: 'notes', label: 'Notes' },
];

const contentButton =
  'flex h-7 items-center gap-1 rounded-md border px-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50';

function commitImageWidth(topicId: string, draft: string | null): void {
  if (draft !== null && draft.trim() !== '' && Number.isFinite(Number(draft)))
    setTopicImageWidth(topicId, Number(draft));
}

/** Image of the primary topic: upload (replaces it), display width and remove. */
function ImageControls({ topicId, width }: { topicId: string; width: number | null }) {
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<{ uploading: boolean; error: string | null }>({
    uploading: false,
    error: null,
  });
  const [draft, setDraft] = useState<string | null>(null);

  const upload = async (file: File) => {
    setState({ uploading: true, error: null });
    const error = await uploadTopicImage(topicId, file);
    setState({ uploading: false, error });
  };
  const commitWidth = () => {
    commitImageWidth(topicId, draft);
    setDraft(null);
  };
  // A width still typed when the controls go away (another topic was selected first) is saved on its topic.
  const pendingWidth = useRef(draft);
  useEffect(() => {
    pendingWidth.current = draft;
  });
  useEffect(() => () => commitImageWidth(topicId, pendingWidth.current), [topicId]);

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-1">
        <button
          type="button"
          className={contentButton}
          disabled={state.uploading}
          onClick={() => input.current?.click()}
        >
          <ImagePlus className="size-3.5" aria-hidden />
          {state.uploading ? 'Uploading…' : width === null ? 'Image' : 'Replace image'}
        </button>
        {width !== null ? (
          <>
            <input
              type="number"
              aria-label="Image width"
              title="Image width (px)"
              min={TOPIC_IMAGE_WIDTH_MIN}
              max={TOPIC_IMAGE_WIDTH_MAX}
              value={draft ?? String(width)}
              onChange={(event) => setDraft(event.target.value)}
              onBlur={commitWidth}
              onKeyDown={(event) => {
                if (event.key === 'Enter') commitWidth();
              }}
              className="h-7 w-16 rounded-md border bg-transparent px-1.5 text-xs"
            />
            <button
              type="button"
              aria-label="Remove image"
              title="Remove image"
              className={contentButton}
              onClick={() => removeTopicImage(topicId)}
            >
              <X className="size-3.5" aria-hidden />
            </button>
          </>
        ) : null}
      </div>
      <input
        ref={input}
        type="file"
        accept={ASSET_MIME_TYPES.join(',')}
        className="hidden"
        aria-label="Image file"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void upload(file);
        }}
      />
      {state.error ? (
        <p role="alert" className="text-xs text-destructive">
          {state.error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * The editor's right panel (spec "Right panel (toggle)"): Format, Markers and Notes tabs for the selected topic and
 * the map, plus labels, hyperlink and image of the primary topic. Labels and hyperlink are edited in popovers (also
 * opened by Mod + L / Mod + K). Read-only maps show everything without editing.
 */
export function SidePanel({ map }: { map: MapLayout | null }) {
  const tab = useSidePanelStore((s) => s.tab);
  const popover = useSidePanelStore((s) => s.popover);
  const { setTab, openPopover, closePopover, setOpen } = useSidePanelStore.getState();
  const canEdit = useMindMapStore((s) => s.session?.canEdit ?? false);
  const topic = useMindMapStore((s) => (s.primary ? (s.topics[s.primary] ?? null) : null));
  const targets = useMindMapStore(useShallow(editTargetsOf));
  const anyStyled = useMindMapStore((s) =>
    s.selection.some((id) => Object.keys(s.topics[id]?.style ?? {}).length > 0),
  );
  const settings = useMindMapStore((s) => s.settings);
  const style = topic ? (map?.styles.get(topic.id) ?? null) : null;
  const appearance = settings
    ? {
        layout: settings.layout,
        theme: settings.theme,
        branchColoring: settings.branchColoring,
        lineStyle: settings.lineStyle,
        spacing: settings.spacing,
        lineWidth: settings.lineWidth,
        taperedBranches: settings.taperedBranches,
        fontFamily: settings.fontFamily,
        backgroundPattern: settings.backgroundPattern,
      }
    : DEFAULT_APPEARANCE;

  return (
    <aside
      aria-label="Topic panel"
      className="relative flex w-72 shrink-0 flex-col border-l bg-background"
    >
      <div className="flex h-10 items-center gap-1 border-b px-2">
        <div role="tablist" aria-label="Panel" className="flex gap-1">
          {TABS.map((option) => (
            <button
              key={option.value}
              type="button"
              role="tab"
              aria-selected={tab === option.value}
              onClick={() => setTab(option.value)}
              className={cn(
                'rounded px-2 py-1 text-xs font-medium',
                tab === option.value
                  ? 'bg-accent text-foreground'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          aria-label="Close panel"
          title="Close panel"
          onClick={() => setOpen(false)}
          className="ml-auto grid size-7 place-items-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>
      {topic && canEdit ? (
        <div className="flex flex-wrap items-start gap-1 border-b p-2">
          <button
            type="button"
            className={contentButton}
            aria-pressed={popover === 'labels'}
            onClick={() => openPopover('labels')}
          >
            <Tag className="size-3.5" aria-hidden />
            Labels{topic.labels.length > 0 ? ` (${topic.labels.length})` : ''}
          </button>
          <button
            type="button"
            className={contentButton}
            aria-pressed={popover === 'hyperlink'}
            onClick={() => openPopover('hyperlink')}
          >
            <Link2 className="size-3.5" aria-hidden />
            {topic.hyperlink ? 'Edit link' : 'Link'}
          </button>
          <ImageControls key={topic.id} topicId={topic.id} width={topic.image?.width ?? null} />
        </div>
      ) : null}
      <div role="tabpanel" className="flex-1 overflow-y-auto p-3">
        {tab === 'format' ? (
          <FormatTab
            topic={topic}
            style={style}
            targets={targets}
            anyStyled={anyStyled}
            appearance={appearance}
            canEdit={canEdit}
          />
        ) : tab === 'markers' ? (
          <MarkersTab topic={topic} canEdit={canEdit} />
        ) : (
          <NotesTab topic={topic} canEdit={canEdit} />
        )}
      </div>
      {topic && canEdit && popover === 'labels' ? (
        <LabelsEditor key={topic.id} topic={topic} onClose={closePopover} />
      ) : null}
      {topic && canEdit && popover === 'hyperlink' ? (
        <HyperlinkEditor key={topic.id} topic={topic} onClose={closePopover} />
      ) : null}
    </aside>
  );
}
