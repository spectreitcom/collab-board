# ADR-013 – S3-Compatible Asset Storage

- **Status:** Accepted — implemented ahead of Phase 9 (images, link preview pictures)
- **Date:** 2026-12-01

## Context

The editor accepts pasted, dropped and picked images, and link cards show preview pictures. Spec section 14 requires
MinIO as S3-compatible storage, metadata in PostgreSQL, presigned upload and download URLs, private buckets, type, size,
content and dimension validation, workspace quotas and cleanup of abandoned uploads. Images must load into the Konva
canvas without tainting it (PNG export reads the canvas pixels).

## Decision

- **Module `modules/assets`** owns the `Asset` aggregate (`PENDING` → `READY`) and the `assets` table. Authorization
  follows the asset's board through the published `BoardDirectory` port (Boards module): viewing needs board view
  access, uploading and deleting need edit access. Storage keys are derived from ids only
  (`workspaces/<ws>/boards/<board>/<asset>`), never from file names.
- **Upload:** `POST /api/v1/assets/uploads` checks permissions and the workspace quota (`ASSET_WORKSPACE_QUOTA_MB`,
  pending uploads count) and returns a **presigned POST** whose policy pins the key, the `Content-Type` and a size range
  (≤ 10 MB). The browser posts the file straight to storage. `POST /api/v1/assets/:id/complete` reads the stored bytes,
  detects the real type and dimensions (`image-size`), requires them to match the declared type and limits
  (≤ 10 000 px per side, ≤ 50 MP), records a SHA-256 checksum and marks the asset `READY`; invalid files are deleted.
- **Download:** `GET /api/v1/assets/:id/content` redirects (302) to a **presigned GET** URL. URLs are signed at the start
  of the hour and valid for two hours, so the URL is stable for an hour and browsers can cache the image.
- **Routing:** URLs are signed by the API for the internal endpoint (`S3_INTERNAL_ENDPOINT`, `http://minio:9000`) and
  rewritten to the public base (`S3_PUBLIC_ENDPOINT`, `WEB_URL` + `/storage`). Nginx strips `/storage` and forwards to
  MinIO with `Host: minio:9000` — the host the signature was computed for — so presigned downloads verify, the bucket
  stays private and everything is same-origin (no CORS, no tainted canvas). Responses from `/storage/` carry
  `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none'; sandbox`.
- **Cleanup:** `CleanupAbandonedUploadsCommand` removes uploads left `PENDING` for over an hour (scheduler,
  `ASSET_CLEANUP_INTERVAL_MS`; 0 disables it per instance).
- **Link previews** (`POST /api/v1/boards/:boardId/link-previews`, editors only) fetch page metadata server-side: oEmbed
  for allowlisted video providers (YouTube, Vimeo, Loom), Open Graph / meta tags otherwise; cached in Redis for 24 h.
  The preview picture is downloaded and stored as a verified asset of the board. **SSRF protection:** only `http(s)`,
  ports 80/443, no credentials; every DNS result must be a public unicast address (IPv4/IPv6 special-purpose ranges,
  IPv4-mapped and NAT64 addresses are checked), and the connection is pinned to the vetted address (no DNS rebinding);
  redirects (≤ 3) are re-vetted; 5 s timeout; 512 KB of HTML, 5 MB per image, decompressed sizes limited too. Failures
  degrade to a card with just the address.
- **Video embeds** store only `{ provider, videoId }`; the iframe URL is always derived (`videoEmbedUrl`), YouTube uses
  `youtube-nocookie.com`, and the iframe is sandboxed.

## Alternatives

- **Proxying uploads and downloads through the API** — simpler routing, but the API would carry all file traffic and
  the specification asks for presigned URLs.
- **A separate public storage host** (e.g. `storage.example.com`) — standard for S3, but needs CORS and `crossOrigin`
  images to keep the canvas untainted, plus an extra TLS host.
- **Presigned PUT** — cannot enforce a size limit at the storage side; POST policies can.
- **Fetching link previews in the browser** — impossible for most sites (CORS) and would leak the user's IP to every
  previewed site.

## Consequences

- Nginx and the API must agree on the internal storage host (`minio:9000`); changing it means changing both
  (`infrastructure/nginx/includes/routes.conf`).
- Until board content is persisted (Phase 5), images and preview pictures are stored, but the elements that reference
  them are not — cleanup of unreferenced assets (spec 14) comes with persistence, as do the remaining Phase 9 items
  (workspace asset listing, SVG/PDF support).
- Content validation reads image headers (type and dimensions), not full decoding; re-encoding (e.g. with `sharp`) can
  be added if needed.
- Link previews make outbound requests from the API; deployments need egress to the internet (or previews fall back to
  plain cards).
