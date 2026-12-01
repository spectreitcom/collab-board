import { LoginRequestSchema } from '@board/contracts';
import { Button } from '@board/ui/components/button';
import { useForm } from '@tanstack/react-form';
import { useState } from 'react';

import { authApi } from '~/services/api-client';

import { authErrorMessage } from '../errors';
import { useCompleteSignIn } from '../hooks';
import { FormError, FormField } from './form-field';

export function LoginForm({ redirect }: { redirect?: string }) {
  const completeSignIn = useCompleteSignIn();
  const [serverError, setServerError] = useState<string | null>(null);

  const form = useForm({
    defaultValues: { email: '', password: '' },
    validators: { onSubmit: LoginRequestSchema },
    onSubmit: async ({ value }) => {
      setServerError(null);
      try {
        const { user } = await authApi.login(value);
        await completeSignIn(user, redirect);
      } catch (error) {
        setServerError(authErrorMessage(error));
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
      <FormError message={serverError} />
      <form.Field name="email">
        {(field) => (
          <FormField
            id="email"
            label="Email"
            type="email"
            autoComplete="email"
            value={field.state.value}
            onValueChange={field.handleChange}
            onBlur={field.handleBlur}
            errors={field.state.meta.errors}
          />
        )}
      </form.Field>
      <form.Field name="password">
        {(field) => (
          <FormField
            id="password"
            label="Password"
            type="password"
            autoComplete="current-password"
            value={field.state.value}
            onValueChange={field.handleChange}
            onBlur={field.handleBlur}
            errors={field.state.meta.errors}
          />
        )}
      </form.Field>
      <form.Subscribe selector={(state) => state.isSubmitting}>
        {(isSubmitting) => (
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? 'Signing in…' : 'Sign in'}
          </Button>
        )}
      </form.Subscribe>
    </form>
  );
}
