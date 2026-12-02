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

  it.each([
    '[x](javascript:alert(1))',
    '[x](//evil.com)',
    '[x](\\\\evil.com)',
    '[x](/relative/path)',
    '[x](&#106;avascript:alert(1))',
    '[x](data:text/html,hi)',
    '[x](vbscript:msgbox(1))',
  ])('renders %j as an anchor without href', (markdown) => {
    const { container } = render(<NoteView markdown={markdown} />);
    const anchor = container.querySelector('a');
    expect(anchor).not.toBeNull();
    expect(anchor?.hasAttribute('href')).toBe(false);
  });

  it('never produces a link with a javascript: href from an obfuscated scheme', () => {
    const { container } = render(<NoteView markdown={'[x](JaVa\tScRiPt:alert(1))'} />);
    expect(container.querySelector('a[href]')).toBeNull();
  });

  it('renders images as links, never as <img>', () => {
    const { container } = render(<NoteView markdown="![pic](https://example.com/p.png)" />);
    expect(container.querySelector('img')).toBeNull();
    const anchor = container.querySelector('a');
    expect(anchor?.getAttribute('href')).toBe('https://example.com/p.png');
    expect(anchor?.textContent).toBe('pic');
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
