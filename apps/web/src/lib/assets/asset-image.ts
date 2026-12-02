import { assetContentUrl } from '@board/contracts';
import { useSyncExternalStore } from 'react';

type Entry =
  | { status: 'loading'; image: HTMLImageElement }
  | { status: 'ready'; image: HTMLImageElement }
  | { status: 'error'; image: null };

/** One decoded image per asset, shared by every element that shows it. */
const cache = new Map<string, Entry>();
const listeners = new Set<() => void>();
/** Bumped (at most once per animation frame) after images finished loading or failed. */
let version = 0;
const versionListeners = new Set<() => void>();
let versionFrame: number | null = null;

function bumpVersion(): void {
  versionFrame = null;
  version++;
  versionListeners.forEach((notify) => notify());
}

function notifyAll(): void {
  listeners.forEach((notify) => notify());
  // Many images finishing together (a map opening) cause one re-measure, not one each.
  if (versionFrame !== null) return;
  if (typeof requestAnimationFrame === 'function')
    versionFrame = requestAnimationFrame(bumpVersion);
  else bumpVersion();
}

function load(assetId: string): Entry {
  const existing = cache.get(assetId);
  if (existing) return existing;
  const image = new Image();
  const entry: Entry = { status: 'loading', image };
  cache.set(assetId, entry);
  image.onload = () => {
    cache.set(assetId, { status: 'ready', image });
    notifyAll();
  };
  image.onerror = () => {
    cache.set(assetId, { status: 'error', image: null });
    notifyAll();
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

/**
 * Natural size of an asset image that finished loading (undefined while unknown or loading, null when it failed).
 * Never starts loading: pure, so it can run while rendering (see `loadAssetImages`).
 */
export function assetImageSize(
  assetId: string,
): { width: number; height: number } | null | undefined {
  const entry = cache.get(assetId);
  if (!entry || entry.status === 'loading') return undefined;
  if (entry.status === 'error') return null;
  return { width: entry.image.naturalWidth, height: entry.image.naturalHeight };
}

/** Starts loading these asset images (browser only; call from an effect). */
export function loadAssetImages(assetIds: Iterable<string>): void {
  for (const assetId of assetIds) load(assetId);
}

function subscribeVersion(notify: () => void) {
  versionListeners.add(notify);
  return () => versionListeners.delete(notify);
}

/**
 * A number that changes after asset images finished loading or failed (to re-measure what shows images); changes
 * within one animation frame are batched.
 */
export function useAssetImagesVersion(): number {
  return useSyncExternalStore(
    subscribeVersion,
    () => version,
    () => 0,
  );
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
