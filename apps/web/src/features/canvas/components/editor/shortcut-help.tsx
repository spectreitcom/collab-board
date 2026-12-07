import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@board/ui/components/dialog';
import { Keyboard } from 'lucide-react';

import { useShortcutHelpStore } from '../../stores/shortcut-help-store';

/** Keyboard shortcuts of the editor (spec 25). `Mod` is Ctrl, or ⌘ on macOS. */
const SECTIONS: { title: string; items: [keys: string, action: string][] }[] = [
  {
    title: 'Tools',
    items: [
      ['V', 'Select'],
      ['H', 'Hand (or hold Space and drag)'],
      ['N', 'Sticky note'],
      ['T', 'Text'],
      ['R', 'Rectangle'],
      ['O', 'Ellipse'],
      ['L', 'Connector'],
      ['P', 'Pen'],
      ['M', 'Highlighter'],
      ['E', 'Eraser'],
      ['F', 'Frame'],
      ['C', 'Comment'],
    ],
  },
  {
    title: 'Edit',
    items: [
      ['Mod + Z', 'Undo'],
      ['Mod + Shift + Z', 'Redo'],
      ['Mod + C / X / V', 'Copy, cut, paste'],
      ['Mod + D', 'Duplicate'],
      ['Mod + A', 'Select all'],
      ['Mod + G', 'Group'],
      ['Mod + Shift + G', 'Ungroup'],
      ['Delete', 'Delete selection'],
      ['Arrow keys', 'Move (Shift: 10 units)'],
      ['Mod + ] / [', 'Bring forward / send backward'],
      ['Mod + Shift + ] / [', 'Bring to front / send to back'],
      ['Alt while dragging', 'Move without snapping'],
      ['Escape', 'Cancel'],
    ],
  },
  {
    title: 'View',
    items: [
      ['Mod + + / −', 'Zoom in / out'],
      ['Mod + 0', 'Reset zoom'],
      ['Shift + 1', 'Zoom to fit'],
      ['?', 'Show shortcuts'],
    ],
  },
];

export function ShortcutHelpButton() {
  const setOpen = useShortcutHelpStore((s) => s.setOpen);
  return (
    <button
      type="button"
      onClick={() => setOpen(true)}
      className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
      aria-label="Keyboard shortcuts"
      title="Keyboard shortcuts (?)"
    >
      <Keyboard className="size-4" aria-hidden />
    </button>
  );
}

export function ShortcutHelpDialog() {
  const open = useShortcutHelpStore((s) => s.open);
  const setOpen = useShortcutHelpStore((s) => s.setOpen);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>Mod is Ctrl, or ⌘ on macOS.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-5 sm:grid-cols-2">
          {SECTIONS.map((section) => (
            <section
              key={section.title}
              className={section.title === 'Edit' ? 'sm:row-span-2' : ''}
            >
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
