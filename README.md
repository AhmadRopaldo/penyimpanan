# Simpan-Ku — Personal Cloud Storage

Simpan-Ku is a mobile-first, two-layer secured personal cloud storage platform built with React, TypeScript, Tailwind CSS, Express, Firebase Authentication, and Cloud Firestore.

## Key Capabilities

- **Two-Layer Security Architecture**:
  - **Layer 1 (Account Authentication)**: Firebase Authentication (Google Sign-In, Email/Password registration, email verification gate, password reset, active device session tracking & revocation).
  - **Layer 2 (Private Vault Verification)**: Server-side `scrypt`-hashed 6-digit PIN, RFC 6238 TOTP Authenticator support (QR provisioning), one-time recovery code, temporary lockout after 5 failed attempts, inactivity auto-lock, and manual lock.
- **Protected Media Delivery**: Photos, videos, and vault-protected items are stored outside web-accessible directories (`./storage_vault/<uid>/`) with optional AES-256-CTR encryption at rest (`STORAGE_ENCRYPTION_KEY`) and require both a verified Firebase ID token and an active, unrevoked server-signed Vault token/ticket.
- **Resumable Chunked Uploads**: Real `XMLHttpRequest` progress tracking, 2 MB chunked upload sessions, pause/resume/retry, SHA-256 duplicate detection, executable/SVG/HTML upload blocking, and storage quota enforcement (configurable up to 1 TB).
- **Photo & Video Galleries**: Month/year grouping, albums, multi-select, fullscreen pinch/zoom/swipe image viewer, and HTML5 video player with HTTP 206 byte-range seeking, playback speed, Picture-in-Picture, fullscreen, and resume playback.
- **Progressive Web App (PWA)**: Installable manifest, custom PNG/SVG icons, offline banner, and Workbox service worker configured with `NetworkOnly` for `/api/*` so protected media and tokens are never cached offline.

## Setup & Installation

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure environment variables based on `.env.example`:
   - `STORAGE_ENCRYPTION_KEY`: 64-character hex string (32 bytes) for AES-256-CTR encryption at rest.
   - `VAULT_TOKEN_SECRET`: Secret key for signing short-lived Layer-2 vault tokens and media streaming tickets.
   - `MAX_STORAGE_QUOTA_BYTES`: Maximum user quota cap (default `1099511627776` = 1 TB).
3. Firebase Console Configuration:
   - Google Sign-In is provisioned automatically.
   - If using Email/Password login, enable **Email/Password** under **Firebase Console → Authentication → Sign-in method**.
   - Deploy `firestore.rules` and `storage.rules`.
4. Development:
   ```bash
   npm run dev
   ```
5. Production Build & Start:
   ```bash
   npm run build
   npm start
   ```

## Security Testing Checklist

- [x] Unauthenticated requests to `/api/vault/*`, `/api/upload/*`, `/api/media/*` rejected with `401`.
- [x] Cross-account access blocked in both `firestore.rules` (`ownerId == request.auth.uid`) and Express handlers (`record.ownerId !== uid`).
- [x] Direct media URLs and thumbnails enforce `X-Vault-Token` or short-lived session-bound streaming tickets (`403 VAULT_LOCKED`).
- [x] Manual/auto-lock immediately revokes active server vault sessions, invalidating any existing stream tickets.
- [x] 5 consecutive invalid PIN/TOTP attempts trigger a 5-minute server-side lockout (`423 VAULT_LOCKED_OUT`).
- [x] Executable, script, HTML, and SVG uploads blocked via extension allowlist and magic-byte inspection.
- [x] Path traversal blocked via `path.resolve` + trailing `path.sep` directory confinement.
- [x] Rate limiting applied to vault verification and chunk upload endpoints.
