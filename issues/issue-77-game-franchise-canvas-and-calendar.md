# Issue #77: Franchise Canvas & Calendar Support for Games

**Status:** Planned (Part 4 of 4 — depends on Issue #76)

## Goal
Integrate video games into **Franchise Canvas** boards and **Franchise Calendar** views so multi-media franchises (e.g., *Star Wars*, *Cyberpunk*, *The Witcher*, *Fallout*) can map movies, TV shows, books, and games together.

## Planned Scope
1. **Canvas Node Rendering (`src/components/canvas/FranchiseMediaNode.tsx`, `src/types/canvas.ts`)**
   - Support `type: 'game'` node styling, icon, cover art, platform tag, and IGDB source metadata.
2. **Canvas Import & Quick Add (`src/components/canvas/CanvasImportModal.tsx`, `src/components/canvas/CanvasQuickAddModal.tsx`, `src/components/canvas/FranchiseCanvasView.tsx`)**
   - Add IGDB game search and franchise/collection import using `fetchIGDBFranchise(id, 'franchise' | 'collection')`.
   - Reuse existing `isMediaMatch` reconciliation with `igdbId`.
3. **Franchise Calendar (`src/components/canvas/FranchiseCalendarView.tsx`)**
   - Render game release dates with distinct game badge styling and filtering.
4. **Tests**
   - Cover canvas import deduplication, game node serialization/export, and calendar release placement.
