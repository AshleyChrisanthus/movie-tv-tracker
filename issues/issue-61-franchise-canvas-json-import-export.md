# Feature: Franchise Canvas JSON Import/Export & Crossover Merge (Issue #61)

## 📌 Summary
Add standalone **Franchise Canvas JSON Export & Import** directly in the Canvas toolbar, supporting both **Import as New Board** and **Merge into Current Board** with automatic TMDB/IMDb crossover bridge deduplication.

---

## 🛠️ Key Capabilities
1. **Canvas Types & Transfer Utility (`src/types/canvas.ts`, `src/utils/canvasTransfer.ts`):**
   - Added `tmdbId`, `imdbId`, `universes`, and `isCrossover` metadata to `CanvasNodeData`, plus `FranchiseCanvasExportPayload` (`schemaVersion: 1`).
   - Implemented `serializeCanvasForExport` (strips transient `onInspect` / `onDelete` / `selected` state) and `buildCanvasExportFilename`.
   - Implemented `parseCanvasImportJson` supporting both wrapped export payloads and bare `{ name, nodes, edges }` objects with dangling-edge cleanup.
   - Implemented `mergeCanvasGraphs` with type-scoped TMDB ID (`tmdb:<type>:<id>`), IMDb ID (`imdb:<id>`), and normalized title+year+type fallback matching, reusing shared nodes as crossover bridges, remapping edges, and avoiding duplicate edges.
2. **Import Modal & Crossover Bridge Node UI (`src/components/canvas/CanvasImportModal.tsx`, `src/components/canvas/FranchiseMediaNode.tsx`):**
   - Added `.json` file upload + raw JSON paste with live validation, item/group/edge counts, and a live crossover bridge preview before importing.
   - Highlighted crossover/bridge nodes in `FranchiseMediaNode` with a violet accent border and `Bridge` badge showing linked universes on hover.
3. **Canvas Toolbar & Type-Safe Library Sync (`src/components/canvas/FranchiseCanvasView.tsx`):**
   - Added **Import JSON** and **Export JSON** buttons to `.franchise-canvas-topbar` alongside a dismissible merge summary toast.
   - Upgraded library sync and TMDB collection import to use type-safe ID matching and crossover deduplication.
4. **Verification (`tests/tier1-features/canvas-crud.test.js`):**
   - Added unit and contract tests covering export sanitization, JSON parsing, movie-vs-TV TMDB ID isolation, crossover bridge merging, and edge remapping.
