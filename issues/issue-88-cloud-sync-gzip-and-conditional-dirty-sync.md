# Issue #88: Gzip-Compress E2EE Cloud Sync Payloads & Keep `If-None-Match` on Dirty Syncs

**Status:** Completed

## Summary
Cut E2EE cloud sync payload sizes by ~5.5x (e.g. ~10.6 MB -> ~1.93 MB on the current library) and eliminated redundant full-vault downloads on dirty syncs—all purely client-side with zero changes to the shared Cloudflare Worker or outer envelope schema.

## Changes
- `src/services/cloudSync/crypto.ts`:
  - Added `compressGzip` / `decompressGzip` helpers using standard `CompressionStream('gzip')` / `DecompressionStream('gzip')`.
  - Updated `encryptPayload()` to gzip-compress serialized JSON bytes before AES-GCM 256-bit encryption (keeping compressed bytes only when smaller; outer `{ v: 1, iv, ciphertext, updatedAt, deviceId }` envelope unchanged).
  - Updated `decryptPayload()` to auto-detect gzip magic bytes (`0x1f 0x8b`) and decompress, remaining backward-compatible with legacy uncompressed vaults.
- `src/services/cloudSync/syncManager.ts`:
  - Kept sending `If-None-Match` in `syncNow()` even when `hasPendingLocalChanges` is `true`; on `304 Not Modified`, skips download/decrypt/merge and proceeds directly to encrypting and uploading using the cached/header revision.
  - Kept sending `If-None-Match` in `pushToCloud()` preflight checks and used cached/header revision on `304 Not Modified`.
- `tests/tier1-features/e2ee-cloud-sync-qr-pairing.test.js`, `tests/tier1-features/perf-batch2.test.js`: Added/updated tests for gzip compression ratio, backward-compatible decryption, dirty `If-None-Match` `304` upload, and concurrent remote `200` merge.

## Verification
- `npm run typecheck`: passed (`tsc --noEmit`, exit 0)
- `npx oxlint src/db/index.ts src/components/SettingsModal.tsx src/services/cloudSync/crypto.ts src/services/cloudSync/syncManager.ts`: 0 errors (7 pre-existing warnings)
- `npm test`: passed (373/374 on full run; fixed `lastGetStatus` capture in `perf-batch2.test.js` and re-ran `perf-batch2.test.js` — 5/5 passed)
- `npm run build`: passed (standalone `index.html` + `public/sw.js` generated; left unstaged to avoid baking pre-existing uncommitted canvas changes into git)
