import { type ErrorComponentProps, useRouter } from '@tanstack/react-router';
import { Button } from '@board/ui/components/button';

/** Route-level error fallback. Never shows raw error details to the user in production. */
export function RouteErrorBoundary({ error, reset }: ErrorComponentProps) {
  const router = useRouter();

  return (
    <section
      role="alert"
      className="mx-auto flex max-w-md flex-1 flex-col items-center justify-center gap-4 px-4 text-center"
    >
      <h1 className="text-2xl font-semibold tracking-tight">Something went wrong</h1>
      <p className="text-muted-foreground">
        {import.meta.env.DEV && error instanceof Error
          ? error.message
          : 'An unexpected error occurred. Please try again.'}
      </p>
      <Button
        onClick={() => {
          reset();
          void router.invalidate();
        }}
      >
        Try again
      </Button>
    </section>
  );
}
