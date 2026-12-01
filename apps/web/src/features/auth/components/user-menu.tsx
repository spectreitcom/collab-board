import type { UserProfile } from '@board/contracts';
import { Button } from '@board/ui/components/button';
import { Link } from '@tanstack/react-router';
import { LogOut, Settings } from 'lucide-react';

import { useSignOut } from '../hooks';

export function UserMenu({ user }: { user: UserProfile | null }) {
  const signOut = useSignOut();

  if (!user) {
    return (
      <nav className="flex items-center gap-2">
        <Button asChild variant="ghost" size="sm">
          <Link to="/login">Sign in</Link>
        </Button>
        <Button asChild size="sm">
          <Link to="/register">Create account</Link>
        </Button>
      </nav>
    );
  }

  return (
    <nav className="flex items-center gap-1">
      <Button asChild variant="ghost" size="sm">
        <Link to="/dashboard">Dashboard</Link>
      </Button>
      <Button asChild variant="ghost" size="sm" aria-label="Settings">
        <Link to="/settings/profile">
          <Settings aria-hidden />
          <span className="hidden sm:inline">{user.displayName}</span>
        </Link>
      </Button>
      <Button variant="ghost" size="sm" onClick={() => void signOut()}>
        <LogOut aria-hidden />
        Sign out
      </Button>
    </nav>
  );
}
