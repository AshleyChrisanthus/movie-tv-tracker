# Issue #72: Portrait Node De-Overlap Spacing & Declarative Focus Views in Layout JSON

## Summary
1. **Prevent Portrait Node Vertical Overlap (`resolveMediaNodeOverlaps` + Dagre sizing)**:
   - Added `MEDIA_NODE_WIDTH` (204), `MEDIA_NODE_HEIGHT` (460), `MIN_MEDIA_X_PITCH` (290), `MIN_MEDIA_Y_PITCH` (515), and `resolveMediaNodeOverlaps` in `src/utils/canvasHierarchy.ts`.
   - Proportionally scales legacy compact vertical stacks (preserving horizontal timeline row alignment) and sweeps remaining micro-offset/same-row collisions on board load.
   - Updated Dagre auto-layout dimensions (`ranksep: 130, nodesep: 95`, dynamic measured/portrait bounds).
   - Added non-destructive compact chronological layout for active Focus Views (keeping full-board coordinates untouched by skipping drag position persistence while focused).
2. **Declarative `focusViews` in `canvas_organization` Layout JSON**:
   - Added `CanvasOrganizationFocusViewSpec` (`name`, `description`, `color`, `includeDirectCrossovers`, `nodeTitles`, `tmdbIds`, `universes`) and optional `focusViews` on `CanvasOrganizationAssignment`.
   - `planCanvasOrganization` idempotently resolves and merges Focus Views onto matching boards (updating `applyCanvasOrganization` to report `syncedFocusViewsCount`).
   - `serializeCanvasOrganization` exports existing Focus Views back out for round-trip portability.
   - Updated `CanvasImportModal` preview badge and import toast to display synced Focus View counts.
3. **Tests (`tests/tier1-features/canvas-folders-hierarchy.test.js`)**:
   - Added unit tests for legacy vertical overlap resolution (0 remaining overlaps, preserved row alignment, single-row no-op) and idempotent `focusViews` apply + round-trip serialization.

## Notes
- App code stays 100% franchise-agnostic; no franchise-specific layout JSONs or Focus View definitions are committed to the repo.

## Verification
- `npx oxlint` on all modified files: 0 errors (5 warnings)
- `npm run build` (`tsc --noEmit` + Vite singlefile + standalone `index.html` + `public/sw.js` cache bust): passed
- `npm test`: **318/318** tests passing across 95 suites (`TEST_EXIT=0`)
- Dry-run against local `exports/*-canvas.json` boards confirmed 0 empty Focus Views and 0 remaining portrait node overlaps (`Marvel` 362 nodes: `remainingOverlaps=0`).
