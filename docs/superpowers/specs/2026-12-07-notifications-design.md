# Notifications (Phase 8.2) — design

Status: approved (2026-12-07) · Date: 2026-12-07 · Size: project (Phase 8.2; Phase 8.3 comments builds on it)

## Intent

Users currently learn about invitations only from a link that the inviter must pass on, and they learn about
permission changes only when they reach a board. Phase 8.2 adds in-app notifications (spec section 17). They are
stored in PostgreSQL, created from outbox events, and delivered live over WebSocket. Phase 8.3 (comments) adds
mentions and replies, so the module must make new notification types cheap to add.

## Goals

- A `notifications` bounded context (`apps/api/src/modules/notifications`, full layering), using the existing
  `Notification` Prisma model (`prisma/schema/notifications.prisma`, already in the schema, no module yet).
- Notification types in 8.2: `WORKSPACE_INVITATION`, `BOARD_INVITATION`, `BOARD_PERMISSION_CHANGED`.
  `USER_MENTION` and `COMMENT_REPLY` are created by 8.3. The 8.2 contract already includes them.
- Notifications are created by outbox consumers, which are idempotent through the existing unique index
  `(sourceEventId, userId)`:
  - `workspaces.member-invited` → `WORKSPACE_INVITATION` for the registered user with that e-mail (none if no
    account). `subjectId` = invitation id. `data`: workspace id and name, role, invitation id.
  - `boards.board-invitation-created` → `BOARD_INVITATION`, same rules. `data`: board id and name, role,
    invitation id.
  - `boards.board-permission-granted` / `-changed` / `-revoked` with `source = DIRECT` → `BOARD_PERMISSION_CHANGED` to
    `userId`, skipped when the actor is the recipient. `data`: board id and name, new role (`null` = removed).
    Permissions given by accepting an invitation or opening a share link do not notify: the user did that themselves.
  - Accepting an invitation marks its notifications as read: `boards.board-invitation-accepted` by `subjectId`.
    `workspaces.member-joined` carries no invitation id today, and it is also raised when someone joins as a guest
    through a board invitation or share link. _(Agent's call:)_ `AcceptWorkspaceInvitation` adds an optional
    `invitationId` to the event, and only events with it mark notifications read.
  - _(Agent's call:)_ re-inviting the same address revokes the earlier invitation without an event. When the consumer
    creates an invitation notification, it marks the recipient's earlier unread invitation notifications for the same
    workspace or board as read (and pushes `notification:read`), so the badge does not count dead invitations.
  - _(Agent's call:)_ `BOARD_PERMISSION_CHANGED` is sent for every explicit DIRECT grant, change or removal, without
    checking effective access. The text names the explicit role ("You are now a Commenter on …", "Your role on … was
    removed").
- Commands / queries (spec 17): `CreateNotification` (internal, used by consumers), `MarkNotificationAsRead`,
  `MarkAllNotificationsAsRead`, `DeleteNotification`, `GetUserNotifications` (cursor pagination, newest first, page
  of 20), `GetUnreadNotificationsCount`.
- REST (spec 20): `GET /notifications?cursor=`, `GET /notifications/unread-count`,
  `PATCH /notifications/:id/read`, `POST /notifications/read-all`, plus `DELETE /notifications/:id` (not in spec 20,
  needed for `DeleteNotificationCommand`). A user only ever sees and changes their own notifications (others' ids
  → 404).
- Accept from a notification: board invitations already have `POST /board-invitations/by-id/:invitationId/accept`.
  Add the same for workspaces: `POST /invitations/by-id/:invitationId/accept` (the addressee's e-mail must match, as
  with the token).
- **Live delivery (approach 1A):** a separate Socket.IO namespace `/notifications` on the existing server, with the
  same handshake authentication as the board gateway (session cookie). On connection the socket joins
  `user:{userId}` in that namespace. Server events:
  - `notification:created` `{ notification }`: also used by other tabs.
  - `notification:read` `{ ids } | { all: true }` and `notification:deleted` `{ id }`: keep the badge consistent
    across tabs and devices.
    The push happens only after the creating transaction commits. There is no replay protocol: on (re)connect the
    client refetches the count and the first page.
    The existing `USER_CHANNEL` port (unused today) is re-pointed at this namespace. The board namespace stops joining
    user rooms, so a tab never receives the same event twice.
- **Web (`apps/web/src/features/notifications`):**
  - The connection opens once in the `_authenticated` layout (client only, never during SSR).
  - A bell with an unread badge (`99+` cap) in the app-shell header (and in the board editor's top bar if the editor hides that header).
  - A popover lists notifications newest first, with "Load more". Each item shows the actor, a one-line text, the
    relative time and an unread dot.
  - Clicking an item marks it read and navigates: permission change → the board. _(Agent's call:)_ invitation
    items act only through their **Accept** button (a body click only marks them read); after accepting, the app
    navigates to the board or workspace. If the invitation was revoked, expired or already used, the API error
    message is shown inline and the item is marked read.
  - The popover also has **Mark all as read** and × (delete) on hover.
  - A newly arriving notification shows a short toast.
  - Server state lives in TanStack Query (`['notifications', …]`). Socket events update the cache: no Zustand store.

## Non-goals

- E-mail delivery (spec: "a later phase"), notification preferences / muting, digests, push notifications.
- Retention / automatic cleanup of old notifications.
- Notifications for share-link creation, workspace role changes, board lifecycle (archive, delete), mind maps.
- Re-validating access of stored notifications (a notification about a board the user lost access to stays; opening
  the board shows the usual "no access").

## Anti-goals

- Notifications that leak data the recipient may not see: no token in any notification, and invitations reach only
  the invited address's own account.
- Duplicate notifications from at-least-once delivery, or from two connections in one tab.
- Breaking the board editor's realtime connection (no changes to `board-session.ts`).

## Constraints

- The domain layer has no framework imports. Writes go through `@nestjs/cqrs` commands. Modules talk through ports
  and events: user lookup via `USER_DIRECTORY`, names via `WORKSPACE_DIRECTORY.describe` / `BOARD_DIRECTORY.describe`.
- Outbox handler writes run in the transaction that marks the event processed (`OutboxProcessor`).
- New contracts in `@board/contracts`: `Notification` (discriminated union on `type`, with typed `data`),
  `NotificationPage`, `UnreadCount`, WS event names and payloads. `docs/API.md`, `docs/WEBSOCKET_PROTOCOL.md` and
  `docs/DATABASE.md` (Notification → Done) are updated.
- `actorName` is stored at creation (the model already has it), so lists need no user lookups.

## Approaches

Delivery:

- **A. Separate `/notifications` Socket.IO namespace, opened app-wide (picked).** The editor connection is
  untouched. A tab on a board holds two connections, which is fine at this scale.
- B. One app-wide connection shared with the editor: cleaner, but rewrites `board-session.ts` and its reconnect
  handling, which work today. More risk for little gain.
- SSE / polling were rejected: spec 17 asks for WebSocket.

Creation: from outbox consumers, not in-process events, because the spec lists notifications as an outbox use case
(spec 28) and at-least-once delivery plus the unique index gives exactly one notification per event and recipient.

## Decided with the user

- Approach A for delivery (2026-12-07).
- Comments (8.3), and therefore mention and reply notifications, are for whiteboards only.

## Left to the builder

- How to run code after commit inside an outbox handler (a commit hook on `TransactionManager`, or emitting from the
  processor after the transaction). Pushes must not reach clients for rolled-back rows.
- How to share the handshake middleware between the two gateways.
- Exact text of each notification and the empty state copy.
- Whether `notification:read` carries ids or the client just refetches.

## Testing

- Unit tests for the consumers' rules: no account → nothing, self-action → nothing, non-DIRECT source → nothing,
  idempotency.
- Integration tests: event → row → REST list and count, read / read-all / delete scoped to the owner, accept by id
  for workspaces.
- A WS integration test: a connected client receives `notification:created`.
- Web unit tests for the cache updates. Playwright stack test: A invites B to a board, then B's bell shows 1, Accept
  opens the board.
