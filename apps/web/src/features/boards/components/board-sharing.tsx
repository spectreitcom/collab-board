import type { Board, GrantableBoardRole } from '@board/contracts';
import { Button } from '@board/ui/components/button';
import { Label } from '@board/ui/components/label';
import { Select } from '@board/ui/components/select';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { UserMinus } from 'lucide-react';
import { useId, useState } from 'react';

import { FormError } from '~/features/auth/components/form-field';
import { workspaceMembersQuery } from '~/features/workspaces/queries';
import { apiErrorMessage } from '~/lib/api-errors';
import { boardsApi } from '~/services/api-client';

import { boardKeys, boardPermissionsQuery } from '../queries';
import { BoardInvitations } from './board-invitations';
import { BoardShareLinks } from './board-share-links';
import { GRANTABLE_ROLES, ROLE_LABEL } from './roles';

const GRANTABLE = GRANTABLE_ROLES;

/**
 * Board sharing (spec 12): who has access beyond the workspace defaults. Managers (board owner, workspace
 * owners/admins) give members and guests of the workspace a role on this board, change or remove it.
 */
export function BoardSharing({ board }: { board: Board }) {
  const id = useId();
  const queryClient = useQueryClient();
  const access = useQuery(boardPermissionsQuery(board.id));
  const canManage = board.permissions.canManage;
  const members = useQuery({ ...workspaceMembersQuery(board.workspaceId), enabled: canManage });
  const [userId, setUserId] = useState('');
  const [role, setRole] = useState<GrantableBoardRole>('EDITOR');
  const [error, setError] = useState<string | null>(null);

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: boardKeys.detail(board.id) });
  };
  const onError = (e: unknown) => setError(apiErrorMessage(e));
  const grant = useMutation({
    mutationFn: () => boardsApi.grantPermission(board.id, { userId, role }),
    onSuccess: async () => {
      setUserId('');
      setError(null);
      await refresh();
    },
    onError,
  });
  const change = useMutation({
    mutationFn: (input: { userId: string; role: GrantableBoardRole }) =>
      boardsApi.changePermission(board.id, input.userId, { role: input.role }),
    onSuccess: refresh,
    onError,
  });
  const revoke = useMutation({
    mutationFn: (target: string) => boardsApi.revokePermission(board.id, target),
    onSuccess: refresh,
    onError,
  });

  const listed = new Set(access.data?.items.map((e) => e.userId) ?? []);
  const candidates = (members.data?.items ?? []).filter((m) => !listed.has(m.userId));
  const editable = canManage && board.status === 'ACTIVE';

  return (
    <section className="grid max-w-xl gap-3" aria-labelledby={`${id}-title`}>
      <div>
        <h2 id={`${id}-title`} className="text-lg font-semibold">
          Sharing
        </h2>
        <p className="text-sm text-muted-foreground">
          {board.visibility === 'PRIVATE'
            ? 'Only the people listed here can open this board.'
            : board.visibility === 'SHARED_LINK'
              ? 'Workspace members and people who open a share link can view this board. Give people a role to let them edit or comment.'
              : 'Workspace members can view this board. Give people a role to let them edit or comment.'}
        </p>
      </div>
      <FormError message={error} />
      {access.isPending ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : access.isError ? (
        <p className="text-sm text-destructive">{apiErrorMessage(access.error)}</p>
      ) : (
        <ul className="divide-y rounded-lg border" aria-label="People with access">
          {access.data.items.map((entry) => (
            <li key={entry.userId} className="flex flex-wrap items-center gap-3 p-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{entry.displayName}</p>
                <p className="truncate text-xs text-muted-foreground">{entry.email}</p>
              </div>
              {editable && entry.source === 'EXPLICIT' ? (
                <>
                  <Select
                    aria-label={`Board role of ${entry.displayName}`}
                    value={entry.role}
                    className="h-8 w-32"
                    onChange={(event) =>
                      change.mutate({
                        userId: entry.userId,
                        role: event.target.value as GrantableBoardRole,
                      })
                    }
                  >
                    {GRANTABLE.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABEL[r]}
                      </option>
                    ))}
                  </Select>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove access of ${entry.displayName}`}
                    onClick={() => revoke.mutate(entry.userId)}
                  >
                    <UserMinus aria-hidden />
                  </Button>
                </>
              ) : (
                <span className="text-sm text-muted-foreground">{ROLE_LABEL[entry.role]}</span>
              )}
            </li>
          ))}
        </ul>
      )}
      {editable ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (userId) grant.mutate();
          }}
        >
          <div className="grid min-w-48 flex-1 gap-1.5">
            <Label htmlFor={`${id}-person`}>Person</Label>
            <Select
              id={`${id}-person`}
              value={userId}
              onChange={(event) => setUserId(event.target.value)}
              disabled={candidates.length === 0}
            >
              <option value="">
                {candidates.length === 0
                  ? 'Everyone already has a role'
                  : 'Choose a workspace member'}
              </option>
              {candidates.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.displayName} ({m.email})
                </option>
              ))}
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-role`}>Board role</Label>
            <Select
              id={`${id}-role`}
              className="w-32"
              value={role}
              onChange={(event) => setRole(event.target.value as GrantableBoardRole)}
            >
              {GRANTABLE.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABEL[r]}
                </option>
              ))}
            </Select>
          </div>
          <Button type="submit" disabled={!userId || grant.isPending}>
            Give access
          </Button>
        </form>
      ) : null}
      {editable ? (
        <>
          <BoardInvitations board={board} />
          <BoardShareLinks board={board} />
        </>
      ) : null}
    </section>
  );
}
