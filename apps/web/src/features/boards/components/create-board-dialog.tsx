import {
  type BoardKind,
  BoardKindSchema,
  BoardNameSchema,
  type BoardVisibility,
  SelectableBoardVisibilitySchema,
} from '@board/contracts';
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
import { Label } from '@board/ui/components/label';
import { Select } from '@board/ui/components/select';
import { useForm } from '@tanstack/react-form';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { z } from 'zod';

import { FormError, FormField } from '~/features/auth/components/form-field';
import { apiErrorMessage } from '~/lib/api-errors';
import { boardsApi } from '~/services/api-client';

import { boardKeys } from '../queries';
import { VISIBILITY_OPTIONS } from '../visibility';

const CreateBoardFormSchema = z.object({
  name: BoardNameSchema,
  visibility: SelectableBoardVisibilitySchema,
  kind: BoardKindSchema,
});

const KIND_OPTIONS: readonly { value: BoardKind; label: string }[] = [
  { value: 'WHITEBOARD', label: 'Whiteboard' },
  { value: 'MIND_MAP', label: 'Mind map' },
];

export function CreateBoardDialog({ workspaceId }: { workspaceId: string }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const form = useForm({
    defaultValues: {
      name: '',
      visibility: 'WORKSPACE' as BoardVisibility,
      kind: 'WHITEBOARD' as BoardKind,
    },
    validators: { onSubmit: CreateBoardFormSchema },
    onSubmit: async ({ value }) => {
      setError(null);
      try {
        const board = await boardsApi.create(workspaceId, value);
        await queryClient.invalidateQueries({ queryKey: boardKeys.all });
        setOpen(false);
        await navigate({ to: '/boards/$boardId', params: { boardId: board.id } });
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
        if (!next) {
          form.reset();
          setError(null);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button>
          <Plus aria-hidden />
          New board
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New board</DialogTitle>
          <DialogDescription>
            Start with a blank whiteboard or mind map. You can rename it anytime.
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
                id="board-name"
                label="Name"
                autoFocus
                value={field.state.value}
                onValueChange={field.handleChange}
                onBlur={field.handleBlur}
                errors={field.state.meta.errors}
              />
            )}
          </form.Field>
          <form.Field name="kind">
            {(field) => (
              <div className="grid gap-2">
                <Label htmlFor="board-kind">Type</Label>
                <Select
                  id="board-kind"
                  value={field.state.value}
                  onChange={(event) => field.handleChange(event.target.value as BoardKind)}
                >
                  {KIND_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </Select>
              </div>
            )}
          </form.Field>
          <form.Field name="visibility">
            {(field) => (
              <div className="grid gap-2">
                <Label htmlFor="board-visibility">Who can see it</Label>
                <Select
                  id="board-visibility"
                  value={field.state.value}
                  onChange={(event) => field.handleChange(event.target.value as BoardVisibility)}
                >
                  {VISIBILITY_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </Select>
              </div>
            )}
          </form.Field>
          <DialogFooter>
            <form.Subscribe selector={(state) => state.isSubmitting}>
              {(isSubmitting) => (
                <Button type="submit" disabled={isSubmitting}>
                  {isSubmitting ? 'Creating…' : 'Create board'}
                </Button>
              )}
            </form.Subscribe>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
