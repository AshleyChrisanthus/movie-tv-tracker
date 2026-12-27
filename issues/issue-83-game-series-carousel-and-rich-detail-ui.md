# Issue #83: Game Series Carousel, Remaster/DLC Nesting, Similar Games & Rich Detail View

**Status:** Completed (Games v2 — Part 2 of 3)

## Summary
Surfaced IGDB's hierarchical game series, nested remasters/remakes/editions/DLCs, 3-tier "How Long to Beat" playtime, storefront links, trailers, per-platform release dates, critic vs. player rating split, screenshots lightbox, gameplay/co-op badges, and "Similar Games" discovery rail across both Desktop and Mobile detail views.

## Changes
- `src/components/GameSeriesSection.tsx` *(new)*:
  - "Next Game in Series" banner with variant-aware library matching and quick status actions (`Plan to Play`, `Playing`, `Completed`, `View`).
  - Hierarchical series carousel preferring `gameCollectionId` over `gameFranchiseId` (with `Series | Franchise` switcher when both differ), `Mainline` vs. `Bundles & Other` tabs, related sub-series pills, and inline expandable drawer showing nested `Remasters / Remakes / Editions` and `Expansions / DLCs`.
- `src/components/GameRichDetailsSection.tsx` *(new)*:
  - Origin banner when viewing a remaster/edition/expansion (`Remaster of ...`).
  - 3-tier playtime target selector (`Main Story`, `Main + Sides`, `100%`) persisted to `playtimeTarget` + `estimatedPlaytimeHours`.
  - DLCs & Expansions completion checklist persisted to `completedDlcIds`, plus Remakes/Remasters/Editions quick-add shelf.
  - Critic vs. Player rating split, ESRB/PEGI certification, co-op/multiplayer/perspective/theme/engine badges.
  - Official storefront links, YouTube trailer links, per-platform release dates, screenshots lightbox (Escape/click-outside dismissible), and "More Like This" (`similar_games`) rail.
- `src/components/MediaDetailModal.tsx`: Wired `GameSeriesSection`, `GameRichDetailsSection`, and session-guarded silent one-time hydration for existing IGDB library games missing new metadata fields.
- `src/components/mobile/MobileMediaDetailSheet.tsx`: Added compact `GameSeriesSection` and `GameRichDetailsSection` for mobile game detail views.

## Verification
- `npm run typecheck`: passed (`tsc --noEmit`, exit 0)
- `npx oxlint` on Issue #83 files: 0 errors
- `npm test`: passed (all tests green)
