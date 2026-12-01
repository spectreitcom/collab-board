import { Button } from '@board/ui/components/button';
import { createFileRoute, Link, redirect } from '@tanstack/react-router';

import { ApiStatus } from '~/components/common/api-status';

export const Route = createFileRoute('/')({
  beforeLoad: ({ context }) => {
    if (context.user) throw redirect({ to: '/dashboard' });
  },
  component: HomePage,
});

function HomePage() {
  return (
    <section className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center gap-6 px-4 py-16">
      <ApiStatus />
      <h1 className="max-w-2xl text-4xl font-semibold tracking-tight sm:text-5xl">
        Think together on an infinite canvas.
      </h1>
      <p className="max-w-xl text-lg text-muted-foreground">
        Board is a collaborative whiteboard for sketching ideas, mapping systems and planning work
        in real time.
      </p>
      <div className="flex gap-3">
        <Button asChild size="lg">
          <Link to="/register">Get started</Link>
        </Button>
        <Button asChild size="lg" variant="outline">
          <Link to="/login">Sign in</Link>
        </Button>
      </div>
    </section>
  );
}
