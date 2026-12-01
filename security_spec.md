# Simpan-Ku Security Specification

## 1. Data Invariants
1. Every document in `users`, `folders`, `files`, `albums`, `notifications`, `securityLogs`, and `sessions` belongs strictly to a single authenticated and verified `ownerId` (`uid`).
2. Cross-account reads, queries (`list`), updates, and deletes are strictly denied at both Firestore security rules and Express API endpoints.
3. No document may carry shadow/extra fields beyond its schema (`keys().hasOnly(...)` on create, `affectedKeys().hasOnly(...)` on update).
4. Immutable ownership (`ownerId`, `uid`, `id`) and creation timestamps (`createdAt == request.time`) cannot be forged or modified after creation.
5. Parent folder references (`parentId` on `Folder`, `folderId` on `CloudFile`, `albumId` on `CloudFile`) must reference existing documents when non-empty.
6. Protected media (`photo`, `video`, or `isProtected: true`) binaries and thumbnails are never stored in Firestore or public directories; they are stored server-side outside `public/`/`dist/` and require both a valid Firebase Auth ID token and an active, non-revoked Layer-2 Private Vault token.

## 2. Adversarial Test Payloads ("Dirty Dozen")
1. **Cross-Account File Read**: User B attempts `get` on `/files/file_owned_by_A` -> `PERMISSION_DENIED`.
2. **Blanket Collection Scrape**: User B attempts `list` on `/files` without `where('ownerId', '==', B.uid)` -> `PERMISSION_DENIED`.
3. **Owner Spoofing on Create**: User A attempts to create `/files/f1` with `ownerId: "user_B"` -> `PERMISSION_DENIED`.
4. **Shadow Field Injection**: User A creates `/users/user_A` with extra field `isAdmin: true` -> `PERMISSION_DENIED`.
5. **Immutable Field Tampering**: User A updates `/files/f1` attempting to mutate `ownerId` or `createdAt` -> `PERMISSION_DENIED`.
6. **ID Poisoning**: User A writes to `/folders/<200-char-invalid$id>` -> `PERMISSION_DENIED`.
7. **Timestamp Forgery**: User A creates `/files/f1` with backdated `createdAt` not matching `request.time` -> `PERMISSION_DENIED`.
8. **Orphaned Folder Reference**: User A creates `/files/f1` with nonexistent `folderId: "missing_folder"` -> `PERMISSION_DENIED`.
9. **Quota Overflow Injection**: User A updates `/users/user_A` setting `quotaBytes: 999999999999999` (> 1 TB) -> `PERMISSION_DENIED`.
10. **Security Log Tampering**: User A attempts `update` on `/securityLogs/log_1` to alter `outcome` -> `PERMISSION_DENIED`.
11. **Unverified Email Write**: Unverified email user attempts to create `/files/f1` -> `PERMISSION_DENIED`.
12. **PII Leak on Users Collection**: User B attempts `get` on `/users/user_A` -> `PERMISSION_DENIED`.
