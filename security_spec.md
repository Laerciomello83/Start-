# Firestore Security Specification

## 1. Data Invariants
1. Every catalog item (`contents`), bot config (`bot_configs`), and search log (`search_history`) resides under `/users/{userId}/...` and must have `ownerId == request.auth.uid == userId`.
2. Unauthenticated or unverified-email users cannot read or write any Firestore document.
3. Document IDs (`userId`, `contentId`, `configId`, `historyId`) must match `^[a-zA-Z0-9_-]+$` and be <= 128 chars.
4. Every string field enforces explicit `.size()` bounds matching `firebase-blueprint.json`.
5. `created_at`, `updated_at`, and `timestamp` must match `request.time` on creation; `created_at` and `ownerId` are immutable on update.
6. Only `MOVIE`, `SERIES`, `DORAMA`, `CHANNEL` are allowed for `Content.type`; only `telegram`, `simulator` are allowed for `SearchHistory.source`.

## 2. Adversarial Payloads Blocked
1. Unauthenticated read/list on `/users/{uid}/contents` -> `PERMISSION_DENIED`.
2. Cross-tenant read/write (`auth.uid != userId`) -> `PERMISSION_DENIED`.
3. Spoofed `ownerId` in payload (`incoming().ownerId != request.auth.uid`) -> `PERMISSION_DENIED`.
4. Shadow field injection (`isAdmin: true` or extra key) -> blocked by `keys().hasOnly(...)`.
5. Oversized `title` (> 200 chars) or `m3u_url` (> 2048 chars) -> `PERMISSION_DENIED`.
6. Invalid `Content.type` (`"PODCAST"`) -> `PERMISSION_DENIED`.
7. Client-forged `created_at` or `timestamp` != `request.time` -> `PERMISSION_DENIED`.
8. Mutating `ownerId` or `created_at` during update -> `PERMISSION_DENIED`.
9. Malicious oversized document ID (> 128 chars or invalid chars) -> blocked by `isValidId()`.
10. Unverified email admin spoof (`email_verified == false`) -> `PERMISSION_DENIED`.
11. Negative `season`, `episode`, or `results_count` -> `PERMISSION_DENIED`.
12. Unscoped list query attempt without owner match -> `PERMISSION_DENIED`.
