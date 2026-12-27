# Issue #86: Prevent Worker CPU Limit Errors & Keep Re-Fetchable IGDB Display Cache Local-Only

**Status:** Completed

## Summary
Resolved `PUT /api/vault/:vaultId` HTTP `503` errors (`Worker exceeded CPU time limit` on Cloudflare Free Tier's 10 ms CPU cap, surfaced in Chrome as `Failed to fetch` due to missing CORS headers on Cloudflare-generated 503 responses) by optimizing the Worker vault path and preventing bulky re-fetchable IGDB display caches from triggering or bloating cloud sync payloads.

## Changes
- `src/services/cloudSync/merger.ts`:
  - Exported `stripLocalOnlyMediaFields(item)` omitting bulky re-fetchable IGDB cache fields (`screenshots`, `artworks`, `similarGames`, `relatedGames`, `trailers`, `storeLinks`, `platformReleaseDates`) while preserving all user-owned tracking data, `completedDlcIds`, `playtimeTarget`, `gameCollections`, `gameFranchises`, ratings, and notes.
  - Updated `mergeTwoMediaItems` to retain local-only fields when a newer stripped remote copy arrives.
  - Updated `hasRemoteChanges` media diff to compare stripped items so local-only fields never cause redundant uploads.
- `src/services/cloudSync/syncManager.ts`:
  - Added `'igdb_series_cache_v1'` to `LOCAL_ONLY_SETTINGS_KEYS` so caching game series never marks local state dirty or triggers background sync `PUT`s.
  - Mapped outbound `media` payloads through `stripLocalOnlyMediaFields` in `buildLocalPayload()` and `syncNow()` while preserving full objects locally in IndexedDB.
- `src/db/gameSeriesCache.ts`: Persisted `igdb_series_cache_v1` directly via `db.settings.put(...)` (matching `startup_maintenance_state_v1`) instead of `setSetting()`, avoiding explicit `notifyLocalMutation()` calls.
- `server/cloudflare-sync-worker.js`:
  - Added raw `ArrayBuffer` SHA-256 ETag hashing and a `>= 256 KiB` zero-parse head/tail fast path on `PUT /api/vault/:vaultId`, eliminating redundant `JSON.parse` / `JSON.stringify` / `TextEncoder` copies.
  - Added `If-Match` to `Access-Control-Allow-Headers` (keeping `Access-Control-Expose-Headers: ETag` for existing Worker contract parity).
- `tests/tier1-features/e2ee-cloud-sync-qr-pairing.test.js`: Added regression test covering stripping, local-only preservation on merge, `hasRemoteChanges: false`, and `igdb_series_cache_v1` dirty-hook exclusion.

## Verification
- `npm run typecheck`: passed (`tsc --noEmit`, exit 0)
- `npx oxlint` on changed files: 0 errors
- `npm test`: passed
- `npm run build`: passed (standalone `index.html` + cache-busted `public/sw.js`)
