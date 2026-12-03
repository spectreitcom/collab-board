import { cn } from '@board/ui/lib/utils';
import { useEffect, useState } from 'react';

import { useMindMapStore } from '../stores/mindmap-store';

/** How close to the top edge (px) the pointer brings up the `Exit zen` button. */
const REVEAL_EDGE = 48;

/**
 * The only control of zen mode: shown while the pointer (mouse, pen or a touch drag) is near the top edge of the
 * window, or while it has the keyboard focus (so it stays reachable with Tab). On touch screens (coarse pointer),
 * where nothing hovers, it stays on screen, dimmed, so zen can always be left. Escape leaves zen too.
 */
export function ZenExitButton() {
  const [near, setNear] = useState(false);
  const setZen = useMindMapStore((s) => s.setZen);

  useEffect(() => {
    const onMove = (event: PointerEvent) => setNear(event.clientY <= REVEAL_EDGE);
    window.addEventListener('pointermove', onMove);
    return () => window.removeEventListener('pointermove', onMove);
  }, []);

  return (
    <button
      type="button"
      data-visible={near}
      title="Exit zen (Escape)"
      onClick={() => setZen(false)}
      className={cn(
        'fixed top-2 left-1/2 z-50 -translate-x-1/2 rounded-md border bg-background px-3 py-1.5 text-xs font-medium shadow-md transition-opacity hover:bg-accent',
        near
          ? 'opacity-100'
          : 'pointer-events-none opacity-0 focus-visible:pointer-events-auto focus-visible:opacity-100 pointer-coarse:pointer-events-auto pointer-coarse:opacity-60',
      )}
    >
      Exit zen
    </button>
  );
}
