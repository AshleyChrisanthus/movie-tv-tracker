# Issue #73: Hide Unscheduled `caught_up` TV Shows Under `Next Nd` and `Hide Upcoming` Filters

## Summary
1. **Filter unscheduled `caught_up` TV shows (`src/utils/upcoming.ts`)**:
   - Updated `shouldShowItemForUpcomingFilter` so the `caught_up` TV branch always runs regardless of whether `nextAirDate` / `nextAirstamp` is set.
   - When `nextAirDate` / `nextAirstamp` is missing or unparseable, `next_n_days` and `hide_all` now return `false` (while `show_all` keeps the show visible).
   - Preserved the pass-through (`return true`) when a scheduled `nextDropMs <= now` (episode has already dropped, pending background sync).
2. **Regression tests (`tests/tier1-features/upcoming-releases-filter.test.js`)**:
   - Added unit test covering:
     - `caught_up` TV show with `nextAirDate: null` and `nextAirstamp: null` (e.g., *Fallout* awaiting an unannounced Season 3): shown under `show_all`, hidden under `next_n_days` (7d/30d) and `hide_all`.
     - `caught_up` TV show with unparseable `nextAirDate: 'TBA'`: shown under `show_all`, hidden under `next_n_days` (7d) and `hide_all`.
     - `caught_up` TV show whose `nextAirDate` is already in the past (pending sync): shown under `next_n_days` (7d) and `hide_all`.

## Verification
- `npx oxlint src/utils/upcoming.ts`: 0 warnings, 0 errors
- `npm run typecheck`: passed (`tsc --noEmit`, exit 0)
- `node --import ./tests/helpers/loader-hook.mjs --test tests/tier1-features/upcoming-releases-filter.test.js`: **7/7** passing
- `npm test`: **322/322** tests passing across 95 suites (exit 0)
- `npm run build`: passed (standalone `index.html` and `dist/sw.js` / `public/sw.js` updated locally; pre-existing dirty files kept unstaged)
