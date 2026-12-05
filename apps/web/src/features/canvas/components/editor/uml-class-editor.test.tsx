import type { UmlClassElement, UmlClassMember } from '@board/contracts';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { connectHistory, undo } from '../../history/history-store';
import { addElement } from '../../model/editor-commands';
import {
  IDLE,
  resetEditorStores,
  type UmlClassEditTarget,
  useCanvasStore,
  useToolStore,
} from '../../stores';
import { UmlClassEditor } from './uml-class-editor';

const BOARD = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const USER = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';

const member = (id: string, text: string): UmlClassMember => ({ id, text, static: false });

let stopHistory: () => void = () => undefined;

function seed(attributes: UmlClassMember[], methods: UmlClassMember[] = []): string {
  const created = addElement('UML_CLASS', { x: 0, y: 0, width: 240, height: 50 })!;
  useCanvasStore.getState().update({ [created.id]: { properties: { attributes, methods } } });
  stopHistory = connectHistory();
  return created.id;
}

const cls = (id: string) => useCanvasStore.getState().elements[id] as UmlClassElement;
const interaction = () => useToolStore.getState().interaction;
const input = () => screen.getByRole<HTMLInputElement>('textbox');

function edit(id: string, target: UmlClassEditTarget) {
  act(() =>
    useToolStore.getState().setInteraction({ mode: 'EDITING_UML_CLASS', elementId: id, target }),
  );
}

const type = (text: string) => fireEvent.change(input(), { target: { value: text } });
const press = (key: string, shiftKey = false) => fireEvent.keyDown(input(), { key, shiftKey });

beforeEach(() => {
  resetEditorStores();
  useCanvasStore.getState().start({ boardId: BOARD, userId: USER, canEdit: true });
  render(<UmlClassEditor />);
});

afterEach(() => {
  cleanup();
  stopHistory();
});

describe('UmlClassEditor', () => {
  it('renames the class and moves to the first member with Tab', () => {
    const id = seed([member('a', '- id: UUID')]);
    edit(id, 'name');
    expect(input().value).toBe('ClassName');
    expect(document.activeElement).toBe(input());
    type('User');
    press('Tab');
    expect(cls(id).properties.name).toBe('User');
    expect(interaction()).toMatchObject({ target: { memberId: 'a' } });
    expect(input().value).toBe('- id: UUID');
  });

  it('types a list with Enter and ends it with Enter on an empty line', () => {
    const id = seed([]);
    edit(id, { insertInto: 'attributes', after: null });
    expect(cls(id).properties.attributes).toHaveLength(1);
    type('+ name: String');
    press('Enter');
    type('+ email: String');
    press('Enter');
    expect(cls(id).properties.attributes.map((m) => m.text)).toEqual([
      '+ name: String',
      '+ email: String',
      '',
    ]);
    press('Enter');
    expect(cls(id).properties.attributes.map((m) => m.text)).toEqual([
      '+ name: String',
      '+ email: String',
    ]);
    expect(interaction()).toBe(IDLE);
  });

  it('inserts the new member right after the edited one', () => {
    const id = seed([member('a', 'first'), member('b', 'last')]);
    edit(id, { memberId: 'a' });
    press('Enter');
    type('middle');
    press('Escape');
    expect(cls(id).properties.attributes.map((m) => m.text)).toEqual(['first', 'middle', 'last']);
  });

  it('Backspace in an empty member deletes it and edits the previous one', () => {
    const id = seed([member('a', 'first'), member('b', '')]);
    edit(id, { memberId: 'b' });
    press('Backspace');
    expect(cls(id).properties.attributes.map((m) => m.id)).toEqual(['a']);
    expect(interaction()).toMatchObject({ target: { memberId: 'a' } });
    expect(input().value).toBe('first');
  });

  it('Escape on an emptied member removes it; Escape elsewhere commits', () => {
    const id = seed([], [member('m', 'save()')]);
    edit(id, { memberId: 'm' });
    type('');
    press('Escape');
    expect(cls(id).properties.methods).toHaveLength(0);
    undo();
    edit(id, { memberId: 'm' });
    type('load()');
    press('Escape');
    expect(cls(id).properties.methods[0]!.text).toBe('load()');
    expect(interaction()).toBe(IDLE);
  });

  it('inserts only one member under StrictMode', () => {
    cleanup();
    render(
      <StrictMode>
        <UmlClassEditor />
      </StrictMode>,
    );
    const id = seed([]);
    edit(id, { insertInto: 'methods', after: null });
    expect(cls(id).properties.methods).toHaveLength(1);
  });

  it('closes when the edited member disappears', () => {
    const id = seed([member('a', 'x')]);
    edit(id, { memberId: 'a' });
    act(() => useCanvasStore.getState().update({ [id]: { properties: { attributes: [] } } }));
    expect(interaction()).toBe(IDLE);
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});
