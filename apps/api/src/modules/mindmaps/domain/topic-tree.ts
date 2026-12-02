import type { TopicSide } from './topic';

/** The requested parent followed by its ancestors up to the root. */
export type AncestorChain = readonly { id: string; deletedAt: Date | null }[];

/** Pure tree rules (no I/O); the application layer loads the `AncestorChain` through the repository. */
export const TopicTree = {
  /**
   * The first live entry of the chain. When the requested parent was deleted concurrently the topic is
   * reattached to its nearest live ancestor. The root is never deleted, so a valid chain always has a live entry.
   */
  resolveParent(
    requestedParentId: string,
    chain: AncestorChain,
  ): { parentId: string; reattached: boolean } {
    const live = chain.find((entry) => entry.deletedAt === null);
    if (!live) return { parentId: requestedParentId, reattached: false };
    return { parentId: live.id, reattached: live.id !== requestedParentId };
  },

  /** Whether moving `topicId` under the chain's head would make it its own ancestor. */
  createsCycle(topicId: string, chain: AncestorChain): boolean {
    return chain.some((entry) => entry.id === topicId);
  },

  /** Only children of the root have a side (default `RIGHT`); deeper topics inherit theirs, so it is `null`. */
  sideFor(parentIsRoot: boolean, requested: TopicSide | null): TopicSide | null {
    if (!parentIsRoot) return null;
    return requested ?? 'RIGHT';
  },
};
