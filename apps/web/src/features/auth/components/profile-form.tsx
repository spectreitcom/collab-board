import { type UserProfile, UpdateProfileRequestSchema } from '@board/contracts';
import { Button } from '@board/ui/components/button';
import { useForm } from '@tanstack/react-form';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useState } from 'react';

import { usersApi } from '~/services/api-client';

import { authErrorMessage } from '../errors';
import { sessionQueryKey } from '../queries';
import { FormError, FormField } from './form-field';

export function ProfileForm({ user }: { user: UserProfile }) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const [status, setStatus] = useState<{ error: string | null; saved: boolean }>({
    error: null,
    saved: false,
  });

  const form = useForm({
    defaultValues: { displayName: user.displayName },
    validators: { onSubmit: UpdateProfileRequestSchema },
    onSubmit: async ({ value }) => {
      setStatus({ error: null, saved: false });
      try {
        const updated = await usersApi.updateProfile(value);
        queryClient.setQueryData(sessionQueryKey, updated);
        await router.invalidate();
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
      <FormField
        id="profile-email"
        label="Email"
        value={user.email}
        onValueChange={() => undefined}
        disabled
      />
      <form.Field name="displayName">
        {(field) => (
          <FormField
            id="displayName"
            label="Name"
            autoComplete="name"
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
              {isSubmitting ? 'Saving…' : 'Save profile'}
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
  );
}
