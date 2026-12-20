# Issue #74: IGDB Cloudflare Worker Proxy, Client API Service & Settings UI

**Status:** Completed (Part 1 of 4 — Games Media Support)

## Summary
Adds the backend proxy, client API integration, type definitions, and Settings configuration needed to fetch rich video game metadata from **IGDB (v4)** using **Twitch App Credentials** stored securely as Cloudflare Worker secrets (`TWITCH_CLIENT_ID` and `TWITCH_CLIENT_SECRET`), without exposing secrets to the browser or breaking zero-config local/offline usage.

## Scope
1. **Cloudflare Worker IGDB Proxy (`server/cloudflare-sync-worker.js`)**
   - Preserve existing E2EE Cloud Sync routes (`/api/vault/:vaultId` `GET`/`PUT`).
   - Add CORS support for `POST` and `X-Proxy-Key`.
   - Add cached Twitch OAuth `client_credentials` token manager (in-memory + optional `SYNC_VAULTS` KV key `igdb:oauth_token`, with one automatic refresh retry on IGDB `401`).
   - Add optional access guards via `ALLOWED_ORIGINS` and `IGDB_PROXY_KEY` Worker secrets.
   - Add endpoints:
     - `GET /api/igdb/health`
     - `GET /api/igdb/search?q=...&limit=...`
     - `GET /api/igdb/game/:id` (game metadata + separate `/v4/game_time_to_beats` lookup)
     - `GET /api/igdb/franchise/:id`
     - `GET /api/igdb/collection/:id`
2. **Types, Env & Matching (`src/types/media.ts`, `src/types/api.ts`, `src/vite-env.d.ts`, `.env.example`, `src/utils/mediaMatch.ts`)**
   - Widen `MediaType` with `'game'` and `MediaSource` with `'igdb'`.
   - Add optional game metadata and progress fields on `MediaItem` and `MediaSearchResult`.
   - Export `IGDBGame`, `IGDBTimeToBeat`, `IGDBFranchiseDetail`, `IGDBProxyConfig`, `IGDBHealthResponse`.
   - Add optional `VITE_IGDB_PROXY_URL` and `VITE_IGDB_PROXY_KEY`.
   - Add cross-source `igdbId` matching in `isMediaMatch`.
3. **IGDB Client API (`src/services/api.ts`)**
   - Resolve proxy URL from `igdb_proxy_url` setting → Cloud Sync `customEndpoint` → `VITE_IGDB_PROXY_URL` → `DEFAULT_CLOUDFLARE_WORKER_URL`.
   - Export `buildIgdbImageUrl`, `normalizeIGDBGame`, `getIgdbProxyConfig`, `testIgdbProxyConnection`, `searchIGDBGames`, `fetchIGDBGameDetails`, `fetchIGDBFranchise`.
   - Support `typeFilter: 'game'` in `searchMedia` and conditional parallel IGDB search in `typeFilter: 'all'` only when a proxy URL is configured.
   - Support `source: 'igdb'` / `type: 'game'` in `fetchFullMediaDetails`.
4. **Settings UI (`src/components/SettingsModal.tsx`)**
   - Add **IGDB Games API (Cloudflare Worker)** configuration card with auto-detection status badge, optional custom Worker URL override, optional `X-Proxy-Key` input, `Save`, and `Test Connection`.
5. **Unit & Integration Tests (`tests/tier1-features/igdb-games-provider.test.js`)**
   - Cover Worker proxy routes, token caching, 401 retry, proxy key enforcement, client normalization, precedence rules, zero-fetch unconfigured behavior, and `isMediaMatch`.

## Worker Secrets Setup
In the Cloudflare Workers Dashboard (or via `wrangler secret put`):
- `TWITCH_CLIENT_ID` *(required for IGDB)*
- `TWITCH_CLIENT_SECRET` *(required for IGDB)*
- `IGDB_PROXY_KEY` *(optional shared header secret for `X-Proxy-Key`)*
- `ALLOWED_ORIGINS` *(optional comma-separated origin allowlist)*

## Verification
- `npx oxlint server/cloudflare-sync-worker.js src/services/api.ts src/components/SettingsModal.tsx src/types/media.ts src/types/api.ts src/utils/mediaMatch.ts`: 0 errors (9 pre-existing warnings in untouched lines of `api.ts` and `SettingsModal.tsx`; 0 warnings in new code)
- `npx oxlint src/services/api.ts` (post type-fix): 0 errors, 3 pre-existing warnings
- `npm run typecheck`: passed (`tsc --noEmit`, exit 0)
- `node --import ./tests/helpers/loader-hook.mjs --test tests/tier1-features/igdb-games-provider.test.js`: **9/9** passing
- `npm test`: **331/331** tests passing across 96 suites (exit 0)
- `npm run build`: passed (`dist/index.dev.html`, standalone `index.html`, and cache-busted `public/sw.js` / `dist/sw.js` -> `bingelog-1a359725-97e72e`)
