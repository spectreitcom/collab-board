
# Miro Clone – Collaborative Whiteboard Application

## 1. Cel projektu

Stwórz nowoczesną aplikację webową będącą funkcjonalnym klonem Miro, umożliwiającą użytkownikom tworzenie interaktywnych tablic, wizualizowanie pomysłów, projektowanie diagramów oraz współpracę zespołową w czasie rzeczywistym.

Aplikacja powinna umożliwiać:

- Tworzenie przestrzeni roboczych (Workspaces).
- Zarządzanie zespołami i użytkownikami.
- Tworzenie interaktywnych tablic (Boards).
- Korzystanie z nieskończonego obszaru roboczego (Infinite Canvas).
- Tworzenie i edytowanie elementów graficznych.
- Tworzenie diagramów oraz map myśli.
- Współpracę wielu użytkowników w czasie rzeczywistym.
- Udostępnianie tablic.
- Dodawanie komentarzy.
- Zarządzanie historią zmian.
- Eksportowanie tablic.
- Korzystanie z gotowych szablonów.

Aplikacja powinna posiadać nowoczesny, minimalistyczny i intuicyjny interfejs użytkownika inspirowany aplikacjami Miro, Figma oraz FigJam, ale posiadający własną identyfikację wizualną.

---

## 2. Technology Stack

### 2.1. Backend

- Node.js 24 LTS
- TypeScript
- NestJS v12
- PostgreSQL
- Prisma ORM
- @nestjs/cqrs
- Domain-Driven Design (DDD)
- Clean Architecture
- Modular Monolith Architecture
- Repository Pattern
- Domain Events
- Dependency Injection
- REST API
- WebSocket
- Socket.IO
- Redis
- Swagger / OpenAPI
- class-validator
- class-transformer
- Argon2id
- Jest
- Testcontainers
- Pino Logger

### 2.2. Frontend

- React
- TypeScript
- TanStack Start
- TanStack Router
- TanStack Query
- TanStack Form
- Zod
- Zustand
- Immer
- Konva.js
- React Konva
- Socket.IO Client
- Tailwind CSS
- shadcn/ui
- Lucide Icons
- dnd-kit
- Vitest
- Playwright

### 2.3. Infrastructure

- Docker
- Docker Compose
- Nginx
- PostgreSQL
- Redis
- MinIO – S3-compatible object storage
- GitHub Actions

### 2.4. Monorepo

- Turborepo
- pnpm Workspaces
- Shared TypeScript configuration
- Shared ESLint configuration
- Shared Prettier configuration

Use mutually compatible dependency versions and commit the lockfile.

---

## 3. Monorepo Structure

The entire application must be implemented as a monorepo.

Proposed structure:

    miro-clone/
    ├── apps/
    │   ├── api/
    │   │   ├── src/
    │   │   ├── prisma/
    │   │   ├── test/
    │   │   ├── Dockerfile
    │   │   └── package.json
    │   │
    │   └── web/
    │       ├── src/
    │       ├── public/
    │       ├── Dockerfile
    │       └── package.json
    │
    ├── packages/
    │   ├── contracts/
    │   ├── api-client/
    │   ├── canvas-engine/
    │   ├── ui/
    │   ├── utils/
    │   ├── eslint-config/
    │   └── typescript-config/
    │
    ├── infrastructure/
    │   ├── nginx/
    │   ├── docker/
    │   └── scripts/
    │
    ├── docs/
    │   ├── architecture/
    │   ├── adr/
    │   ├── domains/
    │   └── api/
    │
    ├── .github/
    │   └── workflows/
    │
    ├── docker-compose.yml
    ├── docker-compose.dev.yml
    ├── docker-compose.prod.yml
    ├── pnpm-workspace.yaml
    ├── turbo.json
    ├── package.json
    ├── .env.example
    ├── AGENTS.md
    └── README.md

### Shared packages

#### contracts

Contains:

- REST API contracts.
- WebSocket event contracts.
- Request and response types.
- Shared enums.
- Runtime validation schemas where appropriate.
- Board operation contracts.

#### api-client

Contains:

- Generated or strongly typed API client.
- API error normalization.
- HTTP request configuration.
- Authentication handling.

Generate REST API types from OpenAPI where practical.

#### canvas-engine

Contains framework-independent logic related to:

- Coordinate transformations.
- Geometry calculations.
- Collision detection.
- Element positioning.
- Element rotation.
- Element resizing.
- Connector calculations.
- Snapping.
- Alignment.
- Viewport calculations.

The package must not depend on NestJS, Prisma or React.

#### ui

Contains reusable UI components shared between frontend applications.

Do not expose backend domain entities or Prisma models through shared packages.

---

## 4. High-Level System Architecture

    ┌─────────────────────────────────────┐
    │              Browser                │
    │                                     │
    │  TanStack Start                     │
    │  TanStack Query                     │
    │  Zustand                            │
    │  React Konva                        │
    │  Socket.IO Client                   │
    └───────────────┬─────────────────────┘
                    │
              HTTPS / WebSocket
                    │
    ┌───────────────▼─────────────────────┐
    │              Nginx                  │
    │           Reverse Proxy             │
    └────────┬─────────────────┬──────────┘
             │                 │
    ┌────────▼───────┐  ┌──────▼───────────┐
    │ TanStack Start │  │ NestJS Backend  │
    │ SSR Server     │  │ Modular Monolith│
    └────────────────┘  └──────┬───────────┘
                               │
              ┌────────────────┼───────────────┐
              │                │               │
       ┌──────▼─────┐   ┌──────▼─────┐  ┌──────▼─────┐
       │ PostgreSQL │   │   Redis    │  │   MinIO    │
       │   Prisma   │   │   Cache    │  │  Storage   │
       └────────────┘   └────────────┘  └────────────┘

The backend must be implemented as a modular monolith.

All backend business modules must run within one NestJS application and one deployable backend unit.

Do not introduce microservices, RabbitMQ or Kafka in the initial implementation.

The architecture should allow future extraction of individual modules into independent services.

---

## 5. Backend Architectural Principles

### 5.1. Domain-Driven Design

Identify and implement explicit bounded contexts.

Each business module must own:

- Its domain model.
- Its aggregates.
- Its entities.
- Its value objects.
- Its business rules.
- Its repository contracts.
- Its application use cases.
- Its persistence implementation.

Business logic must not be implemented inside controllers, WebSocket gateways or Prisma repositories.

Use ubiquitous language consistently throughout the application.

### 5.2. Clean Architecture

Each business module should contain the following layers:

    modules/
    └── boards/
        ├── domain/
        │   ├── aggregates/
        │   ├── entities/
        │   ├── value-objects/
        │   ├── events/
        │   ├── repositories/
        │   ├── services/
        │   ├── policies/
        │   └── exceptions/
        │
        ├── application/
        │   ├── commands/
        │   ├── queries/
        │   ├── event-handlers/
        │   ├── ports/
        │   ├── dto/
        │   └── services/
        │
        ├── infrastructure/
        │   ├── persistence/
        │   │   ├── prisma/
        │   │   ├── repositories/
        │   │   └── mappers/
        │   └── services/
        │
        ├── presentation/
        │   ├── http/
        │   │   ├── controllers/
        │   │   └── dto/
        │   └── websocket/
        │
        └── boards.module.ts

Dependency direction:

    Presentation → Application → Domain
    Infrastructure → Application / Domain

The domain layer must not depend on:

- NestJS.
- Prisma.
- PostgreSQL.
- Redis.
- Socket.IO.
- HTTP.
- External infrastructure libraries.

Avoid unnecessary abstractions for simple supporting modules.

### 5.3. CQRS

Use @nestjs/cqrs.

Separate write operations from read operations.

Commands:

- Represent user intentions.
- Execute business logic.
- Validate business invariants.
- Modify domain state.
- Persist changes.
- Produce domain events when appropriate.

Queries:

- Read application state.
- Return optimized read models.
- May use Prisma directly through application read ports and infrastructure adapters.
- Must not modify business state.

Command handlers and query handlers must be independently testable.

CQRS does not require separate databases.

Do not introduce Event Sourcing as the primary persistence mechanism.

PostgreSQL must store the current application state.

### 5.4. Module Communication

Modules must communicate using:

- Explicit public application interfaces.
- Commands.
- Queries.
- Domain or integration events.
- Application ports.

A module must not directly access another module's repositories.

Avoid circular dependencies between modules.

Use transactional outbox events for business events that require reliable delivery.

Use in-process events for non-critical, transient notifications.

Do not use the outbox for every cursor movement or local editor interaction.

---

## 6. Domain Decomposition

Identify the following bounded contexts.

| Domain | Classification | Responsibility |
|---|---|---|
| Identity and Access | Generic | Authentication and authorization |
| Workspaces | Supporting | Teams and organizational spaces |
| Boards | Core | Board lifecycle and metadata |
| Canvas | Core | Elements, geometry and board content |
| Collaboration | Core | Real-time synchronization |
| Sharing | Supporting | Permissions and invitations |
| Comments | Supporting | Discussions and mentions |
| Assets | Supporting | Images and uploaded files |
| History | Supporting | Revisions and snapshots |
| Templates | Supporting | Reusable board templates |
| Notifications | Supporting | User notifications |
| Export | Supporting | Board export |

The initial implementation should focus on the core domains and their required supporting functionality.

---

## 7. Identity and Access Domain

### Responsibilities

- User registration.
- User authentication.
- User logout.
- Session management.
- Password reset.
- User profile management.
- Access token issuance.
- Refresh token rotation.

### Aggregates

- User
- Session

### Entities

- User
- Session
- PasswordResetToken

### Value Objects

- UserId
- Email
- PasswordHash
- DisplayName
- SessionId

### Commands

- RegisterUserCommand
- LoginUserCommand
- LogoutUserCommand
- RefreshSessionCommand
- ChangePasswordCommand
- RequestPasswordResetCommand
- ResetPasswordCommand
- UpdateUserProfileCommand
- RevokeSessionCommand

### Queries

- GetCurrentUserQuery
- GetUserProfileQuery
- GetUserSessionsQuery

### Domain Events

- UserRegistered
- UserProfileUpdated
- UserPasswordChanged
- UserSessionRevoked

### Business Rules

- Email addresses must be unique.
- Passwords must be hashed using Argon2id.
- Refresh tokens must be securely generated and stored as hashes.
- Refresh token rotation must be supported.
- Sessions must be revocable.
- Authentication must be required for protected operations.
- Never expose password hashes or authentication secrets.

Support secure HttpOnly cookies and appropriate CSRF protection.

---

## 8. Workspaces Domain

A workspace represents an organizational space containing members and boards.

A user can belong to multiple workspaces.

### Aggregates

- Workspace
- WorkspaceMembership

### Entities

- Workspace
- WorkspaceMember
- WorkspaceInvitation

### Value Objects

- WorkspaceId
- WorkspaceName
- WorkspaceRole
- InvitationToken

### Workspace Roles

- OWNER
- ADMIN
- MEMBER
- GUEST

### Commands

- CreateWorkspaceCommand
- RenameWorkspaceCommand
- DeleteWorkspaceCommand
- InviteWorkspaceMemberCommand
- AcceptWorkspaceInvitationCommand
- RemoveWorkspaceMemberCommand
- ChangeWorkspaceMemberRoleCommand
- TransferWorkspaceOwnershipCommand
- LeaveWorkspaceCommand

### Queries

- GetWorkspaceQuery
- GetUserWorkspacesQuery
- GetWorkspaceMembersQuery
- GetWorkspaceInvitationsQuery

### Domain Events

- WorkspaceCreated
- WorkspaceRenamed
- WorkspaceDeleted
- WorkspaceMemberInvited
- WorkspaceMemberJoined
- WorkspaceMemberRemoved
- WorkspaceMemberRoleChanged
- WorkspaceOwnershipTransferred

### Business Rules

- Every workspace must have an owner.
- The owner cannot leave without transferring ownership.
- Only authorized users can manage workspace members.
- Invitations must have an expiration date.
- A user cannot have duplicate memberships.
- Workspace deletion must revoke access to associated boards.

---

## 9. Boards Domain

A board represents a collaborative whiteboard belonging to a workspace.

The Boards domain is responsible for the board lifecycle and metadata, not the geometry of individual canvas elements.

### Aggregates

- Board

### Board Properties

- id
- workspaceId
- ownerId
- name
- description
- thumbnail
- visibility
- status
- version
- createdAt
- updatedAt
- archivedAt
- deletedAt

### Board Visibility

- PRIVATE
- WORKSPACE
- SHARED_LINK

### Board Status

- ACTIVE
- ARCHIVED
- DELETED

### Commands

- CreateBoardCommand
- RenameBoardCommand
- UpdateBoardDescriptionCommand
- ChangeBoardVisibilityCommand
- DuplicateBoardCommand
- ArchiveBoardCommand
- RestoreBoardCommand
- DeleteBoardCommand
- AddBoardToFavoritesCommand
- RemoveBoardFromFavoritesCommand

### Queries

- GetBoardQuery
- GetWorkspaceBoardsQuery
- GetRecentBoardsQuery
- GetFavoriteBoardsQuery
- SearchBoardsQuery

### Domain Events

- BoardCreated
- BoardRenamed
- BoardVisibilityChanged
- BoardDuplicated
- BoardArchived
- BoardRestored
- BoardDeleted

### Business Rules

- Each board must belong to a workspace.
- Board access must be validated on the backend.
- Archived boards are read-only.
- Deleted boards cannot be edited.
- Duplicating a board must create new element identifiers and remap internal references.
- Favorites are user-specific.
- A board's metadata version is independent of its canvas revision.

Do not load all canvas elements into the Board aggregate.

A board may contain thousands of elements.

---

## 10. Canvas Domain

The Canvas domain is the primary core domain of the application.

It is responsible for managing the graphical content of a board.

### 10.1. Supported Element Types

The editor must support:

- Sticky notes.
- Text.
- Rectangles.
- Circles and ellipses.
- Diamonds.
- Triangles.
- Lines.
- Arrows.
- Connectors.
- Freehand drawings.
- Images.
- Frames.
- Groups.
- Links.

Future element types:

- Tables.
- Mind maps.
- Flowchart components.
- Kanban cards.
- UML components.
- Embedded content.
- Code blocks.

### 10.2. Aggregates

- CanvasElement

Each canvas element should have an independent lifecycle and identity.

Use application-level transactional coordination for operations affecting multiple elements.

Do not create a single aggregate containing the entire canvas.

### 10.3. Common Element Properties

    interface CanvasElement {
      id: string;
      boardId: string;
      type: CanvasElementType;

      x: number;
      y: number;
      width: number;
      height: number;
      rotation: number;

      orderKey: string;
      opacity: number;

      locked: boolean;
      visible: boolean;

      parentId: string | null;

      properties: ElementProperties;

      version: number;

      createdBy: string;
      updatedBy: string;

      createdAt: string;
      updatedAt: string;
      deletedAt: string | null;
    }

Use discriminated unions for element-specific properties.

Do not use any as the type of element properties.

### 10.4. Sticky Note Properties

- Text content.
- Background color.
- Text color.
- Font family.
- Font size.
- Text alignment.
- Vertical alignment.

### 10.5. Shape Properties

- Fill color.
- Stroke color.
- Stroke width.
- Border radius.
- Border style.
- Text content.
- Text alignment.

### 10.6. Connector Properties

- Source element ID.
- Target element ID.
- Source anchor.
- Target anchor.
- Routing type.
- Stroke color.
- Stroke width.
- Arrowhead configuration.
- Intermediate points.

Connectors must automatically update their visual position when connected elements move.

For MVP, support straight connectors.

Add orthogonal and curved connectors in future iterations.

### 10.7. Freehand Drawing Properties

- Points.
- Stroke color.
- Stroke width.
- Tension or smoothing configuration.

Validate the maximum number of points.

### 10.8. Image Properties

- Asset ID.
- Original width.
- Original height.
- Crop configuration.
- Alternative text.

### 10.9. Value Objects

- ElementId
- Position
- Size
- Rotation
- Color
- Opacity
- OrderKey
- BoundingBox
- AnchorPoint
- ElementVersion
- ElementType

### 10.10. Commands

- CreateElementCommand
- UpdateElementCommand
- MoveElementCommand
- ResizeElementCommand
- RotateElementCommand
- DeleteElementCommand
- RestoreElementCommand
- DuplicateElementCommand
- LockElementCommand
- UnlockElementCommand
- GroupElementsCommand
- UngroupElementsCommand
- ReorderElementCommand
- AlignElementsCommand
- DistributeElementsCommand
- ApplyCanvasOperationsCommand

### 10.11. Queries

- GetBoardElementsQuery
- GetElementQuery
- GetCanvasSnapshotQuery
- GetCanvasChangesQuery

### 10.12. Domain Events

- ElementCreated
- ElementUpdated
- ElementMoved
- ElementResized
- ElementRotated
- ElementDeleted
- ElementRestored
- ElementsGrouped
- ElementsUngrouped
- ElementOrderChanged
- CanvasOperationsApplied

### 10.13. Business Rules

- An element must belong to a board.
- Coordinates must be finite numbers.
- Element dimensions must respect type-specific constraints.
- Opacity must be between 0 and 1.
- Locked elements cannot be modified by normal editing operations.
- Element properties must be validated according to their type.
- Elements from different boards cannot be grouped.
- Connectors cannot reference elements from another board.
- Deleted elements cannot be modified.
- Circular parent-child relationships are forbidden.
- Multi-element operations must be atomic.
- Use optimistic concurrency control.
- Element ordering must be deterministic.
- Deleting a parent or connected element must follow an explicit cascade or detach policy.

For MVP, use board-space coordinates for every element.

Grouping is represented through parent relationships and group operations.

---

## 11. Collaboration Domain

The Collaboration domain is responsible for real-time communication and synchronization between users.

Use Socket.IO integrated with NestJS WebSocket gateways.

### Responsibilities

- Real-time board synchronization.
- Collaborative element editing.
- User presence.
- Live cursor positions.
- Selected element indicators.
- Operation acknowledgements.
- Conflict detection.
- Reconnection.
- Missed operation recovery.
- Duplicate operation detection.

### Socket Rooms

    board:{boardId}
    user:{userId}

Each user must be authorized before joining a board room.

Room membership must not replace permission validation for subsequent operations.

### Client-to-Server Events

- board:join
- board:leave
- board:operation:submit
- board:sync:request
- cursor:move
- selection:update
- presence:update
- element:preview

### Server-to-Client Events

- board:joined
- board:operation:committed
- board:operation:rejected
- board:sync:response
- board:access:revoked
- cursor:updated
- selection:updated
- presence:updated
- presence:joined
- presence:left
- element:preview

### Operation Contract

    interface BoardOperation {
      operationId: string;
      boardId: string;
      clientId: string;
      baseRevision: string;
      operations: ElementOperation[];
    }

    interface ElementOperation {
      type: CanvasOperationType;
      elementId: string;
      expectedVersion?: number;
      payload: OperationPayload;
    }

Use a discriminated union for operation types and payloads.

Creation operations do not require an existing element version.

The server must derive the actor's user ID from the authenticated session.

Do not trust userId supplied by a client.

### Operation Types

- CREATE_ELEMENT
- UPDATE_ELEMENT
- MOVE_ELEMENT
- RESIZE_ELEMENT
- ROTATE_ELEMENT
- DELETE_ELEMENT
- RESTORE_ELEMENT
- REORDER_ELEMENT
- GROUP_ELEMENTS
- UNGROUP_ELEMENTS

### Real-Time Operation Flow

1. A user modifies an element.
2. The frontend updates local editor state optimistically.
3. The frontend creates an operation with a unique ID.
4. The operation is sent through WebSocket.
5. The backend authenticates and authorizes the operation.
6. The WebSocket gateway dispatches a CQRS command.
7. The command handler validates business rules.
8. The backend starts a database transaction.
9. The backend serializes commits for the affected board.
10. The backend checks operation idempotency.
11. The backend validates affected element versions.
12. The backend persists changes.
13. The backend increments the board canvas revision.
14. The backend persists the committed operation.
15. The backend commits the transaction.
16. The backend acknowledges the sender.
17. The backend broadcasts the committed operation.
18. Other clients reconcile their local editor state.

Do not broadcast persistent changes before the database transaction has committed.

### Synchronization Strategy

For MVP, use a server-authoritative synchronization model.

The server is the source of truth.

Use:

- Board-level monotonically increasing revisions.
- Element-level optimistic concurrency control.
- Unique operation identifiers.
- Idempotent operations.
- Optimistic UI.
- Persisted operation journal.
- Reconnection and replay.
- Full snapshot fallback.

Serialize board revisions using a short database transaction and a board-specific database row lock.

Do not reject an operation solely because the board revision has changed.

Operations affecting independent elements should still be accepted if their element versions are valid.

Concurrent modifications of the same element should produce an explicit conflict.

### Conflict Resolution

When an operation is rejected:

1. Return the authoritative element state or require synchronization.
2. Roll back or reconcile the optimistic update.
3. Reapply compatible pending local operations.
4. Inform the user if a conflict cannot be resolved automatically.

Do not silently overwrite another user's changes.

Full character-level collaborative text editing is outside the MVP.

Introduce Yjs or another CRDT-based solution in a later phase if offline-first editing or concurrent text editing becomes a requirement.

Do not maintain PostgreSQL and CRDT documents as independent sources of truth.

### Idempotency

Every submitted operation must have a unique operationId.

Add a unique database constraint for:

    boardId + operationId

If an operation has already been processed, return its existing result without applying it again.

Persist operation identity independently of short-lived Redis data.

### Reconnection

When a client reconnects:

- Authenticate the connection.
- Validate board access.
- Send the last applied revision.
- Fetch missing operations.
- Apply operations in revision order.
- Ignore duplicate revisions.
- Resubmit unacknowledged operations using their original IDs.
- Request a complete snapshot when replay is unavailable.

When opening a board, subscribe to live events and buffer them while obtaining the initial consistent snapshot.

Apply only events newer than the snapshot revision.

Detect gaps and request missing revisions.

### Presence

Track transient user information:

- User ID.
- Display name.
- Avatar.
- Cursor position.
- Selected elements.
- User color.
- Active connection.
- Last activity.

Use Redis with expiration for transient presence.

Support multiple connections belonging to the same user.

Do not persist cursor positions in PostgreSQL.

### Performance

- Throttle cursor movement events.
- Throttle temporary element previews.
- Render dragging locally using requestAnimationFrame.
- Persist a final operation when dragging ends.
- Batch operations where appropriate.
- Limit message size.
- Limit operations per request.
- Rate-limit WebSocket messages.

Temporary previews must expire and must not overwrite committed element state.

---

## 12. Sharing and Permissions Domain

### Responsibilities

- Board access management.
- Board-specific roles.
- Board invitations.
- Shareable links.
- Permission revocation.

### Board Roles

- OWNER
- EDITOR
- COMMENTER
- VIEWER

### Permission Matrix

| Action | Owner | Editor | Commenter | Viewer |
|---|---|---|---|---|
| View board | Yes | Yes | Yes | Yes |
| Create elements | Yes | Yes | No | No |
| Edit elements | Yes | Yes | No | No |
| Delete elements | Yes | Yes | No | No |
| Add comments | Yes | Yes | Yes | No |
| Manage sharing | Yes | No | No | No |
| Delete board | Yes | No | No | No |

### Entities

- BoardPermission
- BoardInvitation
- ShareLink

### Commands

- GrantBoardPermissionCommand
- RevokeBoardPermissionCommand
- ChangeBoardPermissionCommand
- CreateBoardInvitationCommand
- AcceptBoardInvitationCommand
- CreateShareLinkCommand
- RevokeShareLinkCommand

### Queries

- GetBoardPermissionsQuery
- GetBoardShareLinksQuery
- GetEffectiveBoardPermissionsQuery

### Business Rules

- All permissions must be validated on the backend.
- Workspace membership does not automatically grant access to private boards.
- Workspace-visible boards provide default viewer access to eligible workspace members.
- Explicit board permissions can grant additional access.
- Board owners and authorized workspace administrators may manage board sharing.
- Revoked users must lose access to subsequent operations.
- Active unauthorized WebSocket connections must leave the corresponding rooms.
- Share tokens must be securely generated and stored as hashes.
- Share links may have expiration dates.
- Share links must not grant ownership.
- MVP share links require authenticated users.

Implement a centralized BoardAccessPolicy.

Use the same authorization policy for REST endpoints and WebSocket operations.

---

## 13. Comments Domain

### Responsibilities

- Comments attached to canvas elements.
- Comments attached to canvas coordinates.
- Comment threads.
- Replies.
- Mentions.
- Resolving discussions.

### Aggregates

- CommentThread

### Entities

- CommentThread
- Comment
- Mention

### Comment Thread Properties

- id
- boardId
- elementId (optional)
- x
- y
- status
- createdBy
- createdAt
- resolvedAt

### Commands

- CreateCommentThreadCommand
- AddCommentReplyCommand
- UpdateCommentCommand
- DeleteCommentCommand
- ResolveCommentThreadCommand
- ReopenCommentThreadCommand

### Queries

- GetBoardCommentThreadsQuery
- GetCommentThreadQuery

### Domain Events

- CommentThreadCreated
- CommentAdded
- UserMentioned
- CommentThreadResolved
- CommentThreadReopened

### Business Rules

- Users must have permission to comment.
- Only the comment author or an authorized moderator can modify or delete a comment.
- Resolved threads must remain available.
- Comments must remain consistent when an attached element is deleted.
- Mentions must only notify users authorized to access the board.

---

## 14. Assets Domain

Responsible for file and image management.

### Supported Files

- PNG
- JPEG
- WebP
- GIF

Future support:

- PDF
- SVG with sanitization
- Video
- Documents

### Storage

Use MinIO as an S3-compatible object storage.

PostgreSQL must contain file metadata.

Do not store large binary files directly in PostgreSQL.

### Entities

- Asset

### Asset Properties

- id
- workspaceId
- uploadedBy
- storageKey
- originalFileName
- mimeType
- size
- width
- height
- checksum
- status
- createdAt

### Commands

- RequestAssetUploadCommand
- CompleteAssetUploadCommand
- DeleteAssetCommand

### Queries

- GetAssetQuery
- GetWorkspaceAssetsQuery
- GetAssetDownloadUrlQuery

### Requirements

- Presigned upload URLs.
- Presigned download URLs.
- File type validation.
- File size limits.
- Validation of uploaded file content.
- Image dimension validation.
- Private storage buckets.
- Workspace storage quotas.
- Cleanup of abandoned uploads.
- Cleanup of unreferenced assets.

Do not allow clients to attach assets belonging to unauthorized workspaces.

---

## 15. History Domain

The History domain provides board revision tracking.

This is not full Event Sourcing.

The current state of canvas elements must remain persisted in relational database tables.

### Entities

- BoardRevision
- BoardOperation
- BoardSnapshot

### Responsibilities

- Persist committed canvas operations.
- Track board revisions.
- Identify operation authors.
- Store historical changes.
- Create periodic snapshots.
- Support board restoration in future phases.

### BoardOperation Properties

- id
- operationId
- boardId
- revision
- actorId
- clientId
- operationType
- payload
- result
- createdAt

### BoardSnapshot Properties

- id
- boardId
- revision
- storageKey
- checksum
- schemaVersion
- createdAt
- createdBy

### Commands

- CreateBoardSnapshotCommand
- RestoreBoardSnapshotCommand

### Queries

- GetBoardHistoryQuery
- GetBoardRevisionQuery
- GetBoardSnapshotsQuery

### Requirements

- Each committed operation batch receives one board revision.
- Persist operations in the same transaction as canvas changes.
- Serialize revision values safely across API and WebSocket contracts.
- Snapshots must represent a consistent board revision.
- Use background jobs for periodic historical snapshots.
- Restore operations must create new revisions rather than rewind revision numbers.
- Retention policies must preserve required idempotency information.
- Clients must fall back to a snapshot when historical operations are no longer available.

### Undo and Redo

Implement user-specific undo and redo.

Undo must not revert operations performed by unrelated users.

Represent undo as a new inverse operation.

Store the necessary previous values in the local undo stack.

Validate expected element versions before applying inverse operations.

If another user modified the affected element, reject unsafe undo operations.

---

## 16. Templates Domain

### Responsibilities

- Providing predefined board templates.
- Creating boards from templates.
- Saving existing boards as templates.
- Managing template categories.

### Example Templates

- Brainstorming.
- Mind map.
- SWOT analysis.
- Kanban board.
- User story mapping.
- Event Storming.
- Domain modeling.
- Sprint retrospective.
- Flowchart.
- System architecture diagram.
- Customer journey map.
- Business Model Canvas.

### Entities

- Template
- TemplateCategory

### Commands

- CreateTemplateCommand
- CreateTemplateFromBoardCommand
- CreateBoardFromTemplateCommand
- UpdateTemplateCommand
- DeleteTemplateCommand

### Queries

- GetTemplatesQuery
- GetTemplateQuery
- GetTemplatesByCategoryQuery

Creating a board from a template must generate new identifiers and remap all internal element references.

Validate asset permissions when copying templates.

---

## 17. Notifications Domain

### Notification Types

- Workspace invitation.
- Board invitation.
- User mention.
- Comment reply.
- Board permission changed.

### Entities

- Notification

### Commands

- CreateNotificationCommand
- MarkNotificationAsReadCommand
- MarkAllNotificationsAsReadCommand
- DeleteNotificationCommand

### Queries

- GetUserNotificationsQuery
- GetUnreadNotificationsCountQuery

Use domain or integration events to trigger notifications.

Use WebSocket to deliver real-time notifications.

Persist notifications in PostgreSQL.

Email notifications can be added in a later phase.

---

## 18. Export Domain

Allow users to export their boards.

### MVP Export Formats

- PNG
- JSON

### Future Export Formats

- JPEG
- SVG
- PDF

### Export Options

- Export entire board.
- Export selected elements.
- Export selected frame.
- Export with transparent background.
- Export with configurable resolution.

### Commands

- RequestBoardExportCommand
- CancelBoardExportCommand

### Queries

- GetBoardExportStatusQuery
- GetBoardExportDownloadUrlQuery

For MVP, PNG export may be implemented using the frontend canvas engine.

JSON export must use a versioned application-specific format.

Do not expose internal Prisma records.

Large exports should eventually use background processing.

---

## 19. Database Architecture

Use PostgreSQL and Prisma ORM.

Use one database for the modular monolith.

Separate table ownership logically by bounded context.

Use multiple Prisma schema files where supported by the selected Prisma version.

Suggested structure:

    prisma/
    ├── schema/
    │   ├── schema.prisma
    │   ├── identity.prisma
    │   ├── workspaces.prisma
    │   ├── boards.prisma
    │   ├── canvas.prisma
    │   ├── sharing.prisma
    │   ├── comments.prisma
    │   ├── assets.prisma
    │   ├── history.prisma
    │   ├── templates.prisma
    │   └── notifications.prisma
    ├── migrations/
    └── seed.ts

### Main Database Models

| Model | Responsibility |
|---|---|
| User | User account |
| Session | Authentication sessions |
| PasswordResetToken | Password reset |
| Workspace | Organizational space |
| WorkspaceMember | Workspace membership |
| WorkspaceInvitation | Workspace invitation |
| Board | Board metadata |
| BoardCanvasState | Current canvas revision |
| BoardFavorite | User favorites |
| CanvasElement | Graphical elements |
| BoardPermission | Board access |
| BoardInvitation | Board invitation |
| ShareLink | Shareable links |
| BoardOperation | Committed operations |
| BoardSnapshot | Historical snapshots |
| CommentThread | Comment discussion |
| Comment | Individual comment |
| Asset | File metadata |
| Template | Board template |
| TemplateCategory | Template categorization |
| Notification | User notification |
| OutboxEvent | Reliable integration events |

### Example CanvasElement Prisma Model

    model CanvasElement {
      id          String    @id @default(uuid())
      boardId     String
      type        String

      x           Float
      y           Float
      width       Float
      height      Float
      rotation    Float     @default(0)

      orderKey    String
      opacity     Float     @default(1)

      locked      Boolean   @default(false)
      visible     Boolean   @default(true)

      parentId    String?
      properties  Json

      version     Int       @default(1)

      createdBy   String
      updatedBy   String

      createdAt   DateTime  @default(now())
      updatedAt   DateTime  @updatedAt
      deletedAt   DateTime?

      board       Board     @relation(
        fields: [boardId],
        references: [id]
      )

      @@index([boardId, deletedAt])
      @@index([boardId, orderKey])
      @@index([boardId, parentId])
    }

This is a conceptual model.

Complete relations, constraints and deletion policies during implementation.

### Example BoardCanvasState Model

    model BoardCanvasState {
      boardId    String   @id
      revision   BigInt   @default(0)
      updatedAt  DateTime @updatedAt

      board      Board    @relation(
        fields: [boardId],
        references: [id]
      )
    }

### Example BoardOperation Model

    model BoardOperation {
      id           String   @id @default(uuid())
      operationId  String
      boardId      String
      revision     BigInt
      actorId      String
      clientId     String
      type         String
      payload      Json
      result       Json
      createdAt    DateTime @default(now())

      @@unique([boardId, operationId])
      @@unique([boardId, revision])
      @@index([boardId, createdAt])
    }

Serialize BigInt revisions as decimal strings in JSON contracts.

### Database Requirements

- Use UUIDs for business identifiers.
- Use foreign key constraints where appropriate.
- Add database indexes based on actual query patterns.
- Use transactions for multi-element operations.
- Use optimistic concurrency control.
- Use soft deletion where restoration is required.
- Avoid N+1 queries.
- Implement cursor-based pagination for large collections.
- Keep element-specific properties in PostgreSQL JSONB.
- Store frequently queried properties in dedicated columns.
- Use database constraints for critical invariants.
- Keep Prisma models separate from domain entities.

---

## 20. REST API

Use versioned REST API.

Base URL:

    /api/v1

Document all endpoints with Swagger/OpenAPI.

### Authentication

    POST   /auth/register
    POST   /auth/login
    POST   /auth/logout
    POST   /auth/refresh
    POST   /auth/password/forgot
    POST   /auth/password/reset

### Users

    GET    /users/me
    PATCH  /users/me

### Workspaces

    GET    /workspaces
    POST   /workspaces
    GET    /workspaces/:workspaceId
    PATCH  /workspaces/:workspaceId
    DELETE /workspaces/:workspaceId

    GET    /workspaces/:workspaceId/members
    POST   /workspaces/:workspaceId/invitations
    PATCH  /workspaces/:workspaceId/members/:userId
    DELETE /workspaces/:workspaceId/members/:userId

### Boards

    GET    /workspaces/:workspaceId/boards
    POST   /workspaces/:workspaceId/boards

    GET    /boards/:boardId
    PATCH  /boards/:boardId
    DELETE /boards/:boardId

    POST   /boards/:boardId/duplicate
    POST   /boards/:boardId/archive
    POST   /boards/:boardId/restore
    POST   /boards/:boardId/favorite
    DELETE /boards/:boardId/favorite

### Canvas

    GET    /boards/:boardId/canvas
    GET    /boards/:boardId/elements
    GET    /boards/:boardId/elements/:elementId
    GET    /boards/:boardId/operations
    POST   /boards/:boardId/operations

REST and WebSocket operations must use the same application command handlers.

Use WebSocket as the primary transport for interactive editing.

### Permissions

    GET    /boards/:boardId/permissions
    POST   /boards/:boardId/permissions
    PATCH  /boards/:boardId/permissions/:userId
    DELETE /boards/:boardId/permissions/:userId

    POST   /boards/:boardId/share-links
    DELETE /boards/:boardId/share-links/:linkId

### Comments

    GET    /boards/:boardId/comment-threads
    POST   /boards/:boardId/comment-threads
    GET    /comment-threads/:threadId
    POST   /comment-threads/:threadId/comments
    POST   /comment-threads/:threadId/resolve
    POST   /comment-threads/:threadId/reopen

    PATCH  /comments/:commentId
    DELETE /comments/:commentId

### Assets

    POST   /assets/upload-url
    POST   /assets/:assetId/complete
    GET    /assets/:assetId
    GET    /assets/:assetId/download-url
    DELETE /assets/:assetId

### History

    GET    /boards/:boardId/history
    GET    /boards/:boardId/snapshots
    POST   /boards/:boardId/snapshots
    POST   /boards/:boardId/snapshots/:snapshotId/restore

### Templates

    GET    /templates
    GET    /templates/:templateId
    POST   /templates
    POST   /templates/:templateId/create-board

### Notifications

    GET    /notifications
    GET    /notifications/unread-count
    PATCH  /notifications/:notificationId/read
    POST   /notifications/read-all

### API Requirements

- Consistent HTTP status codes.
- Global validation pipe.
- Global exception filter.
- Structured error responses.
- Machine-readable error codes.
- Request correlation IDs.
- Authentication guards.
- Authorization policies.
- API versioning.
- Pagination.
- Swagger documentation.

Use HTTP 409 for conflicting element versions.

Define an equivalent structured error contract for WebSocket operations.

---

## 21. Frontend Architecture

Use TanStack Start as the primary frontend framework.

Use feature-based architecture.

    apps/web/src/
    ├── routes/
    ├── features/
    │   ├── auth/
    │   ├── workspaces/
    │   ├── boards/
    │   ├── canvas/
    │   ├── collaboration/
    │   ├── sharing/
    │   ├── comments/
    │   ├── assets/
    │   ├── history/
    │   ├── templates/
    │   └── notifications/
    ├── components/
    │   ├── ui/
    │   ├── layouts/
    │   └── common/
    ├── stores/
    ├── hooks/
    ├── services/
    ├── lib/
    ├── providers/
    └── styles/

### Canvas Feature Structure

    features/canvas/
    ├── components/
    │   ├── editor/
    │   ├── toolbar/
    │   ├── layers/
    │   ├── elements/
    │   ├── minimap/
    │   ├── context-menu/
    │   └── properties-panel/
    ├── tools/
    ├── hooks/
    ├── stores/
    ├── services/
    ├── operations/
    ├── types/
    └── utils/

### Application Routes

    /login
    /register
    /forgot-password
    /reset-password

    /dashboard
    /workspaces
    /workspaces/$workspaceId
    /workspaces/$workspaceId/boards
    /workspaces/$workspaceId/members
    /workspaces/$workspaceId/settings

    /boards/$boardId

    /templates
    /favorites
    /recent
    /settings/profile
    /settings/security

### SSR Requirements

Use SSR for:

- Authentication pages.
- Dashboard.
- Workspace pages.
- Board lists.
- Templates.
- Board metadata.

The interactive canvas must be initialized only in the browser.

Do not access browser APIs during SSR.

Use request-scoped QueryClient instances during server rendering.

Forward authentication cookies securely to the backend when performing authenticated SSR requests.

The NestJS backend remains the source of truth for authentication and authorization.

Do not duplicate business logic in TanStack Start server functions.

---

## 22. Frontend State Management

Separate remote server state from interactive editor state.

### TanStack Query

Use TanStack Query for:

- User profile.
- Workspaces.
- Workspace members.
- Board lists.
- Board metadata.
- Comments.
- Permissions.
- Templates.
- Notifications.
- Assets.
- Initial canvas snapshot.

Implement:

- Query factories.
- Mutation factories.
- Cache invalidation.
- Prefetching.
- SSR hydration.
- Error handling.
- Optimistic updates for appropriate CRUD operations.

### Zustand

Use Zustand for high-frequency interactive canvas state.

Store:

- Canvas elements indexed by ID.
- Selected elements.
- Active tool.
- Viewport position.
- Zoom level.
- Dragging state.
- Resizing state.
- Drawing state.
- Clipboard.
- Undo stack.
- Redo stack.
- Remote cursors.
- Remote selections.
- Pending operations.
- Last applied board revision.

After loading an initial snapshot, the Zustand canvas store should be the active client-side editor model.

Do not maintain two competing editable canvas states in Zustand and TanStack Query.

### Store Separation

- useCanvasStore
- useViewportStore
- useSelectionStore
- useToolStore
- useHistoryStore
- useCollaborationStore
- useClipboardStore

Use selectors to prevent unnecessary component rerenders.

---

## 23. Canvas Engine

Use Konva.js and React Konva.

Implement the rendering engine independently from the backend domain model.

### Layer Structure

    Stage
    ├── BackgroundLayer
    ├── GridLayer
    ├── ElementsLayer
    ├── ConnectorsLayer
    ├── SelectionLayer
    ├── CollaborationLayer
    └── InteractionLayer

Preserve deterministic visual element ordering.

### Infinite Canvas

Implement:

- Unlimited logical working area.
- Positive and negative world coordinates.
- Panning.
- Mouse wheel zoom.
- Zoom relative to cursor.
- Zoom in.
- Zoom out.
- Zoom to fit.
- Reset zoom.
- Configurable zoom limits.
- Grid background.
- Minimap.

The canvas must not create an infinitely large HTML canvas.

Render a viewport over a logically unbounded coordinate system.

### Coordinate Systems

Distinguish between:

- Screen coordinates.
- World coordinates.
- Element-local coordinates.

Example transformation:

    screenX = worldX * zoom + viewportX
    screenY = worldY * zoom + viewportY

Inverse transformation:

    worldX = (screenX - viewportX) / zoom
    worldY = (screenY - viewportY) / zoom

Implement reusable coordinate transformation functions in the canvas-engine package.

### Selection

Support:

- Single selection.
- Multi-selection.
- Rectangle selection.
- Shift-click selection.
- Selection bounding box.
- Selected element highlighting.
- Select all.
- Clear selection.

### Transformations

Support:

- Dragging.
- Resizing.
- Rotating.
- Aspect ratio preservation.
- Multi-element movement.
- Snap to grid.
- Snap to nearby elements.
- Alignment guides.

### Element Ordering

Support:

- Bring to front.
- Send to back.
- Bring forward.
- Send backward.

Use a sortable order key strategy.

Define deterministic comparison and a rebalance mechanism when ordering keys become too long.

### Groups and Frames

Support:

- Grouping selected elements.
- Ungrouping elements.
- Moving an entire group.
- Creating frames.
- Frame titles.
- Frame-based exports.

Advanced nested transformations can be implemented after the initial editor is stable.

---

## 24. Editor Tools

Implement a tool-based architecture.

### Tools

- SelectTool
- HandTool
- StickyNoteTool
- TextTool
- RectangleTool
- EllipseTool
- LineTool
- ArrowTool
- ConnectorTool
- PenTool
- EraserTool
- ImageTool
- FrameTool
- CommentTool

Each tool should encapsulate its interaction behavior.

Example contract:

    interface CanvasTool {
      id: string;

      onPointerDown(context: ToolContext): void;

      onPointerMove(context: ToolContext): void;

      onPointerUp(context: ToolContext): void;

      onKeyDown?(context: KeyboardContext): void;

      onActivate?(): void;

      onDeactivate?(): void;
    }

Avoid implementing all editor behavior inside one React component.

Use an explicit interaction state machine for complex editor behavior.

Example states:

- IDLE
- SELECTING
- PANNING
- DRAGGING
- RESIZING
- ROTATING
- DRAWING
- EDITING_TEXT
- CONNECTING_ELEMENTS

Text editing should use an accessible HTML input or textarea overlay positioned over the canvas element.

---

## 25. Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| V | Selection tool |
| H | Hand tool |
| N | Sticky note |
| T | Text tool |
| R | Rectangle tool |
| O | Ellipse tool |
| P | Pen tool |
| L | Line tool |
| F | Frame tool |
| C | Comment tool |
| Space + Drag | Pan canvas |
| Ctrl/Cmd + Z | Undo |
| Ctrl/Cmd + Shift + Z | Redo |
| Ctrl/Cmd + C | Copy |
| Ctrl/Cmd + V | Paste |
| Ctrl/Cmd + D | Duplicate |
| Ctrl/Cmd + A | Select all |
| Ctrl/Cmd + G | Group |
| Ctrl/Cmd + Shift + G | Ungroup |
| Delete | Delete selected elements |
| Escape | Cancel current action |
| Arrow keys | Move selected elements |

Do not trigger canvas shortcuts while the user is editing text or interacting with form inputs.

---

## 26. User Interface and UX

Create a modern, polished and intuitive interface.

### Dashboard

The dashboard should contain:

- Workspace selector.
- Recent boards.
- Favorite boards.
- Board search.
- Board thumbnails.
- Board creation button.
- Template gallery.
- Workspace navigation.
- User profile menu.
- Notifications.

### Board Editor Layout

    ┌──────────────────────────────────────────────────────┐
    │ Logo  Board Name        Users       Share    Export │
    ├─────┬────────────────────────────────────────┬───────┤
    │     │                                        │       │
    │  V  │                                        │       │
    │  H  │         INFINITE CANVAS                │ Props │
    │  N  │                                        │ Panel │
    │  T  │      Notes, Shapes, Diagrams            │       │
    │  R  │                                        │       │
    │  P  │                                        │       │
    │  C  │                                        │       │
    │     │                                        │       │
    ├─────┴────────────────────────────────────────┴───────┤
    │ Undo / Redo               Minimap       Zoom Controls│
    └──────────────────────────────────────────────────────┘

### Top Navigation

- Board name.
- Breadcrumbs.
- Saving status.
- Connection status.
- Connected users.
- User avatars.
- Share button.
- Export button.
- Board settings.

### Left Toolbar

- Selection.
- Hand.
- Sticky notes.
- Text.
- Shapes.
- Connectors.
- Drawing.
- Images.
- Frames.
- Comments.

### Properties Panel

Display contextual properties based on selected elements:

- Background color.
- Stroke color.
- Font size.
- Font family.
- Alignment.
- Opacity.
- Dimensions.
- Rotation.
- Layer ordering.
- Locking.

### Floating Contextual Toolbar

Display actions near selected elements:

- Change color.
- Duplicate.
- Delete.
- Lock.
- Group.
- Add comment.

### General Requirements

- Light and dark themes.
- Loading skeletons.
- Toast notifications.
- Empty states.
- Confirmation dialogs.
- Accessible UI components.
- Tooltips.
- Smooth but lightweight animations.
- Responsive dashboard.
- Desktop-first board editor.
- Basic tablet interaction support.

Use drag and drop where it improves the user experience.

Use dnd-kit for DOM-based interactions such as reordering lists and dragging assets from panels.

Use the canvas engine for graphical element dragging.

---

## 27. Redis Strategy

Use Redis for:

- User presence.
- Transient collaboration state.
- Cache.
- Rate limiting.
- Short-lived authorization cache where appropriate.
- Distributed Socket.IO adapter when scaling horizontally.

Example keys:

    presence:board:{boardId}:{connectionId}
    cache:workspace:{workspaceId}
    cache:board:{boardId}
    rate-limit:user:{userId}
    rate-limit:socket:{connectionId}

Requirements:

- Use appropriate TTL values.
- Define explicit cache invalidation policies.
- Invalidate access-related cache entries when permissions change.
- Do not use Redis as the permanent source of truth for canvas content.
- Do not rely on Redis Pub/Sub for durable event delivery.

The MVP should support one backend instance.

Horizontal scaling may be implemented later using a compatible Socket.IO adapter and appropriate load-balancing configuration.

---

## 28. Transactional Outbox

Implement the Transactional Outbox Pattern for reliable business events.

Example model:

    OutboxEvent
    - id
    - eventType
    - aggregateId
    - aggregateType
    - payload
    - metadata
    - status
    - attempts
    - nextRetryAt
    - createdAt
    - processedAt
    - lastError

### Requirements

- Persist required events in the same transaction as domain changes.
- Use a background outbox processor.
- Implement exponential backoff.
- Implement maximum retry limits.
- Support failed event inspection.
- Make consumers idempotent.
- Support correlationId and causationId.

Use it primarily for:

- Invitations.
- Notifications.
- Permission changes.
- Board lifecycle events.
- Asset cleanup.
- Reliable cross-module side effects.

Do not use the outbox as the primary mechanism for delivering high-frequency collaboration events.

Durable canvas synchronization must be based on persisted board operations and revision recovery.

---

## 29. Security

Implement security from the beginning.

### Requirements

- Argon2id password hashing.
- Short-lived access tokens.
- Refresh token rotation.
- HttpOnly authentication cookies.
- Secure cookies in production.
- CSRF protection.
- Strict CORS configuration.
- WebSocket Origin validation.
- Helmet security headers.
- REST and WebSocket rate limiting.
- DTO validation.
- Runtime WebSocket payload validation.
- Resource-level authorization.
- File upload validation.
- Request size limits.
- WebSocket message size limits.
- Secure environment variables.
- Audit logging for sensitive actions.
- Protection against IDOR.
- Protection against XSS.
- Safe handling of user-generated links.
- No secrets committed to Git.

Check board access for every persistent operation.

Do not rely only on frontend permission checks.

Do not trust client-provided:

- User identifiers.
- Roles.
- Workspace ownership.
- Element versions.
- Board revisions.
- File ownership.

Validate these values against authoritative backend state.

---

## 30. Performance Requirements

The editor should support an MVP target of:

- 5,000 elements per board.
- 10 simultaneous active editors.
- Responsive local dragging and panning.
- A target of 60 FPS on representative desktop hardware.
- Low-latency operation synchronization.

These values are initial performance targets, not guaranteed limits.

Validate them using repeatable benchmarks.

### Optimization Techniques

- Canvas viewport culling.
- Spatial indexing when necessary.
- Render only visible elements.
- Separate interactive rendering layers.
- Avoid React rerenders for every pointer movement.
- Use requestAnimationFrame.
- Batch element operations.
- Throttle WebSocket events.
- Optimize selectors.
- Lazy-load assets.
- Generate thumbnails.
- Use appropriate PostgreSQL indexes.
- Use connection pooling.
- Avoid serializing the entire canvas after every operation.

Add large-board stress tests.

Do not optimize prematurely before measuring actual bottlenecks.

---

## 31. Docker Infrastructure

All application components must run inside Docker containers.

The developer should not be required to install PostgreSQL, Redis or MinIO directly on the host machine.

### Docker Compose Services

- web
- api
- postgres
- redis
- minio
- minio-init
- migrate
- nginx

Optional future services:

- mailpit
- prometheus
- grafana
- otel-collector

### Development Requirements

- Hot reload.
- Bind-mounted source code.
- Persistent dependency volumes where appropriate.
- Persistent PostgreSQL volume.
- Persistent Redis volume if required by configuration.
- Persistent MinIO volume.
- Dedicated Docker network.
- Container health checks.
- Environment variable configuration.
- Automatic MinIO bucket initialization.
- Database migration service.

### Production Requirements

- Multi-stage Docker builds.
- Minimal runtime images.
- Non-root application users.
- Production dependencies only.
- Container restart policies.
- Health checks.
- Graceful shutdown.
- Database backups.
- Object storage backups.
- No public PostgreSQL or Redis ports.
- HTTPS configuration.
- Secure secret injection.

### Nginx Routing

    /                 -> web:3000
    /api/             -> api:4000
    /socket.io/       -> api:4000
    /storage/         -> minio gateway or configured S3 endpoint

Configure WebSocket upgrade headers.

Use a consistent externally accessible S3 endpoint for presigned URLs.

### Development Commands

Start development environment:

    docker compose -f docker-compose.yml \
      -f docker-compose.dev.yml up --build

Run migrations:

    docker compose run --rm migrate

Run database seed:

    docker compose exec api pnpm db:seed

Run backend tests:

    docker compose exec api pnpm test

Run frontend tests:

    docker compose exec web pnpm test

### Environment Variables

    NODE_ENV=development

    API_PORT=4000
    WEB_PORT=3000

    DATABASE_URL=
    REDIS_URL=

    JWT_ACCESS_SECRET=
    ACCESS_TOKEN_TTL=
    REFRESH_TOKEN_TTL=

    S3_INTERNAL_ENDPOINT=
    S3_PUBLIC_ENDPOINT=
    S3_ACCESS_KEY=
    S3_SECRET_KEY=
    S3_BUCKET=
    S3_REGION=

    WEB_URL=
    API_URL=
    WS_URL=

Provide a complete .env.example file without production secrets.

---

## 32. Testing Strategy

### Backend Unit Tests

Test:

- Domain aggregates.
- Entities.
- Value objects.
- Domain policies.
- Command handlers.
- Query handlers.
- Domain services.
- Conflict resolution.

Use Jest.

Domain unit tests must not require a database or NestJS application instance.

### Backend Integration Tests

Use Testcontainers for PostgreSQL and Redis integration tests.

Test:

- Prisma repositories.
- Database transactions.
- Optimistic concurrency.
- Idempotency.
- Board revision ordering.
- Outbox processing.
- Permission policies.
- Authentication.
- Asset metadata persistence.

### Backend E2E Tests

Test:

- User registration.
- User authentication.
- Workspace creation.
- Board creation.
- Permission enforcement.
- Canvas operations.
- WebSocket authentication.
- WebSocket synchronization.

### Frontend Unit Tests

Use Vitest.

Test:

- Geometry calculations.
- Coordinate transformations.
- Snapping.
- Alignment.
- Connector calculations.
- Editor state.
- Undo and redo.
- Operation reconciliation.

### Frontend E2E Tests

Use Playwright.

Test:

- Authentication flow.
- Workspace creation.
- Board creation.
- Adding elements.
- Dragging elements.
- Resizing elements.
- Deleting elements.
- Sharing boards.
- Commenting.
- Reloading and restoring canvas state.

### Collaboration Test Scenarios

Use multiple independent browser contexts.

Verify that:

1. User A creates an element.
2. User B receives the element in real time.
3. User A moves the element.
4. User B sees the updated position.
5. Both users update independent elements successfully.
6. Both users modify the same element and conflict handling works.
7. User B disconnects.
8. User A performs additional operations.
9. User B reconnects.
10. Missing operations are recovered.
11. Both clients converge to the same state.

Additional scenarios:

- Duplicate operation submission.
- Lost acknowledgements.
- Out-of-order events.
- Permission revocation during an active connection.
- Unauthorized WebSocket room access.
- Server restart.
- Snapshot fallback.
- Undo after a remote modification.

---

## 33. Observability

Implement structured logging using Pino.

Include:

- requestId
- correlationId
- userId
- workspaceId
- boardId
- operationId
- operationType
- executionTime
- errorCode

Do not log:

- Passwords.
- Access tokens.
- Refresh tokens.
- Private board content.
- Sensitive authentication data.

### Health Endpoints

    GET /health/live
    GET /health/ready

### Metrics

- HTTP request duration.
- HTTP error rate.
- Active WebSocket connections.
- Active boards.
- Operations per second.
- Operation processing duration.
- Operation conflict rate.
- Duplicate operation count.
- Database query duration.
- Reconnection count.
- Outbox processing failures.

Introduce OpenTelemetry, Prometheus and Grafana when the core application is stable.

---

## 34. CI/CD

Use GitHub Actions.

### Continuous Integration

Every pull request must execute:

- Dependency installation.
- Formatting validation.
- ESLint.
- TypeScript type checking.
- Unit tests.
- Integration tests.
- Build verification.
- Docker image build verification.

### Continuous Deployment

Prepare a production deployment workflow that:

- Builds Docker images.
- Tags images with commit SHA.
- Pushes images to a container registry.
- Runs database migrations.
- Deploys the application.
- Verifies health checks.

Database migrations must be reviewed for backward compatibility.

Prepare a rollback strategy.

Use GitHub Actions secrets for deployment credentials.

---

## 35. Implementation Roadmap

Implement the application incrementally.

Do not generate the entire application in one unverified implementation step.

### Phase 1 – Project Foundation

- Initialize pnpm monorepo.
- Configure Turborepo.
- Create NestJS v12 application.
- Create TanStack Start application.
- Configure PostgreSQL.
- Configure Prisma.
- Configure Redis.
- Configure Docker Compose.
- Configure Nginx.
- Configure shared packages.
- Configure linting and formatting.
- Configure testing.
- Add health checks.
- Add README documentation.

### Phase 2 – Authentication

- User domain.
- Registration.
- Login.
- Logout.
- Refresh token rotation.
- Session management.
- Authentication guards.
- Protected frontend routes.
- User profile.

### Phase 3 – Workspaces and Boards

- Workspace management.
- Workspace membership.
- Board management.
- Dashboard.
- Board list.
- Board creation.
- Favorite boards.
- Basic board permissions.

### Phase 4 – Core Canvas Engine

- Infinite canvas.
- Coordinate transformations.
- Panning.
- Zooming.
- Grid.
- Selection.
- Sticky notes.
- Text.
- Basic shapes.
- Dragging.
- Resizing.
- Rotation.
- Element deletion.
- Element ordering.

Initially validate canvas behavior using local editor state.

### Phase 5 – Canvas Persistence

- CanvasElement aggregate.
- Prisma persistence.
- Repository implementations.
- Canvas commands.
- Canvas queries.
- Initial canvas snapshots.
- Operation batches.
- Autosave.
- Element versioning.
- Board revision tracking.
- Idempotency.

### Phase 6 – Real-Time Collaboration

- Socket.IO gateway.
- Board rooms.
- Real-time operations.
- Operation acknowledgements.
- Remote cursors.
- User presence.
- Remote selections.
- Conflict detection.
- Reconnection.
- Operation replay.
- Snapshot fallback.

### Phase 7 – Advanced Editor

- Connectors.
- Freehand drawing.
- Grouping.
- Frames.
- Copy and paste.
- Duplicate elements.
- Undo and redo.
- Alignment.
- Snapping.
- Minimap.
- Keyboard shortcuts.
- Properties panel.

### Phase 8 – Sharing and Comments

- Board invitations.
- Board-specific roles.
- Share links.
- Comment threads.
- Comment replies.
- Mentions.
- Notifications.

### Phase 9 – Assets and Templates

- MinIO integration.
- Image uploads.
- Image elements.
- Board templates.
- Template gallery.
- Creating boards from templates.
- Board thumbnails.

### Phase 10 – History and Export

- Board operation history.
- Historical snapshots.
- Snapshot restoration.
- PNG export.
- JSON export.
- Background processing where necessary.

### Phase 11 – Production Readiness

- Security review.
- Performance optimization.
- Collaboration stress tests.
- Database optimization.
- Monitoring.
- Logging.
- CI/CD.
- Backup strategy.
- Production Docker configuration.

---

## 36. MVP Scope

The first production-capable MVP must include:

- User registration and authentication.
- Workspace management.
- Board management.
- Basic board permissions.
- Infinite canvas.
- Panning and zooming.
- Sticky notes.
- Text elements.
- Basic shapes.
- Dragging.
- Resizing.
- Element deletion.
- Element persistence.
- Real-time collaboration.
- Live cursors.
- User presence.
- Operation idempotency.
- Conflict detection.
- Reconnection.
- Basic undo and redo.
- PNG export.
- Docker-based development environment.

Do not block the MVP on advanced features.

### Features Outside the Initial MVP

- Full CRDT synchronization.
- Offline-first editing.
- Character-level collaborative text editing.
- Video conferencing.
- Voice chat.
- AI-generated diagrams.
- Plugin marketplace.
- Billing and subscriptions.
- Enterprise SSO.
- Advanced UML editor.
- Voting sessions.
- Presentation mode.
- Complex mind map layouts.
- Horizontal backend scaling.
- Native mobile applications.

---

## 37. Coding Standards

### General Rules

- Use TypeScript strict mode.
- Avoid any.
- Use explicit types at application boundaries.
- Prefer composition over inheritance.
- Apply SOLID principles.
- Keep functions focused.
- Use consistent naming conventions.
- Avoid unnecessary abstractions.
- Avoid premature optimization.
- Avoid circular dependencies.
- Document important architectural decisions.

### Backend Rules

- Controllers must remain thin.
- WebSocket gateways must remain thin.
- Business logic belongs in the domain or application layer.
- Use dependency injection.
- Define repository interfaces.
- Implement persistence mappers.
- Do not expose Prisma entities directly.
- Do not expose domain entities directly through APIs.
- Keep transaction boundaries explicit.
- Use domain-specific exceptions.
- Map domain exceptions to transport-specific errors.

### Frontend Rules

- Use reusable components.
- Use feature-based architecture.
- Separate rendering from business and interaction logic.
- Avoid large monolithic React components.
- Use TanStack Query for remote state.
- Use Zustand for interactive editor state.
- Use Zod for frontend runtime validation.
- Use TanStack Form for forms.
- Avoid duplicating backend business rules as authoritative validation.

---

## 38. Architecture Decision Records

Create ADR documents inside:

    docs/adr/

Required initial ADRs:

- ADR-001 – Monorepo with Turborepo and pnpm.
- ADR-002 – Modular Monolith Architecture.
- ADR-003 – Domain-Driven Design and Clean Architecture.
- ADR-004 – CQRS with NestJS.
- ADR-005 – PostgreSQL and Prisma.
- ADR-006 – Konva.js as Canvas Rendering Engine.
- ADR-007 – Server-Authoritative Collaboration.
- ADR-008 – WebSocket Communication with Socket.IO.
- ADR-009 – Optimistic Concurrency Control.
- ADR-010 – Canvas Operations and Revision Tracking.
- ADR-011 – Frontend State Management.
- ADR-012 – Redis Cache and Presence.
- ADR-013 – S3-Compatible Asset Storage.
- ADR-014 – Authentication and Authorization.
- ADR-015 – Transactional Outbox.
- ADR-016 – Deferred CRDT and Offline-First Support.

Each ADR must contain:

- Title.
- Status.
- Context.
- Decision.
- Alternatives.
- Consequences.

---

## 39. Definition of Done

A feature is considered complete only when:

- Business requirements are implemented.
- Domain rules are validated.
- Authorization is implemented.
- Input validation is implemented.
- Error handling is implemented.
- Relevant unit tests are implemented.
- Relevant integration tests are implemented.
- API documentation is updated.
- Database migrations are included.
- TypeScript compilation passes.
- ESLint passes.
- Docker environment remains operational.
- No critical TODO placeholders remain.
- Documentation is updated.

---

## 40. Instructions for the AI Coding Agent

Act as a senior full-stack software engineer and software architect.

Implement this project according to the provided specification.

Follow these rules:

1. Create a detailed implementation plan before writing code.
2. Implement the project phase by phase.
3. Start with the monorepo and infrastructure foundation.
4. Do not skip architectural boundaries.
5. Do not replace required technologies without approval.
6. Verify dependency compatibility before installation.
7. Keep the application operational after each phase.
8. Write tests together with business logic.
9. Document important architectural decisions.
10. Prefer maintainable and production-ready solutions.
11. Do not introduce microservices prematurely.
12. Do not introduce Event Sourcing unless explicitly requested.
13. Do not implement unnecessary design patterns.
14. Do not place business logic inside controllers.
15. Do not use mock implementations as completed production features.
16. Use real PostgreSQL persistence.
17. Use Docker for all infrastructure dependencies.
18. Run tests and type checking after significant changes.
19. Report any failing tests or incomplete features.
20. Update the implementation checklist after each phase.
21. Record deviations from the specification in ADRs.
22. Do not claim successful verification unless checks were actually executed.

Maintain the following documentation files:

    README.md
    AGENTS.md
    docs/IMPLEMENTATION_PLAN.md
    docs/ARCHITECTURE.md
    docs/DOMAIN_MODEL.md
    docs/DATABASE.md
    docs/API.md
    docs/WEBSOCKET_PROTOCOL.md
    docs/PROGRESS.md

The final result must be a maintainable, testable and extensible collaborative whiteboard application that can be started using Docker Compose.
