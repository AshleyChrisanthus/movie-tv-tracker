> **Status: Resolved** — Implemented and closed on master (GitHub Issue #57).

# Issue #57: Undated Future Episodes Treated as Aired, Downgrading `caught_up` Shows & Triggering False-Positive Heal

## Summary
When an ongoing TV show (such as *Only Murders in the Building*) expands a future season upstream by adding episodes whose air dates are not yet confirmed (`airDate: ""`), those undated future episodes were falsely treated as already aired:
1. `isEpisodeAired()` returned `true` whenever `airDate` and `airstamp` were blank.
2. `computeAutoStatus()` counted those unwatched future episodes as unwatched aired episodes and downgraded the show from `caught_up` to `watching`.
3. `airedEpisodesCount` and `calculateSeriesRuntimes()` included the undated future episodes (e.g., `50/59 aired (85%)` and `5h 24m left`).
4. `shouldShowItemForUpcomingFilter()` only hides/windows returning TV shows when `status === 'caught_up'`, so the downgraded show bypassed both **Next 7 Days** and **Upcoming Hidden**.
5. `healCorruptedTmdbShows()` triggered a false-positive collision heal and cloud force-push because `existingEpisodes.length !== authEpisodes.length` (`51 !== 60`).

## Solution
1. **Episode-List-Aware `isEpisodeAired()` (`src/utils/timezone.ts`)**:
   - Added optional `allEpisodes` parameter so undated episodes (`airDate === ''` and no `airstamp`) following an un-aired episode or belonging to a season with future episodes (and no aired episodes in that season or later) return `false` instead of `true`, while preserving `true` for manual shows without any air dates.
2. **Updated All Episode Callers**:
   - Passed the episode list context in `src/db/index.ts`, `src/utils/duration.ts`, `src/services/cloudSync/merger.ts`, `src/components/SearchModal.tsx`, `src/components/MediaDetailModal.tsx`, and `src/components/mobile/MobileMediaDetailSheet.tsx`.
   - `getNextUnairedEpisodeInfo()` prioritizes the earliest un-aired episode that has a confirmed `airDate` / `airstamp`.
   - `backfillMissingMediaMetadata()` calls `notifyLocalMutation()` when shows are repaired so the clean state syncs automatically.
3. **Tightened `healCorruptedTmdbShows()` (`src/db/index.ts`)**:
   - Replaced `hasEpisodeCountMismatch` with `missingAiredEpisodes.length > 0` so newly announced un-aired episodes never trigger the collision heal banner or force-push.
4. **UI Polish (`src/components/MediaDetailModal.tsx`, `src/components/mobile/MobileMediaDetailSheet.tsx`)**:
   - Displayed a subtle `Air date TBA` label on undated future episode rows instead of leaving the metadata row blank.
