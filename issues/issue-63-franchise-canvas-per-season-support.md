# Feature: Per-Season TV Entries, Season Badges & Per-Season Progress (Issue #63)

## 📌 Summary
Support **per-season TV entries**, distinct color-coded **Season Badges** (`S1`, `S2`, `S3`, ...), and **per-season library progress sync** across Franchise Canvas Graph View, Calendar View, and Crossover Merge.

---

## 🛠️ Key Capabilities
1. **Canvas Season Types & Season-Aware Merge (`src/types/canvas.ts`, `src/utils/canvasTransfer.ts`):**
   - Added `CanvasSeasonEntry` plus `seasonNumber`, `seasonName`, `seriesTitle`, and `seasons` to `CanvasNodeData`.
   - Scoped canonical merge keys by `:s<seasonNumber>` when present so Season 1 and Season 2 stay distinct while identical seasons across merged universes still deduplicate cleanly into Bridge Nodes.
2. **Calendar Season Expansion & Badge Palette (`src/utils/canvasCalendar.ts`):**
   - Added `getSeasonBadgePalette(seasonNumber)` for distinct per-season colors (`S1` sky, `S2` violet, `S3` emerald, `S4` amber, `S5` rose, `S6` cyan, `S7+` fuchsia).
   - Auto-expands multi-season whole-show nodes into individual dated/undated season entries when `data.seasons` has `>= 2` seasons.
3. **Season Badge UI & Per-Season Library Sync (`FranchiseMediaNode.tsx`, `FranchiseCalendarView.tsx`, `FranchiseCanvasView.tsx`):**
   - Added `S{n}` badges and `watched/total eps` indicators across Graph View cards, Month Calendar pills, Year Timeline cards, and TBA items.
   - Batch-loads episode records from `db.episodes` so each season node reflects its own watched count & completion status.
4. **Verification (`tests/tier1-features/canvas-crud.test.js`):**
   - Added unit tests for season-scoped crossover merging, whole-show `data.seasons` calendar expansion, and MCU per-season validation.
