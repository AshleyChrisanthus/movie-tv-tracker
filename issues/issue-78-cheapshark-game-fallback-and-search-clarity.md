# Issue #78: CheapShark Zero-Key PC Game Search & SearchModal Clarity

**Status:** Completed

## Summary
1. **Types (`src/types/media.ts`, `src/types/api.ts`)**
   - Widened `MediaSource` with `'cheapshark'` and added `GameSearchProvider = 'igdb' | 'cheapshark'`.
   - Widened `FallbackNotice.provider` with `'igdb'` and exported `CheapSharkGameResult`.
2. **CheapShark Provider & Routing (`src/services/api.ts`)**
   - Added `searchCheapSharkGames(query, limit)` querying `https://www.cheapshark.com/api/1.0/games` (free, zero API key, native browser CORS, PC-only & minimal metadata).
   - Added `gameProvider?: GameSearchProvider` to `SearchMediaOptions`.
   - Routed `typeFilter: 'game'` to CheapShark when `gameProvider === 'cheapshark'`, otherwise IGDB.
   - Routed `typeFilter: 'all'` with `includeGames: true` to IGDB when configured, otherwise automatically falling back to CheapShark (still zero game requests when `includeGames` is `false`).
   - Preserved `source: 'cheapshark'` and defaulted `platforms: ['PC']` / `selectedPlatform: 'PC'` in `fetchFullMediaDetails`.
3. **SearchModal UI Clarity (`src/components/SearchModal.tsx`)**
   - Auto-selected `cheapshark` on open when no IGDB Worker URL is configured (or `igdb` when configured).
   - On **`All Types`**: relabeled the switch to **`Include Games in All`** with an inline source tag (`IGDB` or `CheapShark • PC`) and plain explanation that it's off by default to save IGDB quota.
   - On **`Games`** tab: added a **`Source:`** selector pill matching Books/Audiobooks: **`IGDB (All Platforms)`** vs **`CheapShark (Free • PC Only)`**.
   - Updated the provider banner, IGDB error/empty states (with one-click **`Search CheapShark (Free • PC Only) instead`**), and distinct **`CheapShark • PC Only`** vs **`IGDB`** result badges.
4. **Tests (`tests/tier1-features/games-core-library.test.js`)**
   - Added coverage for CheapShark normalization, `includeGames: false` skipping both CheapShark & IGDB, `includeGames: true` falling back to CheapShark when unconfigured, `fetchFullMediaDetails` CheapShark handling, and SearchModal label assertions.

## Verification
- `npx oxlint src/types/media.ts src/types/api.ts src/services/api.ts src/components/SearchModal.tsx`: **0 errors** (8 pre-existing warnings)
- `npm run typecheck`: passed (`tsc --noEmit`, exit 0)
- `node --import ./tests/helpers/loader-hook.mjs --test tests/tier1-features/igdb-games-provider.test.js tests/tier1-features/games-core-library.test.js`: **14/14** passing
- `npm test`: **343/343** passing across 99 suites (exit 0)
- `npm run build`: passed (`dist/index.dev.html`, standalone `index.html`, and cache-busted `public/sw.js` / `dist/sw.js` -> `bingelog-9ba67888-97e72e`)
