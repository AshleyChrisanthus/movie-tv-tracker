# Issue #82: Dedicated IGDB Proxy Worker, Rich Metadata Schema & Programmatic Series Hierarchy Engine

**Status:** Completed (Games v2 — Part 1 of 3)

## Summary
Extracted a dedicated standalone IGDB proxy Cloudflare Worker (`server/cloudflare-igdb-worker.js`) so IGDB updates can be deployed independently of the shared Cloud Sync Worker, expanded IGDB API v4 field coverage, added offline game series caching, and built a programmatic bi-directional game series hierarchy engine.

## Changes
- `server/cloudflare-igdb-worker.js` *(new)*: IGDB-only Cloudflare Worker with optional KV token cache (`IGDB_CACHE` / `SYNC_VAULTS`) and seamless in-memory fallback.
- `server/cloudflare-sync-worker.js`: Kept IGDB field constants (`IGDB_SEARCH_FIELDS`, `IGDB_GAME_FIELDS`, `IGDB_GROUP_FIELDS`, `IGDB_COLLECTION_FIELDS`) in parity; `/api/vault/*` routes untouched.
- `src/types/media.ts`, `src/types/api.ts`: Added `GameTypeCategory`, `GameRelationKind`, `GamePlaytimeTarget`, `GameRelatedEntry`, `GameSimilarEntry`, `GameStoreLink`, `GameTrailer`, `GamePlatformReleaseDate`, `GameMultiplayerSummary`, `IGDBGameRef`, `IGDBRelatedCollection`, and rich optional fields on `MediaItem` & `MediaSearchResult`.
- `src/db/gameSeriesCache.ts` *(new)*: Offline-first LRU series cache (40 entries, 24h soft TTL) via Dexie `settings` (`igdb_series_cache_v1`) plus `updateGameExtras()` for `playtimeTarget` and `completedDlcIds` without altering `src/db/index.ts`.
- `src/services/api.ts`: Rich normalization in `normalizeIGDBGame`, cached `fetchIGDBFranchise` with `relatedCollections`, and enriched `syncGameMetadata` / `fetchFullMediaDetails` preserving all user-owned tracking fields.
- `src/utils/gameSeries.ts` *(new)*: Bi-directional hierarchy builder (`buildGameSeriesHierarchy`), variant-aware library status resolver (`getGameSeriesWithLibraryStatus`), `getNextSeriesGame`, `matchGameToLibrary`, and `createMediaItemFromIGDBGame`.
- `tests/tier1-features/igdb-games-provider.test.js`, `tests/tier1-features/game-series-hierarchy.test.js` *(new)*, `tests/run-all.js`: Added comprehensive coverage for standalone worker, rich normalization, offline cache, GTA/Witcher series nesting, cycle safety, and variant matching.

## Verification
- `npm run typecheck`: passed (`tsc --noEmit`, exit 0)
- `npx oxlint` on all Issue #82 files: 0 errors (3 pre-existing warnings in untouched lines of `src/services/api.ts`)
- `node --import ./tests/helpers/loader-hook.mjs --test tests/tier1-features/game-series-hierarchy.test.js tests/tier1-features/igdb-games-provider.test.js`: **17/17 passing**
