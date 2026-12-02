import { compareTopicOrder } from './ordering.js';

/** What search reads of a topic (a structural subset of the contracts' `MindMapTopic`). */
export interface SearchableTopic {
  readonly id: string;
  readonly parentId: string | null;
  readonly orderKey: string;
  readonly title: string;
  readonly note: string;
  readonly labels: readonly string[];
}

/** Lower case without diacritics: NFD with combining marks stripped; `ł` has no decomposition, so it is mapped. */
function normalize(text: string): string {
  return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/ł/g, 'l');
}

/**
 * Ids of the topics whose title, note or one of whose labels contains `query`, ignoring case and diacritics, in
 * document order: depth-first, children by `(orderKey, id)`. The root's tree comes first, then the other top-level
 * topics (floating topics, topics whose parent is not in the list) in `(orderKey, id)` order. A blank query matches
 * nothing.
 */
export function searchTopics(
  topics: Iterable<SearchableTopic>,
  query: string,
  rootId: string,
): string[] {
  const needle = normalize(query.trim());
  if (needle === '') return [];

  const all = [...topics];
  const ids = new Set(all.map((topic) => topic.id));
  const children = new Map<string, SearchableTopic[]>();
  const topLevel: SearchableTopic[] = [];
  for (const topic of all) {
    if (topic.parentId === null || !ids.has(topic.parentId)) {
      topLevel.push(topic);
      continue;
    }
    const siblings = children.get(topic.parentId);
    if (siblings) siblings.push(topic);
    else children.set(topic.parentId, [topic]);
  }

  const matches = (topic: SearchableTopic) =>
    normalize(topic.title).includes(needle) ||
    normalize(topic.note).includes(needle) ||
    topic.labels.some((label) => normalize(label).includes(needle));

  // Every topic has one parent, so the walk from the top-level topics cannot revisit one (topics caught in a parent
  // cycle of a corrupt snapshot are unreachable and skipped).
  const result: string[] = [];
  const rootFirst = (a: SearchableTopic, b: SearchableTopic) =>
    Number(b.id === rootId) - Number(a.id === rootId) || compareTopicOrder(a, b);
  const stack = topLevel.sort(rootFirst).reverse();
  while (stack.length > 0) {
    const topic = stack.pop()!;
    if (matches(topic)) result.push(topic.id);
    const next = (children.get(topic.id) ?? []).sort(compareTopicOrder);
    for (let i = next.length - 1; i >= 0; i--) stack.push(next[i]!);
  }
  return result;
}
