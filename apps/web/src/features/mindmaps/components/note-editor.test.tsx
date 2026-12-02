import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { NoteEditor } from './note-editor';

afterEach(cleanup);

describe('NoteEditor', () => {
  it('commits changed text on blur and on Mod+Enter, not when unchanged', () => {
    const onCommit = vi.fn();
    render(<NoteEditor value="a" onCommit={onCommit} />);
    const field = screen.getByLabelText('Note');
    fireEvent.blur(field);
    expect(onCommit).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: 'ab' } });
    fireEvent.blur(field);
    expect(onCommit).toHaveBeenCalledWith('ab');
    fireEvent.change(field, { target: { value: 'abc' } });
    fireEvent.keyDown(field, { key: 'Enter', ctrlKey: true });
    expect(onCommit).toHaveBeenLastCalledWith('abc');
  });

  it('does not commit when read-only and shows a preview', () => {
    const onCommit = vi.fn();
    render(<NoteEditor value="**hi**" onCommit={onCommit} readOnly />);
    fireEvent.blur(screen.getByLabelText('Note'));
    expect(onCommit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('tab', { name: 'Preview' }));
    expect(screen.getByText('hi').tagName).toBe('STRONG');
  });

  it('commits the draft when switching to Preview', () => {
    const onCommit = vi.fn();
    render(<NoteEditor value="" onCommit={onCommit} />);
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: '# hi' } });
    fireEvent.click(screen.getByRole('tab', { name: 'Preview' }));
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith('# hi');
  });

  it('shows a remote change when the field holds no unsaved draft', () => {
    const { rerender } = render(<NoteEditor value="a" onCommit={vi.fn()} />);
    rerender(<NoteEditor value="remote" onCommit={vi.fn()} />);
    expect(screen.getByLabelText<HTMLTextAreaElement>('Note').value).toBe('remote');
    expect(screen.queryByText('This note was changed elsewhere.')).toBeNull();
  });

  it('keeps an unsaved draft when the note changes elsewhere, with a hint', () => {
    const onCommit = vi.fn();
    const { rerender } = render(<NoteEditor value="a" onCommit={onCommit} />);
    const field = screen.getByLabelText<HTMLTextAreaElement>('Note');
    fireEvent.change(field, { target: { value: 'my draft' } });
    rerender(<NoteEditor value="remote" onCommit={onCommit} />);
    expect(field.value).toBe('my draft');
    expect(screen.getByText('This note was changed elsewhere.')).toBeTruthy();

    fireEvent.blur(field);
    expect(onCommit).toHaveBeenCalledWith('my draft');
    rerender(<NoteEditor value="my draft" onCommit={onCommit} />);
    expect(screen.queryByText('This note was changed elsewhere.')).toBeNull();
    // Later remote changes show again.
    rerender(<NoteEditor value="newer" onCommit={onCommit} />);
    expect(field.value).toBe('newer');
  });
});
