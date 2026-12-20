# Issue #76: Game Detail View, Progress Tracking & Upcoming Releases

**Status:** Completed (Part 3 of 4 — depends on Issue #75)

## Summary
1. **IGDB Metadata Refresh (`src/services/api.ts`)**
   - Added `syncGameMetadata(mediaItem)` to refresh IGDB metadata (`title`, `year`, `releaseDate`, `overview`, `posterUrl`, `backdropUrl`, `genres`, `platforms`, `developer`, `developers`, `publisher`, `publishers`, `communityRating`, `communityRatingCount`, `estimatedPlaytimeHours`, franchise/collection IDs & names) while strictly preserving user-owned fields (`status`, `selectedPlatform`, `hoursPlayed`, `completionPercent`, `rating`, `notes`, `lists`, `isPinned`, `pinnedAt`).
2. **Desktop Game Detail Modal (`src/components/MediaDetailModal.tsx`)**
   - Added `isGame` hero banner badge (`Gamepad2`), platform chip, developer, release date, and estimated playthrough time (`~Xh est.`).
   - Added game status dropdown labels (`Playing`, `Plan to Play`, `Completed`, `On Hold`, `Dropped`) and `Sync IGDB` action button calling `syncGameMetadata`.
   - Added **Game Progress** card with progress bar, platform `<select>` + custom platform input + clickable available platform chips, `hoursPlayed` steppers (`-1h`, `+0.5h`, `+1h`, `+2h`) + direct input, `completionPercent` slider + direct input + `Mark Completed (100%)` button, and a **Game Details** grid (Developer, Publisher, Release Date, Franchise/Series, Available Platforms).
   - Guarded movie-only runtime, streaming/Where-to-Watch, and `Sync Streaming` sections with `!isGame`.
   - Wired `onApplyGameProgress` and IGDB `onSync` through to `MobileMediaDetailSheet`.
3. **Mobile Game Detail Sheet (`src/components/mobile/MobileMediaDetailSheet.tsx`)**
   - Added `isGame`, `onApplyGameProgress`, game status pills (`Playing`, `Plan to Play`, `Completed`, `On Hold`, `Dropped`), `syncGameMetadata` fallback in `doSync`, `+1h Played` primary CTA, Batch Actions editor (platform selector, hours played, completion %, `Save Progress`, `100%`), and compact game metadata card.
4. **Upcoming Releases (`src/utils/upcoming.ts`, `src/components/mobile/MobileUpcomingView.tsx`)**
   - Excluded actively playing (`status === 'watching'`) games from `isItemUpcoming` so Early Access titles stay visible under `hide_all` / `next_n_days`, while `plan_to_watch` games with future `releaseDate` appear in Upcoming.
   - Added `game` branch to `MobileUpcomingView` with `Game Release` (and selected platform) subtitle and `Gamepad2` fallback icons.
5. **Tests**
   - Added `tests/tier1-features/games-detail-and-upcoming.test.js` and registered it in `tests/run-all.js`.

## Verification
- `npx oxlint src/services/api.ts src/utils/upcoming.ts src/components/MediaDetailModal.tsx src/components/mobile/MobileMediaDetailSheet.tsx src/components/mobile/MobileUpcomingView.tsx`: **0 errors** (25 pre-existing warnings)
- `npm run typecheck`: passed (`tsc --noEmit`, exit 0)
- `node --import ./tests/helpers/loader-hook.mjs --test tests/tier1-features/games-detail-and-upcoming.test.js`: **3/3** passing
- `npm test`: **338/338** passing across 98 suites (exit 0)
- `npm run build`: passed (`dist/index.dev.html`, standalone `index.html`, and cache-busted `public/sw.js` / `dist/sw.js` -> `bingelog-11d273aa-97e72e`)
