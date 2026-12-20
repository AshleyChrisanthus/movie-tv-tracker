# Issue #75: Core `game` Media Type & Library UI

**Status:** Completed (Part 2 of 4 — depends on Issue #74)

## Summary
1. **Opt-In IGDB Gate in "All Types" Search (`src/services/api.ts`)**
   - Added `SEARCH_INCLUDE_IGDB_IN_ALL_SETTING_KEY = 'search_include_igdb_in_all'` and `includeGames?: boolean` on `SearchMediaOptions` (defaults to `false`).
   - `searchMedia(..., { typeFilter: 'all' })` now makes **zero** IGDB/Worker requests unless `includeGames: true` is explicitly passed, protecting IGDB and Cloudflare Worker rate limits during Movie/TV/Book searches.
   - `typeFilter: 'game'` continues to always query IGDB directly.
2. **Game Progress Persistence (`src/db/index.ts`)**
   - Added `updateGameProgress(mediaId, progress)` to clamp `hoursPlayed` (>= 0, 1 decimal) and `completionPercent` (0–100), auto-transition `plan_to_watch` → `watching` ("Playing") on progress, and auto-complete at `100%`.
   - Updated `updateMediaStatus(id, 'completed')` for `type === 'game'` to set `completionPercent: 100` and `watchedEpisodesCount: 1`.
3. **Search Modal (`src/components/SearchModal.tsx`)**
   - Added **Games** tab alongside All / TV / Movies / Books / Audiobooks.
   - Added accessible **`role="switch"` IGDB Games toggle** in the `All Types` toolbar (persisted via `search_include_igdb_in_all`, **off by default** to save rate limits).
   - Updated provider indicator banner, error banner with Settings shortcut, game result rows (developer, platform chips, IGDB badge, `Gamepad2` fallback), and `Playing` / `Plan to Play` / `Completed` quick-add buttons.
   - Preserved real backdrops when adding items (`item.backdropUrl || fullData.media.backdropUrl || item.posterUrl`), defaulted `selectedPlatform` when only 1 platform exists, and backfilled `igdbId` on existing match click.
4. **Manual Media Modal (`src/components/ManualMediaModal.tsx`)**
   - Added **Game** type option, game status labels (`Playing`, `Plan to Play`, `Completed`, `On Hold`, `Dropped`), and a **Game Information & Progress** panel (Platform, Developer, Publisher, Hours Played, Completion %).
5. **Filters, Search & Share Target (`src/components/FilterBar.tsx`, `src/components/mobile/MobileFilterChips.tsx`, `src/App.tsx`, `src/utils/shareTarget.ts`)**
   - Added **Games** filter tab/chip and adapted game status wording (`Playing`, `Plan to Play`, etc.).
   - Added `game` count to `mobileTypeCounts`, `developers`/`publishers` to `availableStudios` & studio filter, game metadata fields to `librarySearch`, and `+1h` quick increment handler in `handleQuickIncrement`.
   - Added IGDB (`igdb.com/games/...`) and Steam (`store.steampowered.com/app/...`) share target URL parsing as `mediaType: 'game'`.
6. **Cards, List View & Now In Progress Carousel (`src/components/MediaCard.tsx`, `src/components/MediaListView.tsx`, `src/components/mobile/NowInProgressCarousel.tsx`)**
   - Added `GAME_STATUS_CONFIG`, `Gamepad2` icons/badges, platform/developer subtitles, hours played / completion `%` progress bars, and `+1h` quick-log buttons.
   - Guarded movie-only blocks with `!isTv && !isBook && !isGame`.
7. **Tests**
   - Extended `tests/tier1-features/igdb-games-provider.test.js` to verify `includeGames: false` (default) skips IGDB even when configured and `includeGames: true` queries IGDB.
   - Added `tests/tier1-features/games-core-library.test.js` (registered in `tests/run-all.js`).
   - Updated exact substring assertions in `tests/tier1-features/semantic-media-cards.test.js` and `tests/tier1-features/wcag-accessibility.test.js` for the widened `!isTv && !isBook && !isGame` movie guard.

## Verification
- `npx oxlint src/services/api.ts src/db/index.ts src/utils/shareTarget.ts src/components/SearchModal.tsx src/components/ManualMediaModal.tsx src/components/FilterBar.tsx src/components/MediaCard.tsx src/components/MediaListView.tsx src/components/mobile/MobileFilterChips.tsx src/components/mobile/NowInProgressCarousel.tsx src/App.tsx`: **0 errors** (20 pre-existing warnings)
- `npm run typecheck`: passed (`tsc --noEmit`, exit 0)
- `node --import ./tests/helpers/loader-hook.mjs --test tests/tier1-features/igdb-games-provider.test.js tests/tier1-features/games-core-library.test.js`: **13/13** passing
- `node --import ./tests/helpers/loader-hook.mjs --test tests/tier1-features/semantic-media-cards.test.js tests/tier1-features/wcag-accessibility.test.js`: **17/17** passing
- `npm test`: **335/335** passing across 97 suites (exit 0)
- `npm run build`: passed (`dist/index.dev.html`, standalone `index.html`, and cache-busted `public/sw.js` / `dist/sw.js` -> `bingelog-3a930778-97e72e`)
