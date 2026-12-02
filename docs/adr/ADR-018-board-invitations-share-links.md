# ADR-018 – Board Invitations and Share Links

- **Status:** Accepted — Phase 8
- **Date:** 2026-12-02

## Context

Spec 12 requires board invitations, shareable links (tokens stored as hashes, optional expiry, never granting
ownership, authenticated users only in the MVP) and revocation, all validated by a single `BoardAccessPolicy`. Since
Phase 3 the policy grants nothing to people outside the board's workspace, and the workspace `GUEST` role exists for
"people who only see what is shared with them". Spec 9 lists a `SHARED_LINK` board visibility without defining it. No
e-mail delivery exists yet (workspace invitations show their link once to the inviter).

## Decision

- **Joining a board makes outsiders workspace guests.** Accepting a board invitation or redeeming a share link runs, in
  one transaction, `WorkspaceEnrollment.ensureMember` (a port published by the Workspaces module: adds a `GUEST`
  membership unless the user already belongs to the workspace) and `Board.grantAtLeast` (an explicit `BoardPermission`).
  The access policy is unchanged — every board access still requires workspace membership — so REST, WebSocket,
  assets and board lists need nothing new. Guests cannot list workspace members or create boards.
- **Grants never lower access.** If the user's effective role (owner, workspace default, explicit) is already as strong
  as the invited/link role, nothing is written; otherwise the explicit role is raised. The owner is never touched and
  ownership is never granted.
- **Share links are persistent grants, not live access.** Redeeming a link records a normal explicit permission
  (`grantedBy` = link creator). Revoking or expiring a link stops new redemptions; people who already joined keep their
  permission until a manager removes it in the Sharing list — the same revocation path (and WebSocket
  `board:access:*` handling) as for any explicit permission.
- **`SHARED_LINK` visibility = workspace visibility + link sharing switched on.** Workspace members get the default
  viewer access as with `WORKSPACE`; share links can be redeemed (and previewed) only while the board has this
  visibility (`LINK_SHARING_DISABLED` otherwise). Managers create links at any time; the UI offers "Turn on link
  sharing". Duplicates of a `SHARED_LINK` board become `WORKSPACE` boards (links are not copied).
- **Invitations** go to an e-mail address with a grantable role, expire after 7 days, can be revoked, and only the
  addressee (matching e-mail) can accept them — by the token from the link, or by id from an in-app notification
  (the e-mail check is the guard; the id is not a secret). Re-inviting an address revokes its earlier pending
  invitation. Tokens (32 random bytes) are stored as SHA-256 hashes and returned once; used, revoked and unknown tokens
  are indistinguishable (`404`).
- Invitations and links live in the Boards module (which already owns `BoardPermission`) as separate aggregates
  (`BoardInvitation`, `ShareLink`) saved through `BoardUnitOfWork` with their outbox events
  (`boards.board-invitation-created|accepted`, `boards.share-link-created|revoked`).

## Alternatives

- **Live link access (lose access when the link is revoked):** closer to some products, but requires a second access
  source in the policy, in board lists and in the WebSocket re-checks, plus tracking which grant came from which link.
- **Access without workspace membership:** would touch every consumer of `WorkspaceDirectory.membership` (board
  access, assets, collaboration) and contradict the established "no access outside the workspace" invariant.
- **Separate Sharing module:** spec 6 lists Sharing as a supporting context, but permissions already belong to the
  Board aggregate (Phase 8 part 1); splitting now would make the invitation/permission transaction cross-module.

## Consequences

- Workspace guest lists grow with people who joined through links; workspace managers can remove them as usual
  (their explicit board permissions then grant nothing).
- Switching a board back from `SHARED_LINK` keeps the permissions granted through links.
- No e-mails are sent yet; registered invitees are notified in the app (Notifications, Phase 8), others receive the
  link from the inviter.
