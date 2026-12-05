/** Width of an activation bar on a lifeline (world units). */
export const ACTIVATION_WIDTH = 12;

export interface LifelineLayout {
  /** Height of the head: the box with the name, or the actor figure with the name below it. */
  headHeight: number;
  /** Height of the actor figure (0 for an object head). */
  figureHeight: number;
}

export function lifelineLayout(fontSize: number, kind: 'object' | 'actor'): LifelineLayout {
  return kind === 'actor'
    ? { headHeight: fontSize * 4.6, figureHeight: fontSize * 3 }
    : { headHeight: fontSize * 2.6, figureHeight: 0 };
}

/** A message end's local height on the line: below the head and not past the end of the line. */
export function lifelineAnchorY(height: number, layout: LifelineLayout, y: number): number {
  return Math.min(Math.max(y, layout.headHeight), Math.max(height, layout.headHeight));
}

/** The activation bar containing local height `y` (the last one listed wins), or undefined. */
export function activationAt<T extends { top: number; height: number }>(
  activations: readonly T[],
  y: number,
): T | undefined {
  for (let i = activations.length - 1; i >= 0; i--) {
    const bar = activations[i]!;
    if (y >= bar.top && y <= bar.top + bar.height) return bar;
  }
  return undefined;
}

/**
 * The connector row of a message end at local height `y` on a lifeline `width` wide: on the line, or on the edges of
 * the activation bar the height falls in (input for `ConnectorEnd.row`).
 */
export function lifelineRow(
  width: number,
  y: number,
  onActivation: boolean,
): { top: number; height: number; left: number; right: number } {
  const half = onActivation ? ACTIVATION_WIDTH / 2 : 0;
  return { top: y, height: 0, left: width / 2 - half, right: width / 2 + half };
}
