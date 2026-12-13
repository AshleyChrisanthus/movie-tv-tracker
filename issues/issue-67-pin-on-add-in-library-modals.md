# Issue #67: Add "Pin on Add" Toggle in Search & Manual Add Modals

## Summary
Bring the **"Pin on add"** workflow from the companion extension into the main BingeLog app so users can pin media directly when adding items to their library (or quick-pin/unpin already-in-library items right from search results).

## Implementation
- **`src/db/index.ts`**: Normalize `isPinned` and `pinnedAt` inside `saveMediaItem` so saving with `isPinned: true` automatically sets `pinnedAt` when omitted and setting `isPinned: false` clears `pinnedAt`.
- **`src/components/SearchModal.tsx`**:
  - Added a **"Pin on add" / "Pinned on add"** toggle pill (`aria-pressed`, `Pin` icon) in the Search Modal toolbar across all media types (Movies, TV Series, Books, Audiobooks, and Open Library Book Editions), resetting on modal close.
  - Added a quick Pin / Unpin button alongside the **In Library** button for existing or newly added results via `toggleMediaPinned`.
- **`src/components/ManualMediaModal.tsx`**:
  - Added a **"Pin on add" / "Pinned on add"** (and **"Pin to Top" / "Pinned"** when editing) toggle button in the modal footer alongside **Add to Library**.
  - Synced `isPinned` state on open and persisted `isPinned` / `pinnedAt` on submit.
- **`tests/tier1-features/pinned-cards.test.js`**: Added database normalization tests and component source contract tests.

## Verification
- `tsc --noEmit` (0 errors)
- `npx oxlint src/db/index.ts src/components/SearchModal.tsx src/components/ManualMediaModal.tsx tests/tier1-features/pinned-cards.test.js` (0 errors; repo-wide `npm run lint` still reports pre-existing errors in untouched files)
- `npm test` (**287/287** passing across **87** suites, including the new `Pin on Add` DB and modal contract tests in `tests/tier1-features/pinned-cards.test.js`)
- `npm run build` (standalone `index.html` and `public/sw.js` regenerated cleanly)
