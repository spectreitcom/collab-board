import { UML_CLASS_MAX_MEMBERS, type UmlClassElement, type UmlClassMember } from '@board/contracts';
import { beforeEach, describe, expect, it } from 'vitest';

import { connectHistory, undo } from '../history/history-store';
import { resetEditorStores, useCanvasStore, useToolStore } from '../stores';
import { activateElement, addElement } from './editor-commands';
import { derivedHeightOf } from './element-model';
import {
  addUmlMember,
  deleteUmlMember,
  moveUmlMember,
  renameUmlClass,
  setUmlClassAbstract,
  setUmlClassFontSize,
  setUmlClassStereotype,
  updateUmlMember,
} from './uml-class-commands';
import { nextUmlClassTarget, targetAfterDeleting } from './uml-class-keyboard';
import { umlClassPartAt, umlClassTargetRect } from './uml-class-layout';

const BOARD = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const USER = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';

const member = (id: string, text = id): UmlClassMember => ({ id, text, static: false });
const cls = (id: string) => useCanvasStore.getState().elements[id] as UmlClassElement;
const texts = (id: string, section: 'attributes' | 'methods') =>
  cls(id).properties[section].map((m) => m.text);
const heightMatches = (id: string) =>
  expect(cls(id).height).toBeCloseTo(derivedHeightOf('UML_CLASS', cls(id).properties)!);

let stop: (() => void) | null = null;

/** A class with attributes a1, a2 and method m1; history starts after the seed. */
function makeClass(): UmlClassElement {
  const created = addElement('UML_CLASS', {
    x: 0,
    y: 0,
    width: 240,
    height: 50,
  }) as UmlClassElement;
  useCanvasStore.getState().update({
    [created.id]: {
      properties: { attributes: [member('a1'), member('a2')], methods: [member('m1')] },
    },
  });
  stop = connectHistory();
  return cls(created.id);
}

beforeEach(() => {
  resetEditorStores();
  useCanvasStore.getState().start({ boardId: BOARD, userId: USER, canEdit: true });
  return () => {
    stop?.();
    stop = null;
  };
});

describe('UML class commands', () => {
  it('derives the height from the members in the store (also for raw property patches)', () => {
    const c = makeClass();
    heightMatches(c.id);
  });

  it('renames, sets the stereotype and abstract flag, each one undo step', () => {
    const c = makeClass();
    const before = cls(c.id).height;
    renameUmlClass(c.id, 'User');
    setUmlClassStereotype(c.id, '  interface ');
    setUmlClassAbstract(c.id, true);
    expect(cls(c.id).properties).toMatchObject({
      name: 'User',
      stereotype: 'interface',
      abstract: true,
    });
    // The stereotype line makes the header taller.
    expect(cls(c.id).height).toBeGreaterThan(before);
    heightMatches(c.id);
    undo();
    expect(cls(c.id).properties.abstract).toBe(false);
    undo();
    expect(cls(c.id).properties.stereotype).toBe('');
    expect(cls(c.id).height).toBeCloseTo(before);
    undo();
    expect(cls(c.id).properties.name).toBe('ClassName');
  });

  it('adds a member after another or at the end, and deletes it', () => {
    const c = makeClass();
    const added = addUmlMember(c.id, 'attributes', 'a1');
    expect(cls(c.id).properties.attributes.map((m) => m.id)).toEqual(['a1', added, 'a2']);
    const last = addUmlMember(c.id, 'methods', null);
    expect(cls(c.id).properties.methods.map((m) => m.id)).toEqual(['m1', last]);
    heightMatches(c.id);
    deleteUmlMember(c.id, added);
    expect(texts(c.id, 'attributes')).toEqual(['a1', 'a2']);
    heightMatches(c.id);
    undo();
    expect(cls(c.id).properties.attributes).toHaveLength(3);
  });

  it('refuses to add past the limit or after an unknown member', () => {
    const c = makeClass();
    expect(addUmlMember(c.id, 'attributes', 'nope')).toBe('');
    useCanvasStore.getState().update({
      [c.id]: {
        properties: {
          attributes: Array.from({ length: UML_CLASS_MAX_MEMBERS }, (_, i) => member(`x${i}`)),
        },
      },
    });
    expect(addUmlMember(c.id, 'attributes', null)).toBe('');
  });

  it('updates the text and static flag and moves within the compartment', () => {
    const c = makeClass();
    updateUmlMember(c.id, 'a2', { text: '+ id: UUID', static: true });
    expect(cls(c.id).properties.attributes[1]).toEqual({
      id: 'a2',
      text: '+ id: UUID',
      static: true,
    });
    moveUmlMember(c.id, 'a2', -1);
    expect(texts(c.id, 'attributes')).toEqual(['+ id: UUID', 'a1']);
    moveUmlMember(c.id, 'a2', -1);
    expect(texts(c.id, 'attributes')).toEqual(['+ id: UUID', 'a1']);
    undo();
    expect(texts(c.id, 'attributes')).toEqual(['a1', '+ id: UUID']);
  });

  it('changes the font size with the height', () => {
    const c = makeClass();
    const before = cls(c.id).height;
    setUmlClassFontSize(c.id, 28);
    expect(cls(c.id).height).toBeCloseTo(before * 2);
  });

  it('does nothing on a read-only board', () => {
    const c = makeClass();
    useCanvasStore.getState().start({ boardId: BOARD, userId: USER, canEdit: false }, [c]);
    renameUmlClass(c.id, 'Nope');
    expect(addUmlMember(c.id, 'methods', null)).toBe('');
    expect(cls(c.id).properties.name).toBe('ClassName');
  });
});

describe('UML class keyboard and hit testing', () => {
  it('Tab and Shift+Tab walk the name, attributes and methods', () => {
    const c = makeClass();
    expect(nextUmlClassTarget(c, 'name', 'Tab')).toEqual({ memberId: 'a1' });
    expect(nextUmlClassTarget(c, { memberId: 'a2' }, 'Tab')).toEqual({ memberId: 'm1' });
    expect(nextUmlClassTarget(c, { memberId: 'm1' }, 'Tab')).toBeNull();
    expect(nextUmlClassTarget(c, { memberId: 'm1' }, 'ShiftTab')).toEqual({ memberId: 'a2' });
    expect(nextUmlClassTarget(c, { memberId: 'a1' }, 'ShiftTab')).toBe('name');
    expect(nextUmlClassTarget(c, 'name', 'ShiftTab')).toBeNull();
  });

  it('goes to the previous member of the compartment after deleting', () => {
    const c = makeClass();
    expect(targetAfterDeleting(c, 'a2')).toEqual({ memberId: 'a1' });
    expect(targetAfterDeleting(c, 'm1')).toBe('name');
  });

  it('finds the name, members and empty compartments under a point', () => {
    const created = addElement('UML_CLASS', { x: 0, y: 0, width: 240, height: 50 });
    const empty = cls(created!.id);
    expect(umlClassPartAt(empty, { x: 50, y: 10 })).toBe('name');
    expect(umlClassPartAt(empty, { x: 50, y: 33 })).toEqual({ section: 'attributes' });
    const c = makeClass();
    const rect = umlClassTargetRect(c, { memberId: 'a2' })!;
    expect(umlClassPartAt(c, { x: rect.x + 5, y: rect.y + rect.height / 2 })).toEqual({
      memberId: 'a2',
    });
    expect(umlClassTargetRect(c, { insertInto: 'methods', after: null })).toBeNull();
  });

  it('double click edits the line under the pointer, or inserts into an empty compartment', () => {
    const c = makeClass();
    const rect = umlClassTargetRect(c, { memberId: 'm1' })!;
    activateElement(c.id, { x: rect.x + 5, y: rect.y + 2 });
    expect(useToolStore.getState().interaction).toEqual({
      mode: 'EDITING_UML_CLASS',
      elementId: c.id,
      target: { memberId: 'm1' },
    });
    const created = addElement('UML_CLASS', { x: 500, y: 0, width: 240, height: 50 })!;
    // Clicking another element blurs the open editor first, which closes it.
    useToolStore.getState().setInteraction({ mode: 'IDLE' });
    activateElement(created.id, { x: 550, y: 33 });
    expect(useToolStore.getState().interaction).toMatchObject({
      target: { insertInto: 'attributes', after: null },
    });
  });
});
