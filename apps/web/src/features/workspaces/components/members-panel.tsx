import {
  type AssignableWorkspaceRole,
  InviteWorkspaceMemberRequestSchema,
  type Workspace,
  type WorkspaceMember,
} from '@board/contracts';
import { Button } from '@board/ui/components/button';
import { Label } from '@board/ui/components/label';
import { Select } from '@board/ui/components/select';
import { useForm } from '@tanstack/react-form';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, UserMinus } from 'lucide-react';
import { useState } from 'react';

import { FormError, FormField } from '~/features/auth/components/form-field';
import { apiErrorMessage } from '~/lib/api-errors';
import { workspacesApi } from '~/services/api-client';

import { workspaceInvitationsQuery, workspaceKeys, workspaceMembersQuery } from '../queries';

const ROLE_LABEL = { OWNER: 'Owner', ADMIN: 'Admin', MEMBER: 'Member', GUEST: 'Guest' } as const;
const isManager = (role: Workspace['role']) => role === 'OWNER' || role === 'ADMIN';

/** Mirrors the domain rules for the UI; the API remains authoritative. */
function canManage(me: Workspace['role'], target: WorkspaceMember): boolean {
  if (target.role === 'OWNER' || !isManager(me)) return false;
  return me === 'OWNER' || target.role !== 'ADMIN';
}

export function MembersPanel({
  workspace,
  currentUserId,
}: {
  workspace: Workspace;
  currentUserId: string;
}) {
  const queryClient = useQueryClient();
  const members = useQuery(workspaceMembersQuery(workspace.id));
  const [error, setError] = useState<string | null>(null);
  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: workspaceKeys.detail(workspace.id) });

  const changeRole = useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: AssignableWorkspaceRole }) =>
      workspacesApi.changeRole(workspace.id, userId, role),
    onError: (e) => setError(apiErrorMessage(e)),
    onSettled: invalidate,
  });
  const remove = useMutation({
    mutationFn: (userId: string) => workspacesApi.removeMember(workspace.id, userId),
    onError: (e) => setError(apiErrorMessage(e)),
    onSettled: invalidate,
  });

  return (
    <div className="grid gap-8">
      {isManager(workspace.role) ? <InviteForm workspace={workspace} /> : null}
      <section className="grid gap-3">
        <h2 className="text-lg font-semibold">Members</h2>
        <FormError message={error} />
        {members.isPending ? (
          <p className="text-sm text-muted-foreground">Loading members…</p>
        ) : members.isError ? (
          <p className="text-sm text-destructive">{apiErrorMessage(members.error)}</p>
        ) : (
          <ul className="divide-y rounded-lg border" aria-label="Workspace members">
            {members.data.items.map((member) => (
              <li key={member.userId} className="flex flex-wrap items-center gap-3 p-3">
                <span
                  className="grid size-8 place-items-center rounded-full bg-muted text-sm font-medium"
                  aria-hidden
                >
                  {member.displayName.slice(0, 1).toUpperCase()}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">
                    {member.displayName}
                    {member.userId === currentUserId ? (
                      <span className="text-muted-foreground"> (you)</span>
                    ) : null}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">{member.email}</p>
                </div>
                {canManage(workspace.role, member) ? (
                  <>
                    <Select
                      aria-label={`Role of ${member.displayName}`}
                      value={member.role}
                      className="h-8 w-28"
                      onChange={(event) =>
                        changeRole.mutate({
                          userId: member.userId,
                          role: event.target.value as AssignableWorkspaceRole,
                        })
                      }
                    >
                      {workspace.role === 'OWNER' ? <option value="ADMIN">Admin</option> : null}
                      <option value="MEMBER">Member</option>
                      <option value="GUEST">Guest</option>
                    </Select>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove ${member.displayName}`}
                      onClick={() => remove.mutate(member.userId)}
                    >
                      <UserMinus aria-hidden />
                    </Button>
                  </>
                ) : (
                  <span className="text-sm text-muted-foreground">{ROLE_LABEL[member.role]}</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      {isManager(workspace.role) ? <PendingInvitations workspaceId={workspace.id} /> : null}
    </div>
  );
}

function InviteForm({ workspace }: { workspace: Workspace }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const form = useForm({
    defaultValues: { email: '', role: 'MEMBER' as AssignableWorkspaceRole },
    validators: { onSubmit: InviteWorkspaceMemberRequestSchema },
    onSubmit: async ({ value, formApi }) => {
      setError(null);
      setCopied(false);
      try {
        const { token } = await workspacesApi.invite(workspace.id, value);
        setLink(`${window.location.origin}/invitations/${token}`);
        formApi.reset();
        await queryClient.invalidateQueries({ queryKey: workspaceKeys.invitations(workspace.id) });
      } catch (e) {
        setError(apiErrorMessage(e));
      }
    },
  });

  return (
    <section className="grid gap-3">
      <h2 className="text-lg font-semibold">Invite people</h2>
      <form
        method="post"
        noValidate
        className="grid gap-3 sm:grid-cols-[1fr_9rem_auto] sm:items-end"
        onSubmit={(event) => {
          event.preventDefault();
          void form.handleSubmit();
        }}
      >
        <form.Field name="email">
          {(field) => (
            <FormField
              id="invite-email"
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
              <Label htmlFor="invite-role">Role</Label>
              <Select
                id="invite-role"
                value={field.state.value}
                onChange={(event) =>
                  field.handleChange(event.target.value as AssignableWorkspaceRole)
                }
              >
                {workspace.role === 'OWNER' ? <option value="ADMIN">Admin</option> : null}
                <option value="MEMBER">Member</option>
                <option value="GUEST">Guest</option>
              </Select>
            </div>
          )}
        </form.Field>
        <form.Subscribe selector={(state) => state.isSubmitting}>
          {(isSubmitting) => (
            <Button type="submit" disabled={isSubmitting} className="self-start sm:mt-[1.375rem]">
              {isSubmitting ? 'Inviting…' : 'Create invite link'}
            </Button>
          )}
        </form.Subscribe>
      </form>
      <FormError message={error} />
      {link ? (
        <div className="grid gap-2 rounded-lg border bg-muted/40 p-3" role="status">
          <p className="text-sm">
            Share this link with the invitee. It works once, for their email address only, and
            expires in 7 days.
          </p>
          <div className="flex gap-2">
            <input
              readOnly
              aria-label="Invitation link"
              value={link}
              className="h-9 min-w-0 flex-1 rounded-md border bg-background px-3 font-mono text-xs"
              onFocus={(event) => event.target.select()}
            />
            <Button
              variant="outline"
              onClick={() => void navigator.clipboard.writeText(link).then(() => setCopied(true))}
            >
              <Copy aria-hidden />
              {copied ? 'Copied' : 'Copy'}
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

function PendingInvitations({ workspaceId }: { workspaceId: string }) {
  const queryClient = useQueryClient();
  const invitations = useQuery(workspaceInvitationsQuery(workspaceId));
  const revoke = useMutation({
    mutationFn: (id: string) => workspacesApi.revokeInvitation(workspaceId, id),
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: workspaceKeys.invitations(workspaceId) }),
  });
  if (!invitations.data || invitations.data.items.length === 0) return null;

  return (
    <section className="grid gap-3">
      <h2 className="text-lg font-semibold">Pending invitations</h2>
      <ul className="divide-y rounded-lg border" aria-label="Pending invitations">
        {invitations.data.items.map((invitation) => (
          <li key={invitation.id} className="flex items-center gap-3 p-3 text-sm">
            <span className="min-w-0 flex-1 truncate">{invitation.email}</span>
            <span className="text-muted-foreground">{ROLE_LABEL[invitation.role]}</span>
            <Button variant="ghost" size="sm" onClick={() => revoke.mutate(invitation.id)}>
              Revoke
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
