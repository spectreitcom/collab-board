# Notifications (Phase 8.2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stored in-app notifications for invitations and board permission changes, created from outbox events and
pushed live to a user's tabs over a dedicated Socket.IO namespace, with a bell in the web app.

**Architecture:**

- A new NestJS module `notifications` follows the usual layout (domain / application / infrastructure /
  presentation).
- Outbox consumers write rows idempotently, using the `(source_event_id, user_id)` unique index, and push after
  commit through the `USER_CHANNEL` port.
- `USER_CHANNEL` is now implemented by a `/notifications` gateway in the same module. The board gateway no longer
  joins user rooms.
- The web app opens one notifications socket in the signed-in shell and keeps TanStack Query caches in sync from
  socket events.

**Tech Stack:** NestJS 12 + `@nestjs/cqrs`, Prisma 7, Socket.IO, Zod (`@board/contracts`), TanStack Start / Query,
Radix UI, Jest (API), Vitest (web/packages), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-07-notifications-design.md`. Product spec sections 17, 20, 28.

## Global Constraints

- Node ≥ 24.15, pnpm 10.22, TypeScript 6.0.x. Pin exact versions of any new dependency after checking peers.
- The domain layer has no NestJS, Prisma or Socket.IO imports. Writes go through commands and reads through queries.
  Handlers are testable without Nest.
- Modules talk through ports in `src/shared/application/module-ports.ts` (`USER_DIRECTORY`, `WORKSPACE_DIRECTORY`,
  `BOARD_DIRECTORY`, `USER_CHANNEL`), never through another module's repositories.
- Reuse the existing contracts in `packages/contracts/src/notifications/index.ts` (`NotificationSchema`,
  `NotificationListQuerySchema`, `NotificationListSchema`, `UnreadNotificationsCountSchema`,
  `NotificationCreatedSchema`, `NotificationsChangedSchema`). Also reuse `ServerEvent.notificationCreated`
  (`notification:created`) and `ServerEvent.notificationsChanged` (`notifications:changed`).
- The Prisma model `Notification` and migration `20261202120429_notifications` already exist. No schema change is
  needed.
- Push only after commit: `TransactionManager.afterCommit`.
- No invitation token in any notification. Only the invited address's account gets an invitation notification.
- UI copy in English. Plan and progress notes in Polish. Technical docs in English.
- Work on branch `feat/notifications` from `main`.

## Review Focus

1. **Re-inviting an address.** The recipient must end up with one unread invitation notification, not two. Test in
   Task 4.
2. **Board invitation accepted by a guest.** Accepting a board invitation raises `workspaces.member-joined` without
   `invitationId`, and that must not mark a pending _workspace_ invitation notification as read. Test in Task 4.
3. **Outbox redelivery.** The same event handled twice creates one row and pushes at most what one creation pushes.
   Test in Task 4.
4. **Another user's notification id.** `PATCH /notifications/:id/read` and `DELETE /notifications/:id` return 404,
   and the row is unchanged. Test in Task 3.
5. **A tab open on a board.** It receives exactly one `notification:created`: the board socket is no longer in
   `user:{id}`. Test in Task 5.

---

### Task 1: Accept a workspace invitation by id; `invitationId` on `member-joined`

**Files:**

- Modify: `apps/api/src/modules/workspaces/domain/workspace.events.ts` (`WorkspaceMemberJoined`)
- Modify: `apps/api/src/modules/workspaces/domain/workspace.ts` (`join(...)`)
- Modify: `apps/api/src/modules/workspaces/application/commands.ts` (`AcceptWorkspaceInvitation*`)
- Modify: `apps/api/src/modules/workspaces/presentation/*.controller.ts` (the controller holding `':token/accept'`)
- Modify: `packages/api-client/src/endpoints.ts` (`createWorkspacesApi`)
- Test: `apps/api/test/workspaces-boards.int-spec.ts`, `apps/api/src/modules/workspaces/domain/*.spec.ts`

**Interfaces:**

- Produces:
  - The payload of `workspaces.member-joined` gains `invitationId: string | null`. It is set only by accepting a
    workspace invitation. `WorkspaceEnrollment` passes `null`.
  - `AcceptWorkspaceInvitationCommand(actorId, { token } | { invitationId })`.
  - `POST /invitations/by-id/:invitationId/accept` → `{ workspaceId }`. The errors are the same as for the token
    route, plus `INVITATION_NOT_FOUND` for an unknown id.
  - `workspacesApi.acceptInvitationById(invitationId: string): Promise<AcceptedWorkspaceInvitation>`.

- [ ] **Step 1: Write failing tests.**
  - Domain spec: `join(..., invitationId)` raises `WorkspaceMemberJoined` whose `invitationId` equals the argument.
  - Int-spec `'accepts a workspace invitation by id (addressee only)'`:
    - The invitee posts `/invitations/by-id/${invitation.id}/accept` and gets 201 with `{ workspaceId }`.
    - Another user gets 403/422 with `INVITATION_EMAIL_MISMATCH`.
    - A second accept is rejected, with the same code as the token route.
- [ ] **Step 2: Run `pnpm --filter @board/api test -- workspace` and `pnpm --filter @board/api test:integration -- workspaces-boards`.**
      Expected: the new tests fail.
- [ ] **Step 3: Implement.**
  - Add a `findById` lookup path to the handler. The repository already has `findById`.
  - Thread `invitationId` through `Workspace.join(userId, role, invitedBy, now, invitationId: string | null = null)`.
  - Add the controller route, the api-client method and an `api-client` unit test for the URL.
- [ ] **Step 4: Re-run both commands.** Expected: PASS.
- [ ] **Step 5: Commit.** Message: `feat(api): accept workspace invitations by id; invitationId on member-joined`.

### Task 2: Notifications domain and application layer

**Files:**

- Create: `apps/api/src/modules/notifications/domain/notification.ts`, `notification.exceptions.ts`,
  `repositories.ts`, `index.ts`, `notification.spec.ts`
- Create: `apps/api/src/modules/notifications/application/commands.ts`, `queries.ts`, `notification-pusher.ts`,
  `index.ts`, `commands.spec.ts`

**Interfaces:**

- Produces (domain):
  - `type NotificationKind = 'WORKSPACE_INVITATION' | 'BOARD_INVITATION' | 'USER_MENTION' | 'COMMENT_REPLY' | 'BOARD_PERMISSION_CHANGED'`.
  - `class Notification`:
    - `static create({ id, userId, type, actor: { id, displayName } | null, data, subjectId, sourceEventId, now })`.
    - `markRead(now)` is idempotent.
    - Getters for all fields.
  - `NotificationNotFoundException`, category NOT_FOUND, reason `NOTIFICATION_NOT_FOUND`.
  - `NOTIFICATION_REPOSITORY` with `NotificationRepository`:
    - `insertIfAbsent(n): Promise<boolean>`: false when `(sourceEventId, userId)` exists.
    - `findOwned(id, userId): Promise<Notification | null>`.
    - `save(n)`, `delete(id)`.
    - `markAllRead(userId, now): Promise<number>`.
    - `markReadBySubject(userId: string | null, subjectId: string, now): Promise<string[]>`: returns the affected
      user ids.
    - `markReadByTarget(userId, type, targetKey: 'workspaceId' | 'boardId', targetId, exceptId, now): Promise<number>`:
      used to supersede invitations.
  - `NOTIFICATION_READ_MODEL` with `NotificationReadModel`:
    - `list(userId, { cursor, limit, unreadOnly }): Promise<NotificationList>`: newest first, cursor = last id.
    - `unreadCount(userId): Promise<number>`.
    - `get(id): Promise<Notification contract>`.
- Produces (application):
  - `CreateNotificationCommand({ userId, type, actor, data, subjectId, sourceEventId })` → `string | null`: the
    created id, or null when it is a duplicate. After commit it pushes `notification:created` with the current unread
    count.
  - `MarkNotificationAsReadCommand(userId, notificationId)`, `MarkAllNotificationsAsReadCommand(userId)` and
    `DeleteNotificationCommand(userId, notificationId)`. After commit each pushes `notifications:changed` with
    `{ unreadCount }`.
  - `GetUserNotificationsQuery(userId, query)` and `GetUnreadNotificationsCountQuery(userId)`.
  - `NotificationPusher` (application service): `created(userId, id)` and `changed(userIds: string[])`. Each
    registers `afterCommit`, then reads through the read model and calls `USER_CHANNEL.emitToUser`.

- [ ] **Step 1: Write failing unit tests**, using in-memory fakes of both ports and a fake `UserChannel`:
  - `notification.spec.ts`: `markRead` sets `readAt` once, and a second call keeps the first time.
  - `commands.spec.ts`:
    - A duplicate `CreateNotification` (same `sourceEventId`, `userId`) returns null and does not push.
    - `MarkNotificationAsRead` for another user's id throws `NotificationNotFoundException`.
    - `MarkAllNotificationsAsRead` pushes `notifications:changed` with `{ unreadCount: 0 }`.
- [ ] **Step 2: Run `pnpm --filter @board/api test -- notifications`.** Expected: FAIL (modules missing).
- [ ] **Step 3: Implement the domain and handlers.** Commands run in `TransactionManager.run`.
- [ ] **Step 4: Re-run.** Expected: PASS.
- [ ] **Step 5: Commit.** Message: `feat(api): notifications domain and commands`.

### Task 3: Persistence, REST and module wiring

**Files:**

- Create: `apps/api/src/modules/notifications/infrastructure/prisma-notification.repository.ts`,
  `prisma-notification.read-model.ts`
- Create: `apps/api/src/modules/notifications/presentation/notifications.controller.ts`
- Create: `apps/api/src/modules/notifications/notifications.module.ts`
- Modify: `apps/api/src/app.module.ts`
- Test: `apps/api/test/notifications.int-spec.ts`

**Interfaces:**

- Consumes: Task 2 ports and commands.
- Produces REST:
  - `GET /notifications?cursor&limit&unreadOnly` → `NotificationList`.
  - `GET /notifications/unread-count` → `{ count }`.
  - `PATCH /notifications/:notificationId/read` → 204.
  - `POST /notifications/read-all` → 204.
  - `DELETE /notifications/:notificationId` → 204.
- Mapping: `read = readAt !== null`. `actor = actorId ? { id: actorId, displayName: actorName ?? 'Someone' } : null`.
- `insertIfAbsent` uses `createMany({ skipDuplicates: true })`, or catches `P2002`, so it joins the outbox
  transaction.

- [ ] **Step 1: Write failing int tests** in `notifications.int-spec.ts`. Seed rows with `t.sql(...)` inserts for two
      users.
  - List: newest first, `nextCursor` pages correctly with `limit=1`, and `unreadOnly=true` filters.
  - The count matches the number of unread rows.
  - Read, read-all and delete change only the caller's rows.
  - Another user's id → 404 `NOTIFICATION_NOT_FOUND` on PATCH and DELETE (Review Focus 4).
- [ ] **Step 2: Run `pnpm --filter @board/api test:integration -- notifications`.** Expected: FAIL.
- [ ] **Step 3: Implement the repository, read model, controller (Swagger tags as in other controllers) and module.**
      Register the module in `AppModule`.
- [ ] **Step 4: Re-run.** Expected: PASS.
- [ ] **Step 5: Commit.** Message: `feat(api): notifications REST endpoints`.

### Task 4: Outbox consumers

**Files:**

- Create: `apps/api/src/modules/notifications/application/consumers/invitation-notifications.ts`,
  `permission-notifications.ts`, `consumers.spec.ts`
- Modify: `apps/api/src/modules/notifications/notifications.module.ts`
- Test: `apps/api/test/notifications.int-spec.ts`

**Interfaces:**

- Consumes:
  - `DeliveredEvent` payloads.
  - `workspaces.member-invited`: `{ invitationId, workspaceId, email, role, actorId }`.
  - `boards.board-invitation-created`: `{ id, boardId, actorId, email, role }`.
  - `boards.board-permission-{granted,changed,revoked}`: `{ boardId, actorId, userId, role, source }`.
  - `boards.board-invitation-accepted`: `{ id, actorId }`.
  - `workspaces.member-joined`: `{ userId, invitationId }` (Task 1).
  - Ports: `USER_DIRECTORY.findByEmail` / `findByIds`, `WORKSPACE_DIRECTORY.describe`, `BOARD_DIRECTORY.describe`.
- Rules (`sourceEventId` = event id):
  - Invitation events:
    - The recipient is `findByEmail(email)`. With no account, nothing is created.
    - Before creating, supersede with `markReadByTarget(recipient, type, target, exceptId = null)`. Push `changed`
      when count > 0 (Review Focus 1).
    - Then `CreateNotification`, with `subjectId = invitation id` and `data` per contract.
  - Permission events:
    - Only `source === 'DIRECT'`, and `actorId !== userId`.
    - `data.role = role` (null for revoked). Skip when `BOARD_DIRECTORY.describe` returns null.
  - Accept events:
    - `board-invitation-accepted` → `markReadBySubject(actorId, id)`.
    - `member-joined` with a non-null `invitationId` → `markReadBySubject(userId, invitationId)`.
    - `member-joined` with a null `invitationId` → nothing (Review Focus 2).
    - Push `changed` to the affected users.
- Each consumer is an `OutboxEventHandler` registered in `onModuleInit`, following `DeleteBoardsOfDeletedWorkspace`.

- [ ] **Step 1: Write failing tests.**
  - `consumers.spec.ts`, with fakes:
    - No account → no command.
    - Self-grant → none.
    - `source: 'INVITATION'` → none.
    - A revoked event creates `role: null`.
    - `member-joined` with `invitationId: null` marks nothing.
  - Int-spec:
    - `'board invitation → notification → accept by id marks it read'`: owner invites B, `t.drainOutbox()`, B's list
      has a `BOARD_INVITATION` with `data.boardName`. B accepts via `/board-invitations/by-id/:id/accept`, drain, the
      item is now `read: true`.
    - `'re-invite leaves one unread invitation'`: invite twice, drain, unread count = 1.
    - `'redelivery does not duplicate'`: reset the processed event with `t.sql("UPDATE outbox_events SET status='PENDING' …")`,
      drain, count unchanged.
    - `'guest join via board invitation keeps workspace invitation unread'`.
    - `'permission change notifies the target, not the actor'`.
- [ ] **Step 2: Run unit and integration tests for notifications.** Expected: FAIL.
- [ ] **Step 3: Implement the consumers.**
- [ ] **Step 4: Re-run.** Expected: PASS.
- [ ] **Step 5: Commit.** Message: `feat(api): create notifications from invitation and permission events`.

### Task 5: `/notifications` Socket.IO namespace

**Files:**

- Create: `apps/api/src/shared/presentation/realtime/socket-auth.ts` (shared handshake middleware, moved out of
  `BoardGateway.afterInit`)
- Create: `apps/api/src/modules/notifications/presentation/notifications.gateway.ts`
- Create: `apps/api/src/modules/notifications/infrastructure/socket-io.user-channel.ts`
- Modify: `apps/api/src/modules/collaboration/presentation/board.gateway.ts` (use the shared middleware, stop
  `socket.join(userRoom(...))`)
- Modify: `apps/api/src/modules/collaboration/infrastructure/socket-io.rooms.ts` (drop `emitToUser` and `userRoom`)
- Modify: `apps/api/src/modules/collaboration/collaboration.module.ts` (stop providing and exporting `USER_CHANNEL`)
- Modify: `packages/contracts/src/realtime/index.ts`: `export const NOTIFICATIONS_NAMESPACE = '/notifications'`
- Test: `apps/api/test/notifications.int-spec.ts`, `apps/api/test/collaboration.int-spec.ts`

**Interfaces:**

- Produces:
  - `createSocketAuthMiddleware(sessions: SessionAuthenticator, users: UserDirectory, logger: Logger): (socket, next) => void`.
    It sets `socket.data.userId`, `sessionId` and `displayName`. Unauthenticated connections get
    `{ code: 'UNAUTHENTICATED' }`, as today.
  - `@WebSocketGateway({ namespace: NOTIFICATIONS_NAMESPACE })` joins `user:{userId}` on connection and accepts no
    client messages.
  - `SocketIoUserChannel implements UserChannel` emits to the namespace's user room. The notifications module
    provides and exports it as `USER_CHANNEL`.

- [ ] **Step 1: Write failing int tests.**
  - `'pushes notification:created to the recipient namespace'`:
    - B connects with `io(url + NOTIFICATIONS_NAMESPACE, { path: REALTIME_PATH, extraHeaders: cookie })`.
    - The owner invites B, then `t.drainOutbox()`.
    - B receives `notification:created`, whose payload parses with `NotificationCreatedSchema`, with
      `unreadCount: 1`.
  - `'a board connection receives no notification events'`: B is also connected to the default namespace and joined
    to a board, and gets 0 `notification:created` events there (Review Focus 5).
  - An unauthenticated connection to the namespace fails with `UNAUTHENTICATED`.
  - In `collaboration.int-spec.ts`, keep all existing tests green.
- [ ] **Step 2: Run `pnpm --filter @board/api test:integration -- notifications collaboration`.** Expected: the new
      tests fail.
- [ ] **Step 3: Implement.** Extract the middleware, add the gateway, move `USER_CHANNEL`, and remove the user room
      from the board gateway.
- [ ] **Step 4: Re-run, then run `pnpm --filter @board/api test`.** Expected: PASS.
- [ ] **Step 5: Commit.** Message: `feat(api): /notifications namespace delivers notifications live`.

### Task 6: Web data layer (API client, socket, query cache)

**Files:**

- Modify: `packages/api-client/src/endpoints.ts`, `index.ts`
- Create: `packages/api-client/src/notifications.test.ts`
- Modify: `apps/web/src/services/api-client.ts` (export `notificationsApi`)
- Create: `apps/web/src/features/notifications/queries.ts`, `realtime.ts`, `cache.ts`, `cache.test.ts`,
  `use-notifications-socket.ts`
- Modify: `apps/web/src/routes/_authenticated.tsx`, or `components/layouts/app-shell.tsx` when a user is present.
  Mount the socket hook client-only.

**Interfaces:**

- Produces:
  - `createNotificationsApi(http)` with:
    - `list(query?: NotificationListQuery): Promise<NotificationList>`.
    - `unreadCount(): Promise<UnreadNotificationsCount>`.
    - `markRead(id)`, `markAllRead()`, `remove(id)`.
  - `notificationKeys = { all: ['notifications'], list: (unreadOnly) => [...], unreadCount: () => [...] }`.
  - `notificationsInfiniteQuery()` (`useInfiniteQuery` options, `getNextPageParam = nextCursor`) and
    `unreadCountQuery()`.
  - `cache.ts`, pure functions over `QueryClient`:
    - `applyCreated(qc, payload: NotificationCreated)`: prepends to the first page when it is absent (dedupe by id)
      and sets the count.
    - `applyChanged(qc, payload: NotificationsChanged)`: sets the count and invalidates lists.
    - `applyLocalRead(qc, id)` and `applyLocalReadAll(qc)` for optimistic updates.
  - `useNotificationsSocket(onCreated?: (n: Notification) => void)`: connects to
    `io(origin + NOTIFICATIONS_NAMESPACE, { path: REALTIME_PATH, withCredentials: true })` once. It invalidates
    `notificationKeys.all` on every (re)connect and disconnects on unmount. It is never created during SSR.

- [ ] **Step 1: Write failing Vitest tests.**
  - `notifications.test.ts`: URLs and methods per endpoint.
  - `cache.test.ts`:
    - `applyCreated` twice with the same id leaves one item.
    - `applyChanged({ unreadCount: 3 })` sets the count to 3.
    - `applyLocalRead` flips `read`.
- [ ] **Step 2: Run `pnpm --filter @board/api-client test` and `pnpm --filter @board/web test -- notifications`.**
      Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Re-run.** Expected: PASS.
- [ ] **Step 5: Commit.** Message: `feat(web): notifications data layer and live socket`.

### Task 7: Bell, list, accept and toast UI

**Files:**

- Modify: `packages/ui/package.json`: add `@radix-ui/react-popover`, pinned to the exact latest version whose peers
  accept React 19 (check with `pnpm view`).
- Create: `packages/ui/src/components/popover.tsx`, exported from the package index
- Create: `apps/web/src/features/notifications/components/notification-bell.tsx`, `notification-item.tsx`,
  `notification-text.ts`, `notification-text.test.ts`, `notification-toasts.tsx`
- Modify: `apps/web/src/components/layouts/app-shell.tsx` (bell next to `UserMenu`). If the board editor route hides
  the shell header, also add it to the editor's top bar.
- Test: `apps/web/e2e/stack/notifications.spec.ts`

**Interfaces:**

- Consumes: Task 6.
- Produces: `notificationText(n: Notification): string`. Exact copy:
  - `WORKSPACE_INVITATION`: `${actor} invited you to the workspace "${workspaceName}" as ${Role}`.
  - `BOARD_INVITATION`: `${actor} invited you to the board "${boardName}" as ${Role}`.
  - `BOARD_PERMISSION_CHANGED`: `You are now ${a/an Role} on "${boardName}"`, or `Your role on "${boardName}" was
removed` when the role is null.
  - `USER_MENTION`: `${actor} mentioned you on "${boardName}": ${excerpt}`.
  - `COMMENT_REPLY`: `${actor} replied on "${boardName}": ${excerpt}`.
  - `actor` falls back to `Someone`.
- Behaviour:
  - The badge shows the unread count (`99+` above 99, hidden at 0).
  - The popover lists items newest first, with "Load more" while `nextCursor` is set. Empty state: `You're all caught up`.
  - **Mark all as read** and × per item on hover.
  - A body click marks the item read. For `BOARD_PERMISSION_CHANGED` it navigates to `/boards/$boardId`. For mention
    and reply it navigates to `/boards/$boardId?thread=$threadId`.
  - Invitation items show **Accept**:
    - Board: `boardsApi.acceptInvitationById`, then `/boards/$boardId`.
    - Workspace: `workspacesApi.acceptInvitationById`, then the workspace route.
    - On an API error, show the error message inline (`lib/api-errors.ts`) and mark the item read.
  - Toasts: a minimal in-feature toast stack (no new dependency) shows `notificationText` for 5 s on
    `notification:created`, at most 3 at a time.

- [ ] **Step 1: Write failing tests.**
  - `notification-text.test.ts`: one assertion per type, with the exact strings above, plus the null-role case.
  - Playwright stack test `'invited user sees the bell and accepts from it'`:
    - Owner A invites B's e-mail to a board via the UI.
    - In B's context, the bell badge shows `1` without reload.
    - Opening the popover shows `invited you to the board`.
    - **Accept** navigates to `/boards/…` and the badge disappears.
    - Wait for `html[data-hydrated="true"]` after each `goto`.
- [ ] **Step 2: Run `pnpm --filter @board/web test -- notification` and `pnpm --filter @board/web test:e2e:stack -- notifications`**
      (the Compose stack must be running). Expected: FAIL.
- [ ] **Step 3: Implement the components.**
- [ ] **Step 4: Re-run both.** Expected: PASS.
- [ ] **Step 5: Commit.** Message: `feat(web): notification bell, list, accept and toasts`.

### Task 8: Documentation and full verification

**Files:**

- Modify:
  - `docs/API.md` (notification routes and workspace accept-by-id)
  - `docs/WEBSOCKET_PROTOCOL.md` (the `/notifications` namespace and its events; the board namespace no longer
    joins user rooms)
  - `docs/DATABASE.md` (Notification → Done)
  - `docs/ARCHITECTURE.md` (module list)
- Modify: `docs/IMPLEMENTATION_PLAN.md` (check 8.2 and update "Następny krok"), `docs/PROGRESS.md` (entry in Polish:
  what changed, what was verified, deviations: the extra `DELETE /notifications/:id` and the namespace)

- [ ] **Step 1: Update the docs.**
- [ ] **Step 2: Run `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build`.** Expected: all
      green.
- [ ] **Step 3: Run `pnpm test:integration`.** Expected: all green. On a slow host, record any timeouts honestly in
      PROGRESS.
- [ ] **Step 4: Commit.** Message: `docs: 8.2 notifications progress`.
