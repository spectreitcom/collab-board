import {
  type Board,
  BoardDescriptionSchema,
  BoardNameSchema,
  SelectableBoardVisibilitySchema,
  type BoardVisibility,
} from '@board/contracts';
import { ApiError } from '@board/api-client';
import { Button } from '@board/ui/components/button';
import { Label } from '@board/ui/components/label';
import { Select } from '@board/ui/components/select';
import { useForm } from '@tanstack/react-form';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { Archive, ArchiveRestore, Copy, PanelsTopLeft, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { z } from 'zod';

import { FormError, FormField } from '~/features/auth/components/form-field';
import { apiErrorMessage } from '~/lib/api-errors';
import { boardsApi } from '~/services/api-client';

import { boardKeys } from '../queries';
import { VISIBILITY_OPTIONS, VISIBILITY_SUMMARY } from '../visibility';
import { BoardSharing } from './board-sharing';
import { FavoriteButton } from './favorite-button';

/** Form shape: every field present; the API still validates `UpdateBoardRequest`. */
const BoardSettingsFormSchema = z.object({
  name: BoardNameSchema,
  description: BoardDescriptionSchema,
  visibility: SelectableBoardVisibilitySchema,
  expectedVersion: z.number().int().positive(),
});

const ROLE_LABEL = {
  OWNER: 'Owner',
  EDITOR: 'Editor',
  COMMENTER: 'Commenter',
  VIEWER: 'Viewer',
} as const;

export function BoardDetails({ board }: { board: Board }) {
  return (
    <div className="grid gap-6">
      <header className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted-foreground">
            <Link
              to="/workspaces/$workspaceId"
              params={{ workspaceId: board.workspaceId }}
              className="hover:underline"
            >
              {board.workspaceName}
            </Link>
          </p>
          <h1 className="truncate text-2xl font-semibold tracking-tight">{board.name}</h1>
          <p className="text-sm text-muted-foreground">
            {ROLE_LABEL[board.role]} · {VISIBILITY_SUMMARY[board.visibility]}
            {board.status === 'ARCHIVED' ? ' · Archived (read-only)' : null}
          </p>
        </div>
        <Button asChild size="sm">
          <Link to="/boards/$boardId" params={{ boardId: board.id }}>
            <PanelsTopLeft aria-hidden />
            Open board
          </Link>
        </Button>
        <FavoriteButton board={board} />
        <BoardActions board={board} />
      </header>

      {board.permissions.canManage && board.status === 'ACTIVE' ? (
        <BoardSettingsForm key={board.id} board={board} />
      ) : board.description ? (
        <p className="text-sm whitespace-pre-line">{board.description}</p>
      ) : null}
      <BoardSharing board={board} />
    </div>
  );
}

function BoardActions({ board }: { board: Board }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: boardKeys.all });
  const onError = (e: unknown) => setError(apiErrorMessage(e));

  const archive = useMutation({
    mutationFn: () => boardsApi.archive(board.id),
    onSuccess: refresh,
    onError,
  });
  const restore = useMutation({
    mutationFn: () => boardsApi.restore(board.id),
    onSuccess: refresh,
    onError,
  });
  const duplicate = useMutation({
    mutationFn: () => boardsApi.duplicate(board.id),
    onSuccess: async (copy) => {
      await refresh();
      await navigate({ to: '/boards/$boardId', params: { boardId: copy.id } });
    },
    onError,
  });
  const remove = useMutation({
    mutationFn: () => boardsApi.remove(board.id),
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: boardKeys.detail(board.id) });
      await refresh();
      await navigate({
        to: '/workspaces/$workspaceId',
        params: { workspaceId: board.workspaceId },
      });
    },
    onError,
  });

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant="outline"
        size="sm"
        onClick={() => duplicate.mutate()}
        disabled={duplicate.isPending}
      >
        <Copy aria-hidden />
        Duplicate
      </Button>
      {board.permissions.canManage ? (
        board.status === 'ARCHIVED' ? (
          <Button
            variant="outline"
            size="sm"
            onClick={() => restore.mutate()}
            disabled={restore.isPending}
          >
            <ArchiveRestore aria-hidden />
            Restore
          </Button>
        ) : (
          <Button
            variant="outline"
            size="sm"
            onClick={() => archive.mutate()}
            disabled={archive.isPending}
          >
            <Archive aria-hidden />
            Archive
          </Button>
        )
      ) : null}
      {board.permissions.canDelete ? (
        <Button
          variant="outline"
          size="sm"
          className="text-destructive"
          disabled={remove.isPending}
          onClick={() => {
            if (window.confirm(`Delete “${board.name}”? This cannot be undone.`)) remove.mutate();
          }}
        >
          <Trash2 aria-hidden />
          Delete
        </Button>
      ) : null}
      {error ? (
        <p role="alert" className="w-full text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function formValues(board: Board) {
  return {
    name: board.name,
    description: board.description,
    visibility: board.visibility,
    expectedVersion: board.version,
  };
}

interface FormStatus {
  error: string | null;
  saved: boolean;
  conflict: boolean;
}

/**
 * Keeps the version the edit started from, so concurrent changes surface as a conflict instead of silently
 * replacing the user's unsaved input when fresh data arrives.
 */
function BoardSettingsForm({ board }: { board: Board }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<FormStatus>({ error: null, saved: false, conflict: false });

  const form = useForm({
    defaultValues: formValues(board),
    validators: { onSubmit: BoardSettingsFormSchema },
    onSubmit: async ({ value, formApi }) => {
      setStatus({ error: null, saved: false, conflict: false });
      try {
        const updated = await boardsApi.update(board.id, value);
        queryClient.setQueryData(boardKeys.detail(board.id), updated);
        formApi.reset(formValues(updated));
        await queryClient.invalidateQueries({ queryKey: boardKeys.all });
        setStatus({ error: null, saved: true, conflict: false });
      } catch (e) {
        const conflict = e instanceof ApiError && e.code === 'VERSION_CONFLICT';
        if (conflict) await queryClient.invalidateQueries({ queryKey: boardKeys.detail(board.id) });
        setStatus({ error: apiErrorMessage(e), saved: false, conflict });
      }
    },
  });

  return (
    <section className="grid max-w-xl gap-3">
      <h2 className="text-lg font-semibold">Board details</h2>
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
        {status.conflict ? (
          <Button
            type="button"
            variant="outline"
            className="justify-self-start"
            onClick={() => {
              form.reset(formValues(board));
              setStatus({ error: null, saved: false, conflict: false });
            }}
          >
            Discard my changes and load latest
          </Button>
        ) : null}
        <form.Field name="name">
          {(field) => (
            <FormField
              id="board-name"
              label="Name"
              value={field.state.value}
              onValueChange={field.handleChange}
              onBlur={field.handleBlur}
              errors={field.state.meta.errors}
            />
          )}
        </form.Field>
        <form.Field name="description">
          {(field) => (
            <div className="grid gap-2">
              <Label htmlFor="board-description">Description</Label>
              <textarea
                id="board-description"
                rows={3}
                className="rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                value={field.state.value}
                onChange={(event) => field.handleChange(event.target.value)}
              />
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
        <div className="flex items-center gap-3">
          <form.Subscribe selector={(state) => state.isSubmitting}>
            {(isSubmitting) => (
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? 'Saving…' : 'Save changes'}
              </Button>
            )}
          </form.Subscribe>
          {status.saved ? (
            <span role="status" className="text-sm text-muted-foreground">
              Saved.
            </span>
          ) : null}
        </div>
      </form>
    </section>
  );
}
