import { RenameWorkspaceRequestSchema, type Workspace } from '@board/contracts';
import { Button } from '@board/ui/components/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@board/ui/components/card';
import { Input } from '@board/ui/components/input';
import { Label } from '@board/ui/components/label';
import { Select } from '@board/ui/components/select';
import { useForm } from '@tanstack/react-form';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';

import { FormError, FormField } from '~/features/auth/components/form-field';
import { boardKeys } from '~/features/boards/queries';
import { apiErrorMessage } from '~/lib/api-errors';
import { workspacesApi } from '~/services/api-client';

import { workspaceKeys, workspaceMembersQuery } from '../queries';

export function WorkspaceSettings({
  workspace,
  currentUserId,
}: {
  workspace: Workspace;
  currentUserId: string;
}) {
  const isOwner = workspace.role === 'OWNER';
  const isManager = isOwner || workspace.role === 'ADMIN';
  return (
    <div className="grid gap-6">
      {isManager ? <RenameCard workspace={workspace} /> : null}
      {isOwner ? <TransferCard workspace={workspace} currentUserId={currentUserId} /> : null}
      {isOwner ? (
        <DeleteCard workspace={workspace} />
      ) : (
        <LeaveCard workspace={workspace} currentUserId={currentUserId} />
      )}
    </div>
  );
}

function RenameCard({ workspace }: { workspace: Workspace }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<{ error: string | null; saved: boolean }>({
    error: null,
    saved: false,
  });
  const form = useForm({
    defaultValues: { name: workspace.name },
    validators: { onSubmit: RenameWorkspaceRequestSchema },
    onSubmit: async ({ value }) => {
      try {
        await workspacesApi.rename(workspace.id, value.name);
        await queryClient.invalidateQueries({ queryKey: workspaceKeys.all });
        await queryClient.invalidateQueries({ queryKey: boardKeys.all });
        setStatus({ error: null, saved: true });
      } catch (e) {
        setStatus({ error: apiErrorMessage(e), saved: false });
      }
    },
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Workspace name</CardTitle>
      </CardHeader>
      <CardContent>
        <form
          method="post"
          noValidate
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void form.handleSubmit();
          }}
        >
          <FormError message={status.error} />
          <form.Field name="name">
            {(field) => (
              <FormField
                id="workspace-name"
                label="Name"
                value={field.state.value}
                onValueChange={field.handleChange}
                onBlur={field.handleBlur}
                errors={field.state.meta.errors}
              />
            )}
          </form.Field>
          <div className="flex items-center gap-3">
            <Button type="submit">Save</Button>
            {status.saved ? (
              <span role="status" className="text-sm text-muted-foreground">
                Saved.
              </span>
            ) : null}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function TransferCard({
  workspace,
  currentUserId,
}: {
  workspace: Workspace;
  currentUserId: string;
}) {
  const queryClient = useQueryClient();
  const members = useQuery(workspaceMembersQuery(workspace.id));
  const candidates = (members.data?.items ?? []).filter(
    (m) => m.userId !== currentUserId && m.role !== 'GUEST',
  );
  const [target, setTarget] = useState('');
  const transfer = useMutation({
    mutationFn: () => workspacesApi.transferOwnership(workspace.id, target),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: workspaceKeys.all }),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Transfer ownership</CardTitle>
        <CardDescription>
          The new owner gets full control. You will stay on as an admin.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        <FormError message={transfer.isError ? apiErrorMessage(transfer.error) : null} />
        {candidates.length === 0 ? (
          <p className="text-sm text-muted-foreground">Invite a member or admin first.</p>
        ) : (
          <div className="flex flex-wrap items-end gap-3">
            <div className="grid min-w-56 flex-1 gap-2">
              <Label htmlFor="new-owner">New owner</Label>
              <Select
                id="new-owner"
                value={target}
                onChange={(event) => setTarget(event.target.value)}
              >
                <option value="">Choose a member…</option>
                {candidates.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.displayName} ({m.email})
                  </option>
                ))}
              </Select>
            </div>
            <Button
              variant="outline"
              disabled={!target || transfer.isPending}
              onClick={() => transfer.mutate()}
            >
              Transfer
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function DeleteCard({ workspace }: { workspace: Workspace }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [confirmation, setConfirmation] = useState('');
  const remove = useMutation({
    mutationFn: () => workspacesApi.remove(workspace.id),
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: workspaceKeys.detail(workspace.id) });
      await queryClient.invalidateQueries({ queryKey: workspaceKeys.all });
      await queryClient.invalidateQueries({ queryKey: boardKeys.all });
      await navigate({ to: '/dashboard' });
    },
  });

  return (
    <Card className="border-destructive/40">
      <CardHeader>
        <CardTitle>Delete workspace</CardTitle>
        <CardDescription>
          All of its boards are deleted and every member loses access. This cannot be undone.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        <FormError message={remove.isError ? apiErrorMessage(remove.error) : null} />
        <div className="grid gap-2">
          <Label htmlFor="delete-confirmation">
            Type <span className="font-mono">{workspace.name}</span> to confirm
          </Label>
          <Input
            id="delete-confirmation"
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
          />
        </div>
        <Button
          variant="destructive"
          className="justify-self-start"
          disabled={confirmation !== workspace.name || remove.isPending}
          onClick={() => remove.mutate()}
        >
          Delete workspace
        </Button>
      </CardContent>
    </Card>
  );
}

function LeaveCard({ workspace, currentUserId }: { workspace: Workspace; currentUserId: string }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const leave = useMutation({
    mutationFn: () => workspacesApi.removeMember(workspace.id, currentUserId),
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: workspaceKeys.detail(workspace.id) });
      await queryClient.invalidateQueries({ queryKey: workspaceKeys.all });
      await queryClient.invalidateQueries({ queryKey: boardKeys.all });
      await navigate({ to: '/dashboard' });
    },
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Leave workspace</CardTitle>
        <CardDescription>
          You will lose access to its boards until someone invites you again.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        <FormError message={leave.isError ? apiErrorMessage(leave.error) : null} />
        <Button
          variant="outline"
          className="justify-self-start"
          disabled={leave.isPending}
          onClick={() => leave.mutate()}
        >
          Leave workspace
        </Button>
      </CardContent>
    </Card>
  );
}
