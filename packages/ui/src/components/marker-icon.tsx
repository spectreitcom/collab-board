import type { MarkerId } from '@board/contracts';
import type * as React from 'react';

import { markerInner } from '../lib/marker-svg.js';

type MarkerIconProps = Omit<React.ComponentProps<'svg'>, 'id' | 'children'> & {
  id: MarkerId;
  size?: number;
};

/** A topic marker. The artwork is built from constants only (see `lib/marker-svg.ts`), never from user input. */
function MarkerIcon({ id, size = 16, ...props }: MarkerIconProps) {
  return (
    <svg
      data-slot="marker-icon"
      data-marker={id}
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      {...props}
      dangerouslySetInnerHTML={{ __html: markerInner(id) }}
    />
  );
}

export { MarkerIcon };
