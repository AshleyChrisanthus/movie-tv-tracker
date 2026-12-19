# Issue #70: Hierarchical Folders, Sub-Boards, Cross-Board Bridge Links & Layout Import/Export

## Summary
Added a franchise-agnostic hierarchical organization system to Franchise Canvas so users can organize boards into nested folders/subfolders and boards/sub-boards, jump directly across boards that share crossover bridge titles, and bulk-organize boards via portable `canvas_organization` JSON layouts.

## Changes
1. **`src/types/canvas.ts` & `src/services/cloudSync/types.ts`**:
   - Added `CanvasFolder`, optional `folderId` / `parentCanvasId` on `FranchiseCanvas`, optional `folderPath` / `parentBoardName` export hints, and `CanvasOrganizationPayload` types.
   - Extended cloud sync payload with `canvasFolders` and added `'canvas_folder'` tombstones.
2. **`src/utils/canvasHierarchy.ts` & `src/utils/canvasTransfer.ts`**:
   - Added pure cycle-safe tree construction (`buildCanvasTree`), breadcrumbs (`getCanvasBreadcrumb`), location labels, export hierarchy hints, and indented `<SelectField>` flatten helpers.
   - Added canonical media-key cross-board bridge indexing (`buildCrossBoardBridgeIndex`, `getLinkedBoardsForNodeData`, `getBridgedBoardsForCanvas`).
   - Added portable organization layout helpers (`serializeCanvasOrganization`, `parseCanvasOrganizationJson`, `isCanvasOrganizationJson`, `planCanvasOrganization`) and single-board `folderPath` / `parentBoardName` import/export support.
3. **`src/db/index.ts`, `src/services/cloudSync/merger.ts`, `src/services/cloudSync/syncManager.ts`**:
   - Updated `saveCanvas` and `deleteCanvas` (non-destructive sub-board promotion).
   - Added `getCanvasFolders`, `saveCanvasFolders`, `saveCanvasFolder`, `deleteCanvasFolder` (non-destructive promotion), `moveCanvas`, and `applyCanvasOrganization`.
   - Added LWW sync merging and tombstone handling for `canvasFolders`, plus expanded canvas diff detection for `name`, `folderId`, `parentCanvasId`, and `edges`.
4. **`src/components/canvas/`**:
   - Added `CanvasSidebar.tsx` (collapsible desktop side rail + mobile drawer, live search, drag-and-drop reparenting, folder/board action menus, layout import/export, and Bridged Boards panel).
   - Added `CanvasOrganizationModals.tsx` (`CanvasFolderModal`, `CanvasMoveModal`) using `<ModalDialog>`, `<FormField>`, and `<SelectField>`.
   - Updated `CanvasNodeActionsContext.ts` & `FranchiseMediaNode.tsx` to render interactive bridge badge popovers for jumping directly to other boards sharing a node.
   - Updated `CanvasImportModal.tsx` to auto-detect/apply `canvas_organization` JSON files and display folder paths on saved boards.
   - Updated `FranchiseCanvasView.tsx` with sidebar toggle, clickable breadcrumb trail, indented board selector, and full folder/move/layout wiring.
5. **`tests/tier1-features/canvas-folders-hierarchy.test.js` & `tests/run-all.js`**:
   - Added comprehensive tests covering nested folders, sub-boards, cycle guards, non-destructive deletes, cross-board bridge indexes, organization layout import/export, backup/cloud sync merging, and franchise-agnostic / WCAG contracts.

## Notes
- App code contains zero hardcoded franchise names or sorting rules; user-specific organization layouts stay local in gitignored `exports/*.json`.

## Verification
- `npm run build` (`tsc --noEmit` + Vite singlefile + standalone `index.html` + `public/sw.js` cache bust): passed (0 errors)
- `npx oxlint` on changed/new files: 0 errors (7 warnings)
- `npm test`: **305/306** passed on full run; fixed stale hardcoded tombstone date in `canvas-folders-hierarchy.test.js` and re-verified **8/8** passing (`306/306` total across 47 test files / 94 suites)
- `git check-ignore -v exports/marvel-board-organization.json`: confirmed local layout JSON is gitignored and never tracked
