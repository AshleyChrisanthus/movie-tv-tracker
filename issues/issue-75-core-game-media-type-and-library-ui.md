# Issue #75: Core `game` Media Type & Library UI

**Status:** Planned (Part 2 of 4 — depends on Issue #74)

## Goal
Expose **Games** as a first-class media type across library browsing, search, manual creation, cards, and list views on both desktop and mobile.

## Planned Scope
1. **Search Modal (`src/components/SearchModal.tsx`)**
   - Add **Games** tab alongside All / TV / Movies / Books / Audiobooks.
   - Surface a helpful prompt linking to Settings when no IGDB proxy URL is configured.
   - Display platform chips, developer/publisher, and release year on game search results.
2. **Manual Media Modal (`src/components/ManualMediaModal.tsx`)**
   - Add **Game** option to the media type selector with optional platform, developer, publisher, hours played, and completion % fields.
3. **Desktop & Mobile Filtering (`src/components/FilterBar.tsx`, `src/components/mobile/MobileFilterChips.tsx`, `src/components/mobile/MobileFilterSheet.tsx`, `src/App.tsx`)**
   - Add **Games** filter tab/chip.
   - Adapt status labels for games (`Playing`, `Plan to Play`, `Completed`, `On Hold`, `Dropped`).
4. **Library Cards & List Rows (`src/components/MediaCard.tsx`, `src/components/MediaListView.tsx`, `src/components/mobile/NowInProgressCarousel.tsx`)**
   - Render game badge/icon (`Gamepad2`), selected platform chip, hours played, and completion % progress bar.
5. **Share Target / Matching**
   - Handle optional IGDB URLs cleanly in `src/utils/shareTarget.ts` if desired.
6. **Tests**
   - Add tier 1 tests covering game CRUD, filtering, sorting, and card/list rendering helpers.
