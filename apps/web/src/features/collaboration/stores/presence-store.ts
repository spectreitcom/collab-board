import type { Presence } from '@board/contracts';
import { create } from 'zustand';

export interface Collaborator extends Presence {
  /** World coordinates of the pointer, or null when it is not over the canvas. */
  cursor: { x: number; y: number } | null;
}

/** `live`: joined the board room; `connecting` / `reconnecting`: waiting for the server; `offline`: gave up for now. */
export type ConnectionState = 'connecting' | 'live' | 'reconnecting' | 'offline';

interface PresenceState {
  connection: ConnectionState;
  /** This editor's connection id (its own entry is not shown as a collaborator). */
  selfConnectionId: string | null;
  /** Other connections on the board by connection id. */
  collaborators: Record<string, Collaborator>;
  /** Access to the board was revoked during the session. */
  revoked: boolean;
  setConnection: (connection: ConnectionState) => void;
  joined: (selfConnectionId: string, presence: readonly Presence[]) => void;
  upsert: (presence: Presence) => void;
  remove: (connectionId: string) => void;
  moveCursor: (connectionId: string, cursor: { x: number; y: number } | null) => void;
  select: (connectionId: string, elementIds: string[]) => void;
  setRevoked: () => void;
  reset: () => void;
}

const INITIAL = {
  connection: 'connecting' as ConnectionState,
  selfConnectionId: null,
  collaborators: {},
  revoked: false,
};

/** Transient collaboration state (spec 22: Zustand for interactive editor state). */
export const usePresenceStore = create<PresenceState>()((set) => ({
  ...INITIAL,
  setConnection: (connection) =>
    set((state) => ({
      connection,
      ...(connection === 'live' ? {} : { collaborators: {}, selfConnectionId: null }),
      ...(state.revoked ? { connection: 'offline' as const } : {}),
    })),
  joined: (selfConnectionId, presence) =>
    set({
      selfConnectionId,
      collaborators: Object.fromEntries(
        presence
          .filter((p) => p.connectionId !== selfConnectionId)
          .map((p) => [p.connectionId, { ...p, cursor: null }]),
      ),
    }),
  upsert: (presence) =>
    set((state) =>
      presence.connectionId === state.selfConnectionId
        ? state
        : {
            collaborators: {
              ...state.collaborators,
              [presence.connectionId]: {
                ...presence,
                cursor: state.collaborators[presence.connectionId]?.cursor ?? null,
              },
            },
          },
    ),
  remove: (connectionId) =>
    set((state) => {
      if (!state.collaborators[connectionId]) return state;
      const { [connectionId]: _removed, ...rest } = state.collaborators;
      return { collaborators: rest };
    }),
  moveCursor: (connectionId, cursor) =>
    set((state) => {
      const collaborator = state.collaborators[connectionId];
      if (!collaborator) return state;
      return {
        collaborators: { ...state.collaborators, [connectionId]: { ...collaborator, cursor } },
      };
    }),
  select: (connectionId, elementIds) =>
    set((state) => {
      const collaborator = state.collaborators[connectionId];
      if (!collaborator) return state;
      return {
        collaborators: {
          ...state.collaborators,
          [connectionId]: { ...collaborator, selection: elementIds },
        },
      };
    }),
  setRevoked: () => set({ revoked: true, connection: 'offline', collaborators: {} }),
  reset: () => set(INITIAL),
}));
