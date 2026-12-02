import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@board/ui/components/dialog';

import { MINDMAP_SHORTCUT_SECTIONS } from '../hooks/mindmap-shortcuts';

/**
 * Keyboard shortcuts of the mind map editor, laid out like the canvas shortcuts dialog (which has its own fixed list).
 * Later parts add their keys to `MINDMAP_SHORTCUT_SECTIONS`.
 */
export function MindMapShortcutsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>
            Mod is Ctrl, or ⌘ on macOS. Mod + F searches the map; in text fields it is the browser’s
            find.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-5 sm:grid-cols-2">
          {MINDMAP_SHORTCUT_SECTIONS.map((section) => (
            <section key={section.title}>
              <h3 className="mb-2 text-sm font-medium">{section.title}</h3>
              <dl className="grid gap-1.5 text-sm">
                {section.items.map(([keys, action]) => (
                  <div key={keys} className="flex items-baseline justify-between gap-3">
                    <dt className="text-muted-foreground">{action}</dt>
                    <dd>
                      <kbd className="rounded border bg-muted px-1.5 py-0.5 font-mono text-xs whitespace-nowrap">
                        {keys}
                      </kbd>
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
