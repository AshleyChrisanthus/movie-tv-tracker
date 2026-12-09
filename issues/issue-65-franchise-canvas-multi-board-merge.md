# Issue #65: Multi-Board Selection & Batch Crossover Merge

## Summary
Allow selecting multiple saved boards at once in the **Merge Saved Board** tab of `CanvasImportModal` and merging all of them into the active Franchise Canvas board in a single operation with full cross-board bridge deduplication.

## Changes
1. **`src/utils/canvasTransfer.ts`**:
   - Added `mergeMultipleCanvasGraphs(existingNodes, existingEdges, incomingList, existingBoardName)` to sequentially merge multiple boards while deduplicating crossover bridges shared both with the current board and *between* incoming boards, accumulating all universe tags and unique bridge titles.
2. **`src/components/canvas/CanvasImportModal.tsx`**:
   - Replaced single-board selection with multi-board checkbox selection (`selectedBoardIds`).
   - Added quick-select controls (**Select Bridges (N)**, **Select All**, and **Clear (N)**).
   - Added live combined preview (selected board chips, total node/edge/media-type counts, and combined crossover bridges) and dynamic **Merge N Boards into Current Board** button.
3. **`src/components/canvas/FranchiseCanvasView.tsx`**:
   - Extracted shared `applyMergedBoardsToCurrent` helper and added `handleMergeMultipleIntoCurrentBoard` so batch merges run a single library sync, single optional auto-layout pass, single autosave, and clear toast notification.
4. **`tests/tier1-features/canvas-crud.test.js`**:
   - Added unit test verifying multi-board bridge deduplication (both against the existing board and between incoming boards) and UI contracts.

## Verification
- `tsc --noEmit` (0 errors)
- `npx oxlint` on changed files (0 errors)
- `npm test`: **283/283** tests passing across 86 suites
- `npm run build`: standalone `index.html` and `public/sw.js` regenerated cleanly
