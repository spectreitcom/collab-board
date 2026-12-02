import { assetContentUrl } from '@board/contracts';
import { useSyncExternalStore } from 'react';

type Entry =
  | { status: 'loading'; image: HTMLImageElement }
  | { status: 'ready'; image: HTMLImageElement }
  | { status: 'error'; image: null };

/** One decoded image per asset, shared by every element that shows it. */
const cache = new Map<string, Entry>();
const listeners = new Set<() => void>();

function load(assetId: string): Entry {
  const existing = cache.get(assetId);
  if (existing) return existing;
  const image = new Image();
  const entry: Entry = { status: 'loading', image };
  cache.set(assetId, entry);
  image.onload = () => {
    cache.set(assetId, { status: 'ready', image });
    listeners.forEach((notify) => notify());
  };
  image.onerror = () => {
    cache.set(assetId, { status: 'error', image: null });
    listeners.forEach((notify) => notify());
  };
  // Same-origin URL (API redirect to the /storage presigned URL), so the canvas is never tainted.
  image.src = assetContentUrl(assetId);
  return entry;
}

function subscribe(notify: () => void) {
  listeners.add(notify);
  return () => listeners.delete(notify);
}

/** Loads an asset image for Konva; `null` assetId yields `{ status: 'none' }`. */
export function useAssetImage(
  assetId: string | null,
):
  | { status: 'none' | 'loading' | 'error'; image: null }
  | { status: 'ready'; image: HTMLImageElement } {
  const entry = useSyncExternalStore(
    subscribe,
    () => (assetId ? load(assetId) : null),
    () => null,
  );
  if (!assetId || !entry) return { status: 'none', image: null };
  if (entry.status === 'ready') return entry;
  return { status: entry.status, image: null };
}

/** Resolves once these assets finished loading (or failed), e.g. before rendering an export. */
export async function preloadAssetImages(assetIds: Iterable<string>): Promise<void> {
  await Promise.all(
    [...new Set(assetIds)].map(
      (assetId) =>
        new Promise<void>((resolve) => {
          const entry = load(assetId);
          if (entry.status !== 'loading') {
            resolve();
            return;
          }
          const unsubscribe = subscribe(() => {
            if (cache.get(assetId)?.status !== 'loading') {
              unsubscribe();
              resolve();
            }
          });
        }),
    ),
  );
}
