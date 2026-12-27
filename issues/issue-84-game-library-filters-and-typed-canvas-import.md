# Issue #84: Platform/Mode/Playtime Library Filters & Typed Series Edges in Franchise Canvas

**Status:** Completed (Games v2 — Part 3 of 3)

## Summary
Added game-specific library filters (Platform, Play Mode, Playtime Length) to `FilterBar` / `App.tsx`, and upgraded Franchise Canvas game series import (`CanvasQuickAddModal` + `igdbFranchiseToCanvasGraph`) to prefer IGDB collections over broad IP franchises and emit typed edges (`Sequel`, `Remaster`, `Remake`, `Expansion`, `DLC`, `Edition`, `Port`).

## Changes
- `src/App.tsx`: Added `gamePlatformFilter`, `gameModeFilter`, and `gamePlaytimeFilter` state, derived `availableGamePlatforms`, and applied filtering predicates when `typeFilter === 'game'`.
- `src/components/FilterBar.tsx`: Rendered compact Platform, Play Mode (`Single-player`, `Co-op`, `Multiplayer`), and Length (`< 10h`, `10–30h`, `30–60h`, `60h+`) dropdowns when `isGameMode` is active.
- `src/components/canvas/CanvasQuickAddModal.tsx`: Switched `handleImportGameSeries` to prefer `gameCollectionId` over `gameFranchiseId` and added `Include Remasters & DLCs` checkbox toggle (default off for clean mainline sequel graphs).
- `src/services/api.ts`: Upgraded `igdbFranchiseToCanvasGraph` to use `buildGameSeriesHierarchy`, emit `sequel` edges for mainline games, and attach branched child nodes with typed edges when `includeVariantsAndDlcs` is enabled.
- `tests/tier1-features/game-series-hierarchy.test.js` & `tests/tier1-features/games-franchise-canvas.test.js`: Added mainline-only vs typed child edge test coverage and updated the edge assertion from `'release'` to `'sequel'`.
- Build outputs (`index.html`, `public/sw.js`) updated by `npm run build`.

## Verification
- `npm run typecheck`: passed (`tsc --noEmit`, exit 0)
- `npx oxlint` on Issue #84 files: 0 errors
- `npm test`: passed (all tests green)
- `npm run build`: passed (standalone single-file HTML + cache-busted service worker)
