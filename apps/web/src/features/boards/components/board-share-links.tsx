import type { Board, GrantableBoardRole } from '@board/contracts';
import { Button } from '@board/ui/components/button';
import { Label } from '@board/ui/components/label';
import { Select } from '@board/ui/components/select';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link2Off } from 'lucide-react';
import { useState } from 'react';

import { FormError } from '~/features/auth/components/form-field';
import { apiErrorMessage } from '~/lib/api-errors';
import { boardsApi } from '~/services/api-client';

import { boardKeys, boardShareLinksQuery } from '../queries';
import { CopyableLink } from './copyable-link';
import { GRANTABLE_ROLES, ROLE_LABEL } from './roles';

const EXPIRY_OPTIONS = [
  { value: '', label: 'Never expires' },
  { value: '1', label: '1 day' },
  { value: '7', label: '7 days' },
  { value: '30', label: '30 days' },
];
const dateFormat = new Intl.DateTimeFormat('en', { dateStyle: 'medium' });

/**
 * Share links (spec 12 ShareLink, ADR-018): signed-in people who open an active link get its role (never ownership)
 * and join the workspace as guests. Links work only while the board's visibility is "anyone with a link".
 */
export function BoardShareLinks({ board }: { board: Board }) {
  const queryClient = useQueryClient();
  const links = useQuery(boardShareLinksQuery(board.id));
  const [role, setRole] = useState<GrantableBoardRole>('VIEWER');
  const [expiry, setExpiry] = useState('');
  const [created, setCreated] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const enabled = board.visibility === 'SHARED_LINK';
  const onError = (e: unknown) => setError(apiErrorMessage(e));

  const refreshLinks = () =>
    queryClient.invalidateQueries({ queryKey: boardShareLinksQuery(board.id).queryKey });
  const create = useMutation({
    mutationFn: () =>
      boardsApi.createShareLink(board.id, {
        role,
        expiresInDays: expiry ? Number(expiry) : null,
      }),
    onSuccess: async ({ token }) => {
      setError(null);
      setCreated(`${window.location.origin}/share/${token}`);
      await refreshLinks();
    },
    onError,
  });
  const revoke = useMutation({
    mutationFn: (linkId: string) => boardsApi.revokeShareLink(board.id, linkId),
    onSettled: refreshLinks,
  });
  const enable = useMutation({
    mutationFn: () =>
      boardsApi.update(board.id, { visibility: 'SHARED_LINK', expectedVersion: board.version }),
    onSuccess: (updated) => {
      queryClient.setQueryData(boardKeys.detail(board.id), updated);
      setError(null);
    },
    onError,
  });

  return (
    <section className="grid gap-3" aria-labelledby="board-links-title">
      <h3 id="board-links-title" className="font-medium">
        Share links
      </h3>
      {enabled ? (
        <p className="text-sm text-muted-foreground">
          Anyone signed in who opens an active link gets its role on this board.
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed p-3 text-sm">
          <p className="min-w-0 flex-1 text-muted-foreground">
            Links work only when the board is shared with anyone who has a link.
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => enable.mutate()}
            disabled={enable.isPending}
          >
            Turn on link sharing
          </Button>
        </div>
      )}
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          create.mutate();
        }}
      >
        <div className="grid gap-1.5">
          <Label htmlFor="share-link-role">Link role</Label>
          <Select
            id="share-link-role"
            className="w-32"
            value={role}
            onChange={(event) => setRole(event.target.value as GrantableBoardRole)}
          >
            {GRANTABLE_ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </Select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="share-link-expiry">Expires</Label>
          <Select
            id="share-link-expiry"
            className="w-36"
            value={expiry}
            onChange={(event) => setExpiry(event.target.value)}
          >
            {EXPIRY_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </div>
        <Button type="submit" disabled={create.isPending}>
          Create link
        </Button>
      </form>
      <FormError message={error} />
      {created ? (
        <CopyableLink link={created} label="Share link">
          Copy the link now — it is shown only once.
        </CopyableLink>
      ) : null}
      {links.data && links.data.items.length > 0 ? (
        <ul className="divide-y rounded-lg border" aria-label="Active share links">
          {links.data.items.map((link) => (
            <li key={link.id} className="flex items-center gap-3 p-3 text-sm">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{ROLE_LABEL[link.role]} link</p>
                <p className="text-xs text-muted-foreground">
                  Created {dateFormat.format(new Date(link.createdAt))} ·{' '}
                  {link.expiresAt
                    ? `expires ${dateFormat.format(new Date(link.expiresAt))}`
                    : 'never expires'}
                </p>
              </div>
              <Button
                variant="ghost"
                size="sm"
                aria-label={`Revoke ${ROLE_LABEL[link.role]} link`}
                onClick={() => revoke.mutate(link.id)}
              >
                <Link2Off aria-hidden />
                Revoke
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
