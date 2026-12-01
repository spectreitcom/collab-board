import { ChangePasswordRequestSchema, PASSWORD_MIN_LENGTH } from '@board/contracts';
import { Button } from '@board/ui/components/button';
import { useForm } from '@tanstack/react-form';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { usersApi } from '~/services/api-client';

import { authErrorMessage } from '../errors';
import { userSessionsQueryOptions } from '../queries';
import { FormError, FormField } from './form-field';

export function ChangePasswordForm() {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<{ error: string | null; saved: boolean }>({
    error: null,
    saved: false,
  });

  const form = useForm({
    defaultValues: { currentPassword: '', newPassword: '' },
    validators: { onSubmit: ChangePasswordRequestSchema },
    onSubmit: async ({ value, formApi }) => {
      setStatus({ error: null, saved: false });
      try {
        await usersApi.changePassword(value);
        formApi.reset();
        await queryClient.invalidateQueries({ queryKey: userSessionsQueryOptions.queryKey });
        setStatus({ error: null, saved: true });
      } catch (error) {
        setStatus({ error: authErrorMessage(error), saved: false });
      }
    },
  });

  return (
    <form
      // POST even if submitted before hydration, so credentials never end up in the URL.
      method="post"
      noValidate
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit();
      }}
    >
      <FormError message={status.error} />
      <form.Field name="currentPassword">
        {(field) => (
          <FormField
            id="currentPassword"
            label="Current password"
            type="password"
            autoComplete="current-password"
            value={field.state.value}
            onValueChange={field.handleChange}
            onBlur={field.handleBlur}
            errors={field.state.meta.errors}
          />
        )}
      </form.Field>
      <form.Field name="newPassword">
        {(field) => (
          <FormField
            id="newPassword"
            label="New password"
            type="password"
            autoComplete="new-password"
            hint={`At least ${PASSWORD_MIN_LENGTH} characters. Other devices will be signed out.`}
            value={field.state.value}
            onValueChange={field.handleChange}
            onBlur={field.handleBlur}
            errors={field.state.meta.errors}
          />
        )}
      </form.Field>
      <div className="flex items-center gap-3">
        <form.Subscribe selector={(state) => state.isSubmitting}>
          {(isSubmitting) => (
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Updating…' : 'Change password'}
            </Button>
          )}
        </form.Subscribe>
        {status.saved ? (
          <span role="status" className="text-sm text-muted-foreground">
            Password changed.
          </span>
        ) : null}
      </div>
    </form>
  );
}
