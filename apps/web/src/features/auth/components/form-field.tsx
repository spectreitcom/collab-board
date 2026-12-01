import { Input } from '@board/ui/components/input';
import { Label } from '@board/ui/components/label';
import type { ComponentProps } from 'react';

interface FormFieldProps extends Omit<ComponentProps<typeof Input>, 'onChange' | 'value'> {
  id: string;
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  /** Validation issues from TanStack Form (Standard Schema issues or strings). */
  errors?: readonly unknown[];
  hint?: string;
}

function messageOf(error: unknown): string | null {
  if (typeof error === 'string') return error;
  if (
    error &&
    typeof error === 'object' &&
    'message' in error &&
    typeof error.message === 'string'
  ) {
    return error.message;
  }
  return null;
}

export function FormField({
  id,
  label,
  value,
  onValueChange,
  errors = [],
  hint,
  ...input
}: FormFieldProps) {
  const message = errors.map(messageOf).find(Boolean) ?? null;
  const describedBy = message ? `${id}-error` : hint ? `${id}-hint` : undefined;

  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        value={value}
        onChange={(event) => onValueChange(event.target.value)}
        aria-invalid={message ? true : undefined}
        aria-describedby={describedBy}
        {...input}
      />
      {message ? (
        <p id={`${id}-error`} className="text-sm text-destructive">
          {message}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-sm text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p
      role="alert"
      className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
    >
      {message}
    </p>
  );
}
