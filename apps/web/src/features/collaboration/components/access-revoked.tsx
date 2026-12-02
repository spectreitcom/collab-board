import { Link } from '@tanstack/react-router';

import { usePresenceStore } from '../stores/presence-store';

/** Shown when access to the board is revoked during the session (`board:access:revoked`). */
export function AccessRevokedNotice() {
  const revoked = usePresenceStore((s) => s.revoked);
  if (!revoked) return null;
  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-background/80 backdrop-blur-sm">
      <div
        role="alertdialog"
        aria-labelledby="revoked-title"
        className="max-w-sm rounded-lg border bg-background p-6 text-center shadow-lg"
      >
        <h2 id="revoked-title" className="text-base font-semibold">
          You no longer have access to this board
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Its owner changed who can see it. Unsaved changes could not be kept.
        </p>
        <Link
          to="/dashboard"
          className="mt-4 inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm text-primary-foreground"
        >
          Back to the dashboard
        </Link>
      </div>
    </div>
  );
}
