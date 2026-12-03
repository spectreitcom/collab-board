import { Button } from '@board/ui/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@board/ui/components/dialog';
import { Label } from '@board/ui/components/label';
import { Download } from 'lucide-react';
import { useId, useState } from 'react';

import { downloadBlob, exportFileName } from '~/lib/download';

import { exportPng, type PngExportOptions } from '../../export/export-png';
import { useCanvasStore, useSelectionStore } from '../../stores';

const SCALES = [1, 2, 3] as const;

/** PNG export (spec 18): whole board or selection, resolution, transparent background. Available to viewers too. */
export function ExportDialog({ boardName }: { boardName: string }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<PngExportOptions['scope']>('board');
  const [scale, setScale] = useState<number>(2);
  const [transparent, setTransparent] = useState(false);
  const [status, setStatus] = useState<{ busy: boolean; message: string | null }>({
    busy: false,
    message: null,
  });
  const empty = useCanvasStore((s) => s.order.length === 0);
  const selectedIds = useSelectionStore((s) => s.selectedIds);
  const hasSelection = selectedIds.length > 0;
  const frameTitle = useCanvasStore((s) => {
    const ids = selectedIds;
    const element = ids.length === 1 ? s.elements[ids[0]!] : undefined;
    return element?.type === 'FRAME' ? element.properties.title || 'Frame' : null;
  });
  const effectiveScope =
    (scope === 'selection' && !hasSelection) || (scope === 'frame' && frameTitle === null)
      ? 'board'
      : scope;

  const run = async () => {
    setStatus({ busy: true, message: null });
    try {
      const result = await exportPng({ scope: effectiveScope, scale, transparent });
      if (!result) {
        setStatus({ busy: false, message: 'There is nothing to export.' });
        return;
      }
      downloadBlob(result.blob, exportFileName(boardName));
      setStatus({
        busy: false,
        message: result.downscaled
          ? `Exported at ${result.width} × ${result.height} px (reduced to the largest supported size).`
          : null,
      });
      if (!result.downscaled) setOpen(false);
    } catch {
      setStatus({ busy: false, message: 'The export failed. Try a lower resolution.' });
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setStatus({ busy: false, message: null });
      }}
    >
      <DialogTrigger asChild>
        <button
          type="button"
          className="flex h-8 items-center gap-1.5 rounded-md px-2 text-sm text-muted-foreground hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
          disabled={empty}
          title={empty ? 'The board is empty' : 'Export as PNG'}
        >
          <Download className="size-4" aria-hidden />
          Export
        </button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Export as PNG</DialogTitle>
          <DialogDescription>
            Download an image of the board, the selected elements or a frame.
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
            <legend className="mb-1 text-sm font-medium">Content</legend>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name={`${id}-scope`}
                checked={effectiveScope === 'board'}
                onChange={() => setScope('board')}
              />
              Entire board
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name={`${id}-scope`}
                checked={effectiveScope === 'selection'}
                disabled={!hasSelection}
                onChange={() => setScope('selection')}
              />
              Selected elements{hasSelection ? '' : ' (nothing selected)'}
            </label>
            {frameTitle !== null ? (
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="radio"
                  name={`${id}-scope`}
                  checked={effectiveScope === 'frame'}
                  onChange={() => setScope('frame')}
                />
                Frame “{frameTitle}”
              </label>
            ) : null}
          </fieldset>
          <div className="grid gap-2">
            <Label htmlFor={`${id}-scale`}>Resolution</Label>
            <select
              id={`${id}-scale`}
              className="h-9 rounded-md border bg-background px-2 text-sm"
              value={scale}
              onChange={(event) => setScale(Number(event.target.value))}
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
          <p role="status" className="min-h-5 text-sm text-muted-foreground">
            {status.busy ? 'Preparing the image…' : (status.message ?? '')}
          </p>
          <DialogFooter>
            <Button type="submit" disabled={status.busy}>
              Download PNG
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
