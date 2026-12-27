# Issue #87: Exclude Franchise Canvas Boards & Transient Caches from Local Watch-History Backups

**Status:** Completed

## Summary
Excluded Franchise Canvas boards (`canvases`), `canvas_folders`, and transient/non-portable `db.settings` keys (`igdb_series_cache_v1`, `startup_maintenance_state_v1`, `backup_directory_handle`) from all local backup export modes (`minimal`, `compact`, `full`) so compact watch-history backups remain lightweight (~1 MB instead of ~9.8 MB). Boards are already stored locally as organized JSON files.

## Changes
- `src/db/index.ts`:
  - Moved `CANVAS_FOLDERS_SETTING_KEY` above `exportAllData` and added `BACKUP_EXCLUDED_SETTINGS_KEYS` (`igdb_series_cache_v1`, `startup_maintenance_state_v1`, `backup_directory_handle`, `canvas_folders`).
  - Updated `exportAllData()` to stop reading/emitting `canvases` and filter out excluded settings keys in all modes (`minimal`, `compact`, `full`).
  - Updated `importData()` to preserve existing local `db.canvases`, `backup_directory_handle`, `igdb_series_cache_v1`, and (when absent from backup) `canvas_folders` during `overwrite = true` restores, skip importing stale `igdb_series_cache_v1`/`backup_directory_handle` entries, and remain backward-compatible with legacy backups that include `canvases`.
- `src/components/SettingsModal.tsx`: Added a concise note inside the Backup Mode card explaining that backups exclude boards and transient caches and that restoring preserves existing boards.
- `tests/tier1-features/backup-tier-export.test.js`, `tests/tier1-features/canvas-crud.test.js`, `tests/tier1-features/canvas-folders-hierarchy.test.js`: Updated and added unit tests covering exclusion, overwrite preservation, and legacy backup compatibility.

## Verification
- `npm run typecheck`: passed (`tsc --noEmit`, exit 0)
- `npx oxlint src/db/index.ts src/components/SettingsModal.tsx src/services/cloudSync/crypto.ts src/services/cloudSync/syncManager.ts`: 0 errors (7 pre-existing warnings)
- `npm test`: passed (all 374 tests passing after fixing `lastGetStatus` capture in `perf-batch2.test.js`)
- `npm run build`: passed (standalone `index.html` + `public/sw.js` generated; left unstaged to avoid baking pre-existing uncommitted canvas changes into git)
