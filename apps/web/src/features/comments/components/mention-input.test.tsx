import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ mentionable: vi.fn() }));
vi.mock('~/services/api-client', () => ({ commentsApi: { mentionable: api.mentionable } }));

import { MentionInput } from './mention-input';

const BOARD = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const ANA = '11111111-1111-4111-8111-111111111111';
const BOB = '22222222-2222-4222-8222-222222222222';

const onSubmit = vi.fn();
const onCancel = vi.fn();
const onChange = vi.fn<(value: string) => void>();
const latest = () => onChange.mock.lastCall?.[0];

function Harness({ initial = '' }: { initial?: string }) {
  const [value, setValue] = useState(initial);
  return (
    <MentionInput
      boardId={BOARD}
      value={value}
      onChange={(next) => {
        onChange(next);
        setValue(next);
      }}
      onSubmit={onSubmit}
      onCancel={onCancel}
      aria-label="Comment"
      mentions={[{ id: BOB, displayName: 'Bob' }]}
    />
  );
}

function renderInput(initial?: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <Harness initial={initial} />
    </QueryClientProvider>,
  );
  return screen.getByRole<HTMLTextAreaElement>('combobox', { name: 'Comment' });
}

beforeEach(() => {
  vi.clearAllMocks();
  api.mentionable.mockResolvedValue({
    items: [
      { id: ANA, displayName: 'Ana Lee', email: 'ana@example.com' },
      { id: BOB, displayName: 'Bob', email: 'bob@example.com' },
    ],
  });
});
afterEach(cleanup);

describe('MentionInput', () => {
  it('shows known mentions as names', () => {
    expect(renderInput(`hi <@${BOB}>`).value).toBe('hi @Bob');
  });

  it('autocompletes @ with arrow keys and Enter, storing the token', async () => {
    const input = renderInput();
    fireEvent.change(input, { target: { value: 'ping @a' } });
    expect(await screen.findByRole('option', { name: /Ana Lee/ })).toBeTruthy();
    expect(api.mentionable).toHaveBeenCalledWith(BOARD, 'a');
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(screen.getByRole('option', { name: /Bob/ }).getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(latest()).toBe(`ping <@${ANA}> `);
    expect(input.value).toBe('ping @Ana Lee ');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('Escape closes the list first, then cancels', async () => {
    const input = renderInput();
    fireEvent.change(input, { target: { value: '@' } });
    await screen.findByRole('listbox');
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onCancel).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('Enter submits and Shift+Enter does not', () => {
    const input = renderInput('hello');
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('deleting into a mention removes it as a whole', () => {
    const input = renderInput(`hi <@${BOB}>`);
    fireEvent.change(input, { target: { value: 'hi @Bo' } });
    expect(latest()).toBe('hi ');
  });
});
