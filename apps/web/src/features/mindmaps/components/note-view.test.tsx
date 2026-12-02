import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { NoteView } from './note-view';

afterEach(cleanup);

describe('NoteView', () => {
  it('renders script tags as text and creates no script element', () => {
    const { container } = render(<NoteView markdown="<script>alert(1)</script>" />);
    expect(container.querySelector('script')).toBeNull();
    expect(container.textContent).toContain('alert(1)');
  });

  it('does not render javascript: hrefs', () => {
    const { container } = render(<NoteView markdown="[x](javascript:alert(1))" />);
    const href = container.querySelector('a')?.getAttribute('href') ?? '';
    expect(href).not.toContain('javascript:');
  });

  it('renders bold as <strong>', () => {
    const { container } = render(<NoteView markdown="**bold**" />);
    expect(container.querySelector('strong')?.textContent).toBe('bold');
  });

  it('opens safe links in a new tab with noopener', () => {
    const { container } = render(
      <NoteView markdown="[a](https://example.com) [m](mailto:a@b.c)" />,
    );
    const links = container.querySelectorAll('a');
    expect(links).toHaveLength(2);
    for (const link of links) {
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    }
  });
});
