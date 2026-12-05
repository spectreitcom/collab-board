import type { Activation, LifelineElement, LifelineKind } from '@board/contracts';

import { breakUndoMerge } from '../history/history-store';
import { useCanvasStore } from '../stores';
import { canEdit, updateElements } from './editor-commands';
import { newUmlMemberId } from './element-model';
import { activationAround, layoutOf } from './lifeline-layout';

function lifelineOf(id: string): LifelineElement | null {
  if (!canEdit()) return null;
  const element = useCanvasStore.getState().elements[id];
  return element?.type === 'LIFELINE' ? element : null;
}

/** One undo step of its own: never merged with the edits before or after it. */
function commit(id: string, properties: Partial<LifelineElement['properties']>): void {
  breakUndoMerge();
  updateElements({ [id]: { properties } });
  breakUndoMerge();
}

export function renameLifeline(id: string, name: string): void {
  const element = lifelineOf(id);
  if (!element || element.properties.name === name) return;
  commit(id, { name });
}

export function setLifelineKind(id: string, kind: LifelineKind): void {
  const element = lifelineOf(id);
  if (!element || element.properties.kind === kind) return;
  commit(id, { kind });
}

export function setLifelineFontSize(id: string, fontSize: number): void {
  const element = lifelineOf(id);
  if (!element || element.properties.fontSize === fontSize) return;
  commit(id, { fontSize });
}

/** Adds a bar below the last one (or under the head); returns its id, '' when the line has no room. */
export function addActivation(id: string): string {
  const element = lifelineOf(id);
  if (!element) return '';
  const { activations } = element.properties;
  const after = activations.reduce(
    (bottom, bar) => Math.max(bottom, bar.top + bar.height),
    layoutOf(element).headHeight,
  );
  const bar = activationAround(element, after + 20 + 30, newUmlMemberId());
  if (!bar) return '';
  commit(id, { activations: [...activations, bar] });
  return bar.id;
}

/** Changes a bar's top or height (kept on the line, at least the minimum height). */
export function updateActivation(
  id: string,
  activationId: string,
  patch: Partial<Pick<Activation, 'top' | 'height'>>,
): void {
  const element = lifelineOf(id);
  if (!element) return;
  const head = layoutOf(element).headHeight;
  let changed = false;
  const activations = element.properties.activations.map((bar) => {
    if (bar.id !== activationId) return bar;
    const top = Math.min(Math.max(patch.top ?? bar.top, head), element.height - 8);
    const height = Math.min(Math.max(patch.height ?? bar.height, 8), element.height - top);
    changed = top !== bar.top || height !== bar.height;
    return { ...bar, top, height };
  });
  if (changed) commit(id, { activations });
}

export function deleteActivation(id: string, activationId: string): void {
  const element = lifelineOf(id);
  if (!element || !element.properties.activations.some((bar) => bar.id === activationId)) return;
  commit(id, {
    activations: element.properties.activations.filter((bar) => bar.id !== activationId),
  });
}
