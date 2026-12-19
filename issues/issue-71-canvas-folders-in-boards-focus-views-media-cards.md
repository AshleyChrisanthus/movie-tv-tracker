# Issue #71: Folders Inside Boards, Multi-Membership Focus Views & MediaCard-Style Canvas Nodes

## Summary
Upgraded Franchise Canvas to support the full unified Option A organization model: folders can now live inside boards alongside sub-boards, boards support saved multi-membership Focus Views (with 1-hop crossover neighbor toggle and hover quick-jump pills on nodes), and canvas nodes are redesigned as portrait frosted-glass cards matching BingeLog's main library `MediaCard`.

## Changes
1. **`src/types/canvas.ts`**:
   - Added `CanvasFocusView` type.
   - Added `parentCanvasId?: string | null` to `CanvasFolder` and `focusViews?: CanvasFocusView[]` to `FranchiseCanvas` / export payloads.
   - Added `parentBoardName?: string` to `CanvasOrganizationFolderSpec`.
2. **`src/utils/canvasHierarchy.ts` & `src/utils/canvasTransfer.ts`**:
   - Unified mixed-entity cycle guard (`isDescendantEntity`) across folders and boards.
   - Updated `buildCanvasTree`, `getCanvasBreadcrumb`, `getFolderHierarchyLocation`, `getCanvasExportHierarchyHints`, `flattenFoldersForSelect`, and `flattenTreeForSelect` to support folders nested inside boards.
   - Added `computeFocusedGraph` and `getFocusViewsForNode` for zero-duplication multi-membership Focus Views.
   - Updated organization JSON serialize/parse/plan and single-board import/export to preserve `parentBoardName` on folders and `focusViews`.
3. **`src/db/index.ts` & `src/services/cloudSync/merger.ts`**:
   - Updated `saveCanvas`, `deleteCanvas` (promotes child folders & sub-boards), `moveCanvas`, `saveCanvasFolder`, and `deleteCanvasFolder` (promotes child folders & boards up to owning board or folder).
   - Updated cloud sync change detection to diff `focusViews`.
4. **`src/components/canvas/` & `src/responsive-ui/responsive-ui.css`**:
   - Redesigned `FranchiseMediaNode.tsx` as a portrait `w-[204px]` MediaCard-style node with frosted glass `.franchise-media-node-shell`, type/status/rating badges, TV slim progress track, interactive bridge popover, and hover/focus-within **Focus views** pill switcher.
   - Updated `CanvasOrganizationModals.tsx` (`CanvasFolderModal` supports parent board or folder; added `CanvasFocusViewModal`).
   - Updated `CanvasSidebar.tsx` to render Focus Views, sub-boards, and nested folders inside boards with search and action menus.
   - Updated `FranchiseCanvasView.tsx` to compute displayed focused slices without losing hidden nodes on edits, added Focus View banner & toolbar button, updated dagre layout sizing for portrait cards, and integrated Focus View breadcrumbs.
5. **`tests/tier1-features/canvas-folders-hierarchy.test.js`**:
   - Added coverage for folders inside boards, mixed cycle guards, Option A organization layouts, multi-membership Focus Views, 1-hop crossover neighbors, export/import, sync diffing, and MediaCard node / CSS contracts.

## Verification
- `npx oxlint` on all modified/new files: 0 errors
- `npm run build` (`tsc --noEmit` + Vite singlefile + standalone `index.html` + `public/sw.js` cache bust): passed
- `npm test`: **316/316** tests passing across 95 suites (`TEST_EXIT=0`)
- App code stays 100% franchise-agnostic; local layout JSON remains gitignored in `exports/*.json`.
