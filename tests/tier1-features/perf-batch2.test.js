import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  getDbModule,
  getApiModule,
  getCloudSyncModule,
  resetDatabase,
  mockFetch,
  restoreFetch
} from '../helpers/setup.js';
import workerModule from '../../server/cloudflare-sync-worker.js';

describe('Tier 1: Performance Optimizations Batch 2 (Issue #80)', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterEach(async () => {
    const sync = await getCloudSyncModule();
    sync.syncManager.disconnectVault();
    restoreFetch();
  });

  it('#2: runStartupMaintenance respects 7-day cooldown, negative cache, and importData clears state', async () => {
    const dbMod = await getDbModule();
    let fetchCalls = 0;

    await dbMod.saveMediaItem(
      {
        id: 'tv_maint_1',
        title: 'Maint Show',
        type: 'tv',
        source: 'tvmaze',
        externalId: 12345,
        tvmazeId: 12345,
        communityRating: 8.1
      },
      [{ seasonNumber: 1, episodeNumber: 1, title: 'Pilot', airDate: '2024-01-01', runtime: 40 }]
    );

    mockFetch(async (url) => {
      fetchCalls++;
      if (url.includes('api.tvmaze.com/shows/12345')) {
        return {
          ok: true,
          json: async () => ({ id: 12345, externals: {} }) // no new IDs -> negative cached
        };
      }
      return { ok: false, status: 404 };
    });

    const t0 = Date.UTC(2026, 5, 1, 0, 0, 0);
    const first = await dbMod.runStartupMaintenance({ now: t0 });
    assert.equal(first.backfilledRefsCount, 0);
    assert.equal(first.skippedPasses.length, 0);
    assert.equal(fetchCalls, 1);

    // Within 7-day cooldown -> all network passes skipped
    const second = await dbMod.runStartupMaintenance({ now: t0 + 24 * 60 * 60 * 1000 });
    assert.ok(second.skippedPasses.includes('heal'));
    assert.ok(second.skippedPasses.includes('crossRefs'));
    assert.ok(second.skippedPasses.includes('ratings'));
    assert.ok(second.skippedPasses.includes('collections'));
    assert.equal(fetchCalls, 1);

    // Negative cache honored even if forced pass runs crossRefs directly within cooldown
    const stateRec = await dbMod.getSetting(dbMod.STARTUP_MAINTENANCE_STATE_KEY);
    assert.ok(stateRec?.negativeCache?.crossRefs?.tv_maint_1);
    const cachedCount = await dbMod.backfillMediaCrossReferences({
      negativeCache: stateRec.negativeCache.crossRefs,
      now: t0 + 1000
    });
    assert.equal(cachedCount, 0);
    assert.equal(fetchCalls, 1);

    // Targeted showIds backfill works cleanly
    const targeted = await dbMod.backfillMissingMediaMetadata({ showIds: ['tv_maint_1'] });
    assert.equal(typeof targeted, 'number');

    // importData clears startup maintenance state
    await dbMod.importData({ media: [], episodes: [], settings: [] }, false);
    const cleared = await dbMod.getSetting(dbMod.STARTUP_MAINTENANCE_STATE_KEY);
    assert.equal(cleared, null);
  });

  it('#2: backfillMediaCrossReferences skips redundant writes when fetched IDs match existing values', async () => {
    const dbMod = await getDbModule();
    const item = await dbMod.saveMediaItem({
      id: 'tv_xref_same',
      title: 'Already Linked',
      type: 'tv',
      source: 'tvmaze',
      externalId: 777,
      tvmazeId: 777,
      imdbId: 'tt1234567',
      thetvdbId: 999
    });
    const beforeUpdatedAt = item.updatedAt;

    mockFetch(async () => ({
      ok: true,
      json: async () => ({
        id: 777,
        externals: { imdb: 'tt1234567', thetvdb: 999, themoviedb: null }
      })
    }));

    const updated = await dbMod.backfillMediaCrossReferences();
    assert.equal(updated, 0);
    const after = await dbMod.getMediaById('tv_xref_same');
    assert.equal(after.updatedAt, beforeUpdatedAt);
  });

  it('#3: bytesToBase64 chunks large payloads accurately and round-trips with base64ToBytes', async () => {
    const sync = await getCloudSyncModule();
    const len = 40_000; // > 2 x 16 KiB chunks
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = i % 256;
    }

    const encoded = sync.bytesToBase64(bytes);
    const decoded = sync.base64ToBytes(encoded);
    assert.equal(decoded.byteLength, len);
    assert.deepEqual(decoded, bytes);
  });

  it('#3: Cloudflare Worker supports ETag + 304 while remaining backwards-compatible, and SyncManager skips decrypt/encrypt/PUT when unchanged', async () => {
    const dbMod = await getDbModule();
    const sync = await getCloudSyncModule();

    const kvData = new Map();
    const kvMeta = new Map();
    const workerEnv = {
      SYNC_VAULTS: {
        get: async (k) => kvData.get(k) || null,
        getWithMetadata: async (k) => ({
          value: kvData.get(k) || null,
          metadata: kvMeta.get(k) || null
        }),
        put: async (k, v, opts) => {
          kvData.set(k, v);
          kvMeta.set(k, opts?.metadata || null);
        }
      }
    };

    let getCount = 0;
    let putCount = 0;
    let lastStatus = 0;
    let lastGetStatus = 0;
    let lastIfNoneMatch = null;

    mockFetch(async (url, init) => {
      const method = init?.method || 'GET';
      const req = new Request(url, {
        method,
        headers: init?.headers,
        body: init?.body
      });
      if (method === 'GET') {
        getCount++;
        lastIfNoneMatch = req.headers.get('If-None-Match');
      } else if (method === 'PUT') {
        putCount++;
      }
      const res = await workerModule.fetch(req, workerEnv);
      lastStatus = res.status;
      if (method === 'GET') {
        lastGetStatus = res.status;
      }
      return res;
    });

    await dbMod.saveMediaItem({
      id: 'sync_m1',
      title: 'Interstellar',
      type: 'movie',
      source: 'tmdb',
      externalId: 157336,
      tmdbId: 157336,
      status: 'completed'
    });

    const cfg = await sync.syncManager.createNewVault({
      provider: 'custom',
      customEndpoint: 'https://worker.example.com'
    });
    assert.equal(putCount, 1);
    assert.ok(cfg.lastSyncedEtag, 'createNewVault should persist ETag');
    assert.equal(cfg.hasPendingLocalChanges, false);

    // Backwards-compatible GET without If-None-Match still returns 200 JSON + ETag
    const legacyGet = await workerModule.fetch(
      new Request(`https://worker.example.com/api/vault/${cfg.vaultId}`, { method: 'GET' }),
      workerEnv
    );
    assert.equal(legacyGet.status, 200);
    assert.ok(legacyGet.headers.get('ETag'));
    assert.equal(legacyGet.headers.get('Access-Control-Expose-Headers'), 'ETag');

    // Sync with clean local state -> sends If-None-Match -> 304 Not Modified, 0 PUTs
    const changed304 = await sync.syncManager.syncNow();
    assert.equal(changed304, false);
    assert.equal(lastIfNoneMatch, cfg.lastSyncedEtag);
    assert.equal(lastStatus, 304);
    assert.equal(putCount, 1, '304 sync must not re-upload vault');

    // Even without ETag (legacy server), hasRemoteChanges === false skips PUT
    sync.syncManager.saveConfig({ ...sync.syncManager.getConfig(), lastSyncedEtag: null, hasPendingLocalChanges: false });
    const changedNoEtag = await sync.syncManager.syncNow();
    assert.equal(changedNoEtag, false);
    assert.equal(lastStatus, 200);
    assert.equal(putCount, 1, 'Unchanged merge must skip encrypt & PUT');

    // Local mutation marks dirty -> sends If-None-Match, gets 304 (skips full download), and uploads new state
    const etagBeforeDirty = sync.syncManager.getConfig().lastSyncedEtag;
    await dbMod.updateMediaRatingAndNotes('sync_m1', 10, 'Masterpiece');
    assert.equal(sync.syncManager.getConfig().hasPendingLocalChanges, true);

    await sync.syncManager.syncNow();
    assert.equal(lastIfNoneMatch, etagBeforeDirty, 'Dirty local state must still send If-None-Match');
    assert.equal(lastGetStatus, 304, 'Unchanged remote during dirty sync should return 304 Not Modified');
    assert.equal(putCount, 2, 'Dirty local state must upload updated vault');
    assert.equal(sync.syncManager.getConfig().hasPendingLocalChanges, false);
    assert.ok(getCount >= 2);

    // Concurrent remote edit while local is dirty -> If-None-Match returns 200, merges both edits, and uploads
    const etagBeforeConcurrent = sync.syncManager.getConfig().lastSyncedEtag;
    const currentBlob = kvData.get(`vault:${cfg.vaultId}`);
    const remotePayload = await sync.decryptPayload(JSON.parse(currentBlob), cfg.secretKey);
    const newerIso = new Date(Date.now() + 60_000).toISOString();
    remotePayload.media.push({
      id: 'sync_m2_remote',
      title: 'Dune',
      type: 'movie',
      source: 'tmdb',
      externalId: 438631,
      tmdbId: 438631,
      status: 'plan_to_watch',
      createdAt: newerIso,
      updatedAt: newerIso
    });
    const remoteEnv = await sync.encryptPayload(remotePayload, cfg.secretKey, 'other_dev');
    kvData.set(`vault:${cfg.vaultId}`, JSON.stringify(remoteEnv));
    kvMeta.set(`vault:${cfg.vaultId}`, { etag: '"remote-concurrent-etag"' });

    await dbMod.updateMediaRatingAndNotes('sync_m1', 9.5, 'Still awesome');
    await sync.syncManager.syncNow();
    assert.equal(lastIfNoneMatch, etagBeforeConcurrent);
    assert.equal(lastGetStatus, 200, 'Changed remote during dirty sync must return 200 OK');
    assert.equal(putCount, 3, 'Merged state must upload after concurrent remote edit');
    const mergedAfter = await dbMod.getAllMedia();
    assert.equal(mergedAfter.length, 2, 'Merge must preserve remote item alongside local edit');
    assert.equal(mergedAfter.find((m) => m.id === 'sync_m1')?.notes, 'Still awesome');
    assert.ok(mergedAfter.find((m) => m.id === 'sync_m2_remote'));
  });

  it('#6: fetchTMDBTVDetails caps concurrency at 4, retries 429/5xx, surfaces errors, and skips rewriting unchanged episodes', async () => {
    const dbMod = await getDbModule();
    const apiMod = await getApiModule();
    await dbMod.setSetting('tmdb_api_key', 'test-tmdb-key');

    const show = await dbMod.saveMediaItem(
      {
        id: 'tmdb_show_88',
        title: 'Multi Season Show',
        type: 'tv',
        source: 'tmdb',
        externalId: 88,
        tmdbId: 88,
        totalSeasons: 8,
        totalEpisodes: 8,
        airStatus: 'Returning Series',
        certification: 'TV-14'
      },
      Array.from({ length: 8 }, (_, i) => ({
        seasonNumber: i + 1,
        episodeNumber: 1,
        title: `S${i + 1}E1`,
        airDate: '2024-01-01',
        overview: 'Original overview preserved when only show metadata changes'
      }))
    );

    let inFlight = 0;
    let maxInFlight = 0;
    let retriedSeason2 = false;

    mockFetch(async (url) => {
      if (url.includes('/tv/88?')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            id: 88,
            name: 'Multi Season Show',
            status: 'Ended', // show metadata changed!
            first_air_date: '2024-01-01',
            seasons: Array.from({ length: 8 }, (_, i) => ({ season_number: i + 1 })),
            external_ids: {},
            content_ratings: { results: [{ iso_3166_1: 'US', rating: 'TV-14' }] },
            'watch/providers': { results: {} }
          })
        };
      }
      if (url.includes('/tv/88/season/')) {
        const match = url.match(/\/season\/(\d+)/);
        const sNum = Number(match[1]);
        inFlight++;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((r) => setTimeout(r, 15));
        inFlight--;

        if (sNum === 2 && !retriedSeason2) {
          retriedSeason2 = true;
          return {
            ok: false,
            status: 429,
            headers: { get: (k) => (k === 'Retry-After' ? '0' : null) }
          };
        }

        return {
          ok: true,
          status: 200,
          json: async () => ({
            episodes: [
              {
                season_number: sNum,
                episode_number: 1,
                name: `S${sNum}E1`,
                overview: 'Original overview preserved when only show metadata changes',
                air_date: '2024-01-01'
              }
            ]
          })
        };
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const syncRes = await apiMod.syncMediaEpisodes(show);
    assert.equal(retriedSeason2, true, 'Should retry 429 response');
    assert.ok(maxInFlight <= 4, `Expected max 4 concurrent season fetches, got ${maxInFlight}`);
    assert.equal(syncRes.error, undefined);
    const updatedShow = await dbMod.getMediaById('tmdb_show_88');
    assert.equal(updatedShow.airStatus, 'Ended');

    // Now simulate persistent failure on season 3 -> error surfaced without dropping local episodes
    mockFetch(async (url) => {
      if (url.includes('/tv/88?')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            id: 88,
            name: 'Multi Season Show',
            status: 'Ended',
            first_air_date: '2024-01-01',
            seasons: Array.from({ length: 8 }, (_, i) => ({ season_number: i + 1 })),
            external_ids: {},
            content_ratings: { results: [] },
            'watch/providers': { results: {} }
          })
        };
      }
      if (url.includes('/tv/88/season/3')) {
        return { ok: false, status: 500, headers: { get: () => null } };
      }
      const match = url.match(/\/season\/(\d+)/);
      const sNum = Number(match[1]);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          episodes: [{ season_number: sNum, episode_number: 1, name: `S${sNum}E1`, air_date: '2024-01-01' }]
        })
      };
    });

    const failRes = await apiMod.syncMediaEpisodes(updatedShow);
    assert.ok(failRes.error && failRes.error.includes('3'), 'Should surface failed season number in SyncResult.error');
    const epsAfterFail = await dbMod.getEpisodesForMedia('tmdb_show_88');
    assert.equal(epsAfterFail.length, 8, 'Existing local episodes must be preserved on partial season failure');
  });
});
