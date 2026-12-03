import { Button } from '@board/ui/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@board/ui/components/dialog';
import { Label } from '@board/ui/components/label';
import { useId, useState } from 'react';

import { downloadBlob, exportFileName } from '~/lib/download';

import { exportMindMapMarkdown, type MindMapExportScope } from '../export/export-markdown';
import { exportMindMapPng, type MindMapPngOptions } from '../export/export-mindmap-png';
import { useMindMapStore } from '../stores/mindmap-store';

type Format = 'png' | 'markdown';

const SCALES = [1, 2, 3] as const satisfies readonly MindMapPngOptions['scale'][];

interface Status {
  busy: boolean;
  message: string | null;
}

const IDLE: Status = { busy: false, message: null };

/**
 * Export of the map (spec "Export"): PNG or Markdown of the entire map or the selected branch, the PNG resolution and
 * transparent background, and whether folded branches are included. Runs on the client; available to viewers too.
 */
export function MindMapExportDialog({
  boardName,
  open,
  onOpenChange,
  onCloseAutoFocus,
}: {
  boardName: string;
  open: boolean;
  /** Where the focus goes when the dialog closes (Radix default: the element focused when it opened). */
  onCloseAutoFocus?: (event: Event) => void;
  onOpenChange: (open: boolean) => void;
}) {
  const id = useId();
  const [format, setFormat] = useState<Format>('png');
  const [scope, setScope] = useState<MindMapExportScope>('map');
  const [scale, setScale] = useState<MindMapPngOptions['scale']>(2);
  const [transparent, setTransparent] = useState(false);
  const [includeCollapsed, setIncludeCollapsed] = useState(true);
  const [status, setStatus] = useState<Status>(IDLE);
  const branchTitle = useMindMapStore((s) =>
    s.primary ? (s.topics[s.primary]?.title ?? null) : null,
  );
  const hasBranch = branchTitle !== null;
  const effectiveScope = scope === 'branch' && !hasBranch ? 'map' : scope;

  const run = async () => {
    if (format === 'markdown') {
      const done = exportMindMapMarkdown(effectiveScope, { boardName, includeCollapsed });
      if (done) {
        setStatus(IDLE);
        onOpenChange(false);
      } else setStatus({ busy: false, message: 'There is nothing to export.' });
      return;
    }
    setStatus({ busy: true, message: null });
    try {
      const result = await exportMindMapPng({
        scope: effectiveScope,
        scale,
        transparent,
        expandAll: includeCollapsed,
      });
      if (!result) {
        setStatus({ busy: false, message: 'There is nothing to export.' });
        return;
      }
      downloadBlob(result.blob, exportFileName(boardName));
      if (result.downscaled) {
        setStatus({
          busy: false,
          message: `Exported at ${result.width} × ${result.height} px (reduced to the largest supported size).`,
        });
      } else {
        setStatus(IDLE);
        onOpenChange(false);
      }
    } catch {
      setStatus({ busy: false, message: 'The export failed. Try a lower resolution.' });
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        // The message of the last export is cleared on closing (the options are kept).
        if (!next) setStatus(IDLE);
        onOpenChange(next);
      }}
    >
      <DialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <DialogHeader>
          <DialogTitle>Export</DialogTitle>
          <DialogDescription>
            Download an image or a Markdown outline of the map or the selected branch.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void run();
          }}
        >
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">Format</legend>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name={`${id}-format`}
                checked={format === 'png'}
                onChange={() => setFormat('png')}
              />
              PNG
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name={`${id}-format`}
                checked={format === 'markdown'}
                onChange={() => setFormat('markdown')}
              />
              Markdown
            </label>
          </fieldset>
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">Content</legend>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name={`${id}-scope`}
                checked={effectiveScope === 'map'}
                onChange={() => setScope('map')}
              />
              Entire map
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name={`${id}-scope`}
                checked={effectiveScope === 'branch'}
                disabled={!hasBranch}
                onChange={() => setScope('branch')}
              />
              <span className="truncate">
                Selected branch{hasBranch ? ` “${branchTitle || 'Topic'}”` : ' (nothing selected)'}
              </span>
            </label>
          </fieldset>
          {format === 'png' ? (
            <>
              <div className="grid gap-2">
                <Label htmlFor={`${id}-scale`}>Resolution</Label>
                <select
                  id={`${id}-scale`}
                  className="h-9 rounded-md border bg-background px-2 text-sm"
                  value={scale}
                  onChange={(event) =>
                    setScale(Number(event.target.value) as MindMapPngOptions['scale'])
                  }
                >
                  {SCALES.map((value) => (
                    <option key={value} value={value}>
                      {value}×
                    </option>
                  ))}
                </select>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={transparent}
                  onChange={(event) => setTransparent(event.target.checked)}
                />
                Transparent background
              </label>
            </>
          ) : null}
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={includeCollapsed}
              onChange={(event) => setIncludeCollapsed(event.target.checked)}
            />
            Include collapsed branches
          </label>
          <p role="status" className="min-h-5 text-sm text-muted-foreground">
            {status.busy ? 'Preparing the image…' : (status.message ?? '')}
          </p>
          <DialogFooter>
            <Button type="submit" disabled={status.busy}>
              {format === 'png' ? 'Download PNG' : 'Download Markdown'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
