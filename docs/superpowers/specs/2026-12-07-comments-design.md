# Comments and mentions (Phase 8.3) — design

Status: approved (2026-12-07) · Date: 2026-12-07 · Size: project (Phase 8.3; needs Phase 8.2 notifications)

## Intent

People on a board need to discuss it on the board: point at an element or a spot, ask, answer, mention someone,
and mark the discussion done (spec 13). The COMMENTER role exists since Phase 8 but has nothing to do yet. Comments
are for **whiteboards only**. On mind maps COMMENTER keeps behaving like VIEWER.

## Goals

- A `comments` bounded context (`apps/api/src/modules/comments`, full layering) with the aggregate `CommentThread`
  (entities `Comment`, `Mention`). New Prisma file `prisma/schema/comments.prisma`. Rows reference `boards` with
  `onDelete: Cascade`, like canvas tables. Boards are only soft-deleted today, so the cascade is for a future hard
  delete; threads of a deleted board are unreachable because board access fails.
  - Thread: `id, boardId, elementId?, x, y, detachedX?, detachedY?, status (OPEN | RESOLVED), createdBy, createdAt,
    resolvedAt, resolvedBy, version`.
    - With an element: `x, y` are the offset from the element's `x, y` (board units, rotation ignored), so the pin
      moves with the element.
    - Without one: `x, y` are board coordinates.
  - Comment: `id, threadId, authorId, body (plain text, 1–5000 chars), createdAt, editedAt, deletedAt`.
  - Mention: `commentId, userId`.
- Commands (spec 13): `CreateCommentThread` (with its first comment), `AddCommentReply`, `UpdateComment`,
  `DeleteComment`, `ResolveCommentThread`, `ReopenCommentThread`.
  Queries: `GetBoardCommentThreads`, `GetCommentThread`.
  Domain events: `CommentThreadCreated`, `CommentAdded`, `UserMentioned`, `CommentThreadResolved`,
  `CommentThreadReopened`.
- REST: the spec 20 routes (`/boards/:boardId/comment-threads`, `/comment-threads/:id`, `…/comments`, `…/resolve`,
  `…/reopen`, `PATCH|DELETE /comments/:id`), plus `GET /boards/:boardId/mentionable-users?q=` for `@` autocompletion.
  DTOs carry the author's and mentioned users' display names, so the client needs no user lookups.
- **Permissions** (checked via `BOARD_DIRECTORY.access`):
  - Anyone who can view the board sees threads (VIEWER read-only).
  - COMMENTER, EDITOR and owner create threads, reply, resolve and reopen.
  - Only the author edits a comment.
  - The author or a board manager (owner, workspace owner/admin) deletes a comment. *(Agent's call:)* the
    `BoardDirectory` port's `BoardAccessSummary` gets `canManage`.
  - Archived boards are read-only for everyone, managers included. *(Agent's call.)*
- **Deleting:**
  - Deleting the first comment of a thread with no replies deletes the thread.
  - Any other deleted comment stays as a "Comment deleted" placeholder (soft delete) so the conversation stays
    readable.
  - Resolved threads stay available (spec rule) and can be reopened.
- **Elements deleted under a thread:**
  - The thread keeps its `elementId` and its offset `x, y`. The comments module listens to the in-process
    `CanvasOperationsAppliedEvent` (its `operation.elements` include deleted elements with their final position) and,
    for deleted elements that have threads, stores element position + offset in `detachedX, detachedY`. A restore of
    the element clears them. *(Agent's call.)*
  - The event is in-process, so a crash right after the commit can miss the update. This is accepted: the pin then
    falls back to the last `detachedX/Y`, or to the board origin + offset if none was ever stored, and is still
    listed in the panel.
  - The client draws such a pin at that spot with a "detached" look.
  - Undoing the deletion re-attaches the pin automatically, because the id is unchanged.
- **Mentions:**
  - The body stores mentions as tokens `<@userId>`. The server extracts them and keeps only users who can view the
    board at that moment (spec: only authorized users are notified). Unauthorized tokens are dropped from the body.
  - The UI renders tokens as highlighted `@Display Name`. Typing `@` opens an autocomplete from
    `mentionable-users`: everyone who can view the board (owner, explicit permissions including VIEWER, and
    workspace members when the board's visibility lets them see it). Only users who can comment may call it.
    *(Agent's call:)* the Boards module gets a new port method listing a board's viewers.
  - Editing a comment notifies only users newly mentioned in the edit.
- **Notifications** (through the outbox, consumed by the 8.2 module; the consumer re-checks board access at delivery):
  - `USER_MENTION` to each mentioned user.
  - `COMMENT_REPLY` to thread participants (thread creator and earlier commenters) for a reply, skipping the author
    and anyone already mentioned in that comment.
  - `subjectId` = thread id. `data`: board id and name, thread id, comment id, an excerpt (first 140 chars, mention
    tokens resolved to names).
  - Opening a thread marks the opener's notifications for it as read.
  - *(Agent's call:)* when a thread is deleted, an outbox event removes notifications with that `subjectId`. Deleted
    or edited comments leave their earlier notifications as they are. Opening `?thread=` for a missing thread shows a
    toast "This comment thread no longer exists".
  - Clicking a comment notification opens `/boards/:id?thread=<threadId>`. The editor pans to the pin and opens the
    thread.
- **Realtime:** after commit the comments module publishes an in-process event. The collaboration module broadcasts
  `comment:thread-upserted { thread }` or `comment:thread-deleted { threadId }` to the board room, following the
  `BroadcastCommittedOperations` pattern. There are no canvas revisions and no gap detection. On reconnect the
  client refetches the thread list.
- **Web (`apps/web/src/features/comments`):**
  - **Tool C** (`comment`, key `c`, toolbar button):
    - Clicking an element attaches the thread to the topmost element under the cursor. Clicking empty canvas anchors
      it to that point.
    - A composer popover opens. Enter posts, Shift+Enter adds a new line, Escape cancels.
    - Hidden for users who cannot comment.
  - **Pins:**
    - Drawn in an overlay above the canvas at a constant screen size: the author's initials and the reply count.
    - Open threads are always shown. Resolved ones are shown only when the panel's filter says so.
    - A View/toolbar toggle "Show comments" hides all pins.
    - Pins are excluded from PNG export.
  - **Thread popover:**
    - The comment list with author, relative time and "(edited)".
    - A reply box with `@` autocompletion.
    - A ⋯ menu per comment: Edit, Delete (with confirmation).
    - Resolve ✓ / Reopen.
  - **Comments panel** (right sidebar, toggled from the top bar): threads of the board with a filter (Open / Resolved
    / All). Clicking a thread focuses its pin.
  - Server state lives in TanStack Query. Socket events update the cache. Comment actions are **not** part of canvas
    undo/redo.

## Non-goals

- Comments on mind maps, rich text or attachments in comments, reactions, comment history or audit, e-mail.
- Copying comments when a board is duplicated or created from a template.
- Moving a thread to another element or another point after creation.
- Pins inside exported images, or comment counts on dashboard tiles.

## Anti-goals

- Leaking a mention to someone without board access: they get no notification and never appear in autocompletion.
- COMMENTER gaining any canvas write.
- Threads silently disappearing when their element is deleted.
- Comment traffic entering the canvas operation log or undo stack.

## Constraints

- Same architecture rules as every module: the domain has no framework imports, and DTOs never expose Prisma models.
- New contracts in `@board/contracts`: `CommentThread`, `Comment`, requests, `MentionableUser`, WS payloads.
- `docs/API.md`, `docs/WEBSOCKET_PROTOCOL.md`, `docs/DATABASE.md` and `docs/DOMAIN_MODEL.md` are updated, and the
  shortcuts help gets `C`.
- Depends on 8.2 for the notification types `USER_MENTION` and `COMMENT_REPLY` and the bell.

## Approaches

- **A. Separate `comments` module with its own tables, REST writes and broadcasts to the board room (picked).**
  COMMENTER can write comments without canvas write rights, threads have their own shape, and nothing enters
  canvas undo.
- B. Comments as canvas elements in the operation log: undo, history and sync come for free. But it mixes permissions
  (COMMENTER cannot submit canvas operations), threads and mentions do not fit the element model, and comments would
  end up in other people's undo.

## Decided with the user

- Whiteboards only (2026-12-07).
- Approach A (2026-12-07).

## Left to the builder

- Pin overlay technique (Konva layer vs absolutely positioned HTML over the stage).
- Exact pin and popover visuals, keyboard handling inside the popover, empty states.
- How the client resolves an element's live position for attached pins (existing canvas store).
- Rate limiting of comment endpoints (the existing HTTP throttling is enough unless it is not).

## Testing

- Domain unit tests: thread lifecycle, edit and delete rules, first-comment deletion, mention extraction and
  filtering.
- Integration tests: role matrix (VIEWER / COMMENTER / EDITOR / manager), mentions and notifications end to end via
  the outbox, the deleted-element anchor update and restore, no access to threads of a deleted board.
- Web unit tests: mention tokenizer and renderer, cache updates.
- Playwright stack test: user A adds a comment with tool C and mentions B. B's bell shows the mention, and clicking it
  opens the thread. B replies, A sees the reply live.
