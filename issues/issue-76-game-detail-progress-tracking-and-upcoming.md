# Issue #76: Game Detail View, Progress Tracking & Upcoming Releases

**Status:** Planned (Part 3 of 4 — depends on Issue #75)

## Goal
Provide rich game-specific detail views, interactive progress tracking, and upcoming game release awareness on desktop and mobile.

## Planned Scope
1. **Game Detail Controls (`src/components/MediaDetailModal.tsx`, `src/components/mobile/MobileMediaDetailSheet.tsx`)**
   - Platform selector (`selectedPlatform` chosen from IGDB `platforms` or custom entry).
   - Hours played stepper/input (`hoursPlayed`) with comparison against IGDB `estimatedPlaytimeHours`.
   - Completion percentage slider/input (`completionPercent`, 0–100%).
   - Developer, publisher, genres, franchise/collection, and community rating display.
   - Sync/Refresh metadata button backed by `fetchIGDBGameDetails` while preserving user tracking fields.
2. **Upcoming Releases (`src/utils/upcoming.ts`, `src/components/mobile/MobileUpcomingView.tsx`)**
   - Include upcoming `plan_to_watch` ("Plan to Play") games with future `releaseDate` values under upcoming filters (`next_n_days`, `show_all`, `hide_all`).
   - Show countdown / release date label in the Upcoming tab.
3. **Tests**
   - Verify progress persistence, metadata refresh preservation, and upcoming filter behavior for games.
