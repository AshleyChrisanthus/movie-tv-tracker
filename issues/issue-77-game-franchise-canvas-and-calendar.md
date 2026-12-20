# Issue #77: Franchise Canvas & Calendar Support for Games

**Status:** Completed (Part 4 of 4 — depends on Issue #76)

## Summary
1. **Canvas Types & Deduplication (`src/types/canvas.ts`, `src/utils/canvasTransfer.ts`)**
   - Added optional game fields on `CanvasNodeData` (`igdbId`, `platforms`, `selectedPlatform`, `developer`, `developers`, `publishers`, `hoursPlayed`, `estimatedPlaytimeHours`, `completionPercent`, `gameFranchiseId`, `gameFranchiseName`, `gameCollectionId`, `gameCollectionName`).
   - Emitted `igdb:game:<id>` canonical identity keys in `getCanonicalMediaKeys()` and collected `gameFranchiseName` / `gameCollectionName` in `collectUniverseTags()`.
2. **IGDB Franchise Graph Builder (`src/services/api.ts`)**
   - Added `igdbFranchiseToCanvasGraph(franchise, existingLibrary, startPos)` to sort games chronologically, hydrate matching library items by `igdbId`/title, and connect entries with sequential `release` edges.
3. **Canvas Media Node (`src/components/canvas/FranchiseMediaNode.tsx`)**
   - Added `Gamepad2` fallback icon & top-left `Game` badge, game-aware status labels (`Playing`, `Plan to Play`, `Completed`), developer/franchise fallbacks, platform chip, and compact hours/completion row.
4. **Canvas Quick Add & Canvas View (`src/components/canvas/CanvasQuickAddModal.tsx`, `src/components/canvas/FranchiseCanvasView.tsx`)**
   - Added opt-in **`Movies / TV / Books` vs `Games (IGDB)`** search scope toggle in `CanvasQuickAddModal` (so IGDB is only called when explicitly chosen).
   - Added one-click **`Import Series`** button on game results with a franchise or collection ID (calls `fetchIGDBFranchise` → `igdbFranchiseToCanvasGraph`).
   - Updated `FranchiseCanvasView` to preserve and hydrate all game fields in `handleAddMediaNode`, library sync, and `handleInspectNodeData`.
5. **Franchise Calendar View (`src/components/canvas/FranchiseCalendarView.tsx`)**
   - Added `Games` filter pill (`['game', 'Games']`), `Gamepad2` icons in month/timeline/TBA views, violet game accents, and game status labels (`Playing`, `Plan to Play`, `Completed`).
6. **Tests**
   - Added `tests/tier1-features/games-franchise-canvas.test.js` and registered it in `tests/run-all.js`.

## Verification
- `npx oxlint src/types/canvas.ts src/utils/canvasTransfer.ts src/services/api.ts src/components/canvas/FranchiseMediaNode.tsx src/components/canvas/CanvasQuickAddModal.tsx src/components/canvas/FranchiseCanvasView.tsx src/components/canvas/FranchiseCalendarView.tsx`: **0 errors** (10 pre-existing warnings)
- `npm run typecheck`: passed (`tsc --noEmit`, exit 0)
- `node --import ./tests/helpers/loader-hook.mjs --test tests/tier1-features/games-franchise-canvas.test.js`: **4/4** passing
- `npm test`: **342/342** passing across 99 suites (exit 0)
- `npm run build`: passed (`dist/index.dev.html`, standalone `index.html`, and cache-busted `public/sw.js` / `dist/sw.js` -> `bingelog-af84f2d1-97e72e`)
