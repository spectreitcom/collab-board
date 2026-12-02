import { usePresenceStore } from '../stores/presence-store';

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return (
    (parts[0]?.[0] ?? '?') + (parts.length > 1 ? (parts.at(-1)?.[0] ?? '') : '')
  ).toUpperCase();
}

const CONNECTION_LABEL = {
  connecting: 'Connecting…',
  live: 'Live',
  reconnecting: 'Reconnecting…',
  offline: 'Offline',
} as const;

/** Who else is on the board (one avatar per user, spec 26) and the state of the live connection. */
export function PresenceBar({ selfUserId }: { selfUserId: string }) {
  const connection = usePresenceStore((s) => s.connection);
  const collaborators = usePresenceStore((s) => s.collaborators);
  const users = new Map<string, { name: string; color: string }>();
  for (const c of Object.values(collaborators)) {
    if (c.userId !== selfUserId && !users.has(c.userId))
      users.set(c.userId, { name: c.displayName, color: c.color });
  }
  const others = [...users.values()];
  return (
    <div className="flex items-center gap-2">
      <ul aria-label="People on this board" className="flex -space-x-1.5">
        {others.slice(0, 5).map((user) => (
          <li
            key={user.name + user.color}
            title={user.name}
            aria-label={user.name}
            className="flex size-7 items-center justify-center rounded-full border-2 border-background text-[11px] font-semibold text-white"
            style={{ backgroundColor: user.color }}
          >
            {initials(user.name)}
          </li>
        ))}
        {others.length > 5 ? (
          <li className="flex size-7 items-center justify-center rounded-full border-2 border-background bg-muted text-[11px]">
            +{others.length - 5}
          </li>
        ) : null}
      </ul>
      <span
        data-testid="connection-status"
        data-state={connection}
        className="flex items-center gap-1 text-xs text-muted-foreground"
      >
        <span
          aria-hidden
          className={`size-2 rounded-full ${
            connection === 'live'
              ? 'bg-green-500'
              : connection === 'offline'
                ? 'bg-slate-400'
                : 'animate-pulse bg-amber-500'
          }`}
        />
        {CONNECTION_LABEL[connection]}
      </span>
    </div>
  );
}
