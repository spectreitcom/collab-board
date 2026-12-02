import { VIDEO_PROVIDER_NAME, videoEmbedUrl } from '@board/contracts';
import { worldToScreen } from '@board/canvas-engine';
import { X } from 'lucide-react';

import { useCanvasStore, useMediaStore, useViewportStore } from '../../stores';

/**
 * Plays a video card in place: an iframe from the allowlisted provider, positioned over the card's thumbnail and
 * following pan, zoom and rotation. The iframe URL is derived from the provider and video id only.
 */
export function EmbedOverlay() {
  const playingId = useMediaStore((s) => s.playingId);
  const element = useCanvasStore((s) => (playingId ? s.elements[playingId] : undefined));
  const viewport = useViewportStore((s) => s.viewport);
  if (element?.type !== 'LINK' || !element.properties.embed) return null;

  const embed = element.properties.embed;
  const zoom = viewport.zoom;
  const origin = worldToScreen({ x: element.x, y: element.y }, viewport);
  const width = element.width * zoom;
  const height = Math.min((element.width * 9) / 16, element.height) * zoom;
  const title = element.properties.title || `${VIDEO_PROVIDER_NAME[embed.provider]} video`;

  return (
    <div
      className="absolute"
      style={{
        left: origin.x,
        top: origin.y,
        width,
        height,
        transform: `rotate(${element.rotation}deg)`,
        transformOrigin: '0 0',
      }}
    >
      <div className="size-full overflow-hidden rounded-t-[10px] bg-black shadow-lg">
        <iframe
          title={title}
          src={videoEmbedUrl(embed)}
          className="size-full border-0"
          allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
        />
      </div>
      {/* Outside the player frame, so it never covers the provider's own controls. */}
      <button
        type="button"
        aria-label="Close video"
        title="Close video (Esc)"
        onClick={() => useMediaStore.getState().stop()}
        className="absolute -top-3 -right-3 grid size-7 place-items-center rounded-full border bg-background text-foreground shadow outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <X className="size-4" aria-hidden />
      </button>
    </div>
  );
}
