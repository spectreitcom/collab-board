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
});
