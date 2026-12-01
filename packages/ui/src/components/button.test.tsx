import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { Button } from './button.js';

afterEach(cleanup);

describe('Button', () => {
  it('renders a button with variant classes', () => {
    render(<Button variant="outline">Save</Button>);
    const button = screen.getByRole('button', { name: 'Save' });
    expect(button.tagName).toBe('BUTTON');
    expect(button.className).toContain('border');
  });

  it('lets caller classes override conflicting utilities', () => {
    render(<Button className="h-12">Tall</Button>);
    const classes = screen.getByRole('button').className.split(' ');
    expect(classes).toContain('h-12');
    expect(classes).not.toContain('h-9');
  });

  it('renders the child element when asChild is set', () => {
    render(
      <Button asChild>
        <a href="/boards">Boards</a>
      </Button>,
    );
    const link = screen.getByRole('link', { name: 'Boards' });
    expect(link.getAttribute('href')).toBe('/boards');
    expect(link.dataset.slot).toBe('button');
  });
});
