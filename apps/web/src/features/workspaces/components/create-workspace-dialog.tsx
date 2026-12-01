import { CreateWorkspaceRequestSchema } from '@board/contracts';
import { Button } from '@board/ui/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@board/ui/components/dialog';
import { useForm } from '@tanstack/react-form';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { type ReactNode, useState } from 'react';

import { FormError, FormField } from '~/features/auth/components/form-field';
import { apiErrorMessage } from '~/lib/api-errors';
import { workspacesApi } from '~/services/api-client';

import { workspaceKeys } from '../queries';

export function CreateWorkspaceDialog({ trigger }: { trigger?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const form = useForm({
    defaultValues: { name: '' },
    validators: { onSubmit: CreateWorkspaceRequestSchema },
    onSubmit: async ({ value }) => {
      setError(null);
      try {
        const workspace = await workspacesApi.create(value.name);
        await queryClient.invalidateQueries({ queryKey: workspaceKeys.all });
        setOpen(false);
        await navigate({ to: '/workspaces/$workspaceId', params: { workspaceId: workspace.id } });
      } catch (e) {
        setError(apiErrorMessage(e));
      }
    },
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) form.reset();
      }}
    >
      <DialogTrigger asChild>
        {trigger ?? (
          <Button variant="outline">
            <Plus aria-hidden />
            New workspace
          </Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New workspace</DialogTitle>
          <DialogDescription>
            A shared space for a team and its boards. You will be the owner.
          </DialogDescription>
        </DialogHeader>
        <form
          method="post"
          noValidate
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void form.handleSubmit();
          }}
        >
          <FormError message={error} />
          <form.Field name="name">
            {(field) => (
              <FormField
                id="workspace-name"
                label="Name"
                autoFocus
                value={field.state.value}
                onValueChange={field.handleChange}
                onBlur={field.handleBlur}
                errors={field.state.meta.errors}
              />
            )}
          </form.Field>
          <DialogFooter>
            <form.Subscribe selector={(state) => state.isSubmitting}>
              {(isSubmitting) => (
                <Button type="submit" disabled={isSubmitting}>
                  {isSubmitting ? 'Creating…' : 'Create workspace'}
                </Button>
              )}
            </form.Subscribe>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
