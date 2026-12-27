# Issue #85: Multi-Collection/Franchise Switcher, Carousel Auto-Scroll & Light-Mode Contrast Fix

**Status:** Completed

## Summary
Preserved the default IGDB game series resolution (first collection if available, else franchise) while storing full `gameCollections[]` and `gameFranchises[]` arrays so users can switch between any collection or franchise a game belongs to. Added carousel auto-scroll and a `Jump to #N` button for large series/franchises (e.g., Spider-Man's 115 games), and fixed low-contrast hardcoded light-mode badge/tab colors using semantic `--badge-*` CSS tokens.

## Changes
- `src/types/media.ts`, `src/types/api.ts`: Exported `GameSeriesRef` and added `gameCollections` / `gameFranchises` arrays on `MediaItem` and `MediaSearchResult`.
- `src/services/api.ts`, `src/utils/gameSeries.ts`: Stored all unique `{ id, name }` entries in `normalizeIGDBGame`, merged them in `syncGameMetadata` / `fetchFullMediaDetails`, and forwarded them in `createMediaItemFromIGDBGame` (keeping index 0 as primary).
- `src/components/GameSeriesSection.tsx`:
  - Built deduplicated `availableTargets` from `gameCollections` + `gameFranchises` (with legacy single-ID fallback).
  - Rendered a multi-list `Switch list:` pill bar whenever > 1 target exists.
  - Added smooth auto-scroll to the active game card and a `Jump to #N` button when `totalMainlineCount > 6`.
  - Switched active tabs, variant/DLC badges, and labels to `--badge-purple-*`, `--badge-sky-*`, and `--badge-amber-*` CSS variables.
- `src/components/GameRichDetailsSection.tsx`: Replaced hardcoded dark-only colors (`text-violet-200`, `text-violet-300`, `text-sky-300`, `text-red-300`) with semantic `--badge-*` CSS tokens.
- `src/components/MediaDetailModal.tsx`: Extended session-guarded silent one-time hydration to trigger when `gameCollections` and `gameFranchises` are both missing.
- `tests/tier1-features/igdb-games-provider.test.js`: Added assertion that `normalizeIGDBGame` preserves multiple collections and franchises while keeping index 0 as primary.

## Verification
- `npm run typecheck`: passed (`tsc --noEmit`, exit 0)
- `npx oxlint` on all Issue #85 files: 0 errors
- `npm test`: passed (all tests green)
- `npm run build`: passed (standalone `index.html` + cache-busted `public/sw.js`)
