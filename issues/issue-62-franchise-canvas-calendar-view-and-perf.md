# Feature: Franchise Canvas Calendar View & Graph Performance (Issue #62)

## 📌 Summary
Add a **Calendar View** (`Graph | Calendar` switcher) to the Franchise Canvas so large multi-decade universes (like the 99-item MCU board) can be explored by release date—and eliminate React Flow Graph View lag on large boards.

---

## 🛠️ Key Capabilities
1. **Calendar Parsing & Grouping Utility (`src/utils/canvasCalendar.ts`):**
   - Timezone-safe `parseNodeReleaseDate()` supporting `YYYY-MM-DD`, `YYYY-MM`, and year-only fallbacks while separating undated TBA items and ignoring `groupNode`s.
   - `groupCanvasNodesByYearAndMonth()` and `buildMonthGrid()` for Sun–Sat month grids and chronological year/month timelines.
   - `findDefaultCalendarFocus()` to jump straight to the closest active release month.
2. **Calendar View Component (`src/components/canvas/FranchiseCalendarView.tsx`):**
   - **Month Calendar Mode:** 7-column Sun–Sat calendar placing every movie, TV show, special, and re-release on its exact release day, with quick active-month pills, year selector, and Jump to First / Latest controls.
   - **Year Timeline Mode:** Scrollable multi-year release timeline with quick year jump pills.
   - **Filters & TBA Drawer:** Filter by `All`, `Movies`, `TV Shows`, `Crossovers`, `Unwatched`, plus search and a collapsible Undated / TBA section.
3. **React Flow Performance Optimizations (`src/components/canvas/CanvasNodeActionsContext.ts`, `FranchiseMediaNode.tsx`, `FranchiseCanvasView.tsx`):**
   - Enabled `onlyRenderVisibleElements` on `<ReactFlow />` to virtualize off-screen nodes and edges.
   - Moved `onInspect` / `onDelete` callbacks into `CanvasNodeActionsContext` to eliminate per-render `decoratedNodes` array cloning and keep `React.memo` effective.
   - Filtered `onNodesChange` / `onEdgesChange` so selection and dimension measurement ticks do not trigger debounced Dexie autosaves.
   - Unmounted `<ReactFlow />` completely while in Calendar View.
4. **Verification (`tests/tier1-features/canvas-crud.test.js`):**
   - Added unit tests covering release date parsing, month grid placement (including `exports/mcu-complete-canvas.json` Dec 2026 verification), focus selection, and component performance/UI contracts.
