import {
  type Board,
  CreateBoardInvitationRequestSchema,
  type GrantableBoardRole,
} from '@board/contracts';
import { Button } from '@board/ui/components/button';
import { Label } from '@board/ui/components/label';
import { Select } from '@board/ui/components/select';
import { useForm } from '@tanstack/react-form';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useState } from 'react';

import { FormError, FormField } from '~/features/auth/components/form-field';
import { apiErrorMessage } from '~/lib/api-errors';
import { boardsApi } from '~/services/api-client';

import { boardInvitationsQuery } from '../queries';
import { CopyableLink } from './copyable-link';
import { GRANTABLE_ROLES, ROLE_LABEL } from './roles';

const expiresFormat = new Intl.DateTimeFormat('en', { dateStyle: 'medium' });

/**
 * Invite by e-mail (spec 12 BoardInvitation): the addressee accepts through the link (shown once) or from their
 * in-app notification; people outside the workspace join it as guests.
 */
export function BoardInvitations({ board }: { board: Board }) {
  const queryClient = useQueryClient();
  const pending = useQuery(boardInvitationsQuery(board.id));
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: boardInvitationsQuery(board.id).queryKey });

  const form = useForm({
    defaultValues: { email: '', role: 'EDITOR' as GrantableBoardRole },
    validators: { onSubmit: CreateBoardInvitationRequestSchema },
    onSubmit: async ({ value, formApi }) => {
      setError(null);
      try {
        const { token } = await boardsApi.invite(board.id, value);
        setLink(`${window.location.origin}/board-invitations/${token}`);
        formApi.reset();
        await refresh();
      } catch (e) {
        setError(apiErrorMessage(e));
      }
    },
  });
  const revoke = useMutation({
    mutationFn: (id: string) => boardsApi.revokeInvitation(board.id, id),
    onSettled: refresh,
  });

  return (
    <section className="grid gap-3" aria-labelledby="board-invite-title">
      <h3 id="board-invite-title" className="font-medium">
        Invite by email
      </h3>
      <form
        method="post"
        noValidate
        className="grid gap-3 sm:grid-cols-[1fr_8rem_auto] sm:items-end"
        onSubmit={(event) => {
          event.preventDefault();
          void form.handleSubmit();
        }}
      >
        <form.Field name="email">
          {(field) => (
            <FormField
              id="board-invite-email"
              label="Email"
              type="email"
              value={field.state.value}
              onValueChange={field.handleChange}
              onBlur={field.handleBlur}
              errors={field.state.meta.errors}
            />
          )}
        </form.Field>
        <form.Field name="role">
          {(field) => (
            <div className="grid gap-2 self-start">
              <Label htmlFor="board-invite-role">Invitation role</Label>
              <Select
                id="board-invite-role"
                value={field.state.value}
                onChange={(event) => field.handleChange(event.target.value as GrantableBoardRole)}
              >
                {GRANTABLE_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABEL[r]}
                  </option>
                ))}
              </Select>
            </div>
          )}
        </form.Field>
        <form.Subscribe selector={(state) => state.isSubmitting}>
          {(isSubmitting) => (
            <Button type="submit" disabled={isSubmitting} className="self-start sm:mt-[1.375rem]">
              {isSubmitting ? 'Inviting…' : 'Invite'}
            </Button>
          )}
        </form.Subscribe>
      </form>
      <FormError message={error} />
      {link ? (
        <CopyableLink link={link} label="Board invitation link">
          Share this link with the invitee (registered users also see the invitation in their
          notifications). It works once, for their email address only, and expires in 7 days.
        </CopyableLink>
      ) : null}
      {pending.data && pending.data.items.length > 0 ? (
        <ul className="divide-y rounded-lg border" aria-label="Pending board invitations">
          {pending.data.items.map((invitation) => (
            <li key={invitation.id} className="flex items-center gap-3 p-3 text-sm">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{invitation.email}</p>
                <p className="text-xs text-muted-foreground">
                  {ROLE_LABEL[invitation.role]} · expires{' '}
                  {expiresFormat.format(new Date(invitation.expiresAt))}
                </p>
              </div>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Revoke invitation for ${invitation.email}`}
                onClick={() => revoke.mutate(invitation.id)}
              >
                <X aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
