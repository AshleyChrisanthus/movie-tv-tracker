import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  getDbModule,
  getApiModule,
  getTimezoneModule,
  getLiveTickerModule,
  getCloudSyncModule,
  getExportServiceModule,
  resetDatabase,
  mockFetch,
  restoreFetch
} from '../helpers/setup.js';
import {
  WEATHER_CACHE_TTL_MS,
  RESPONSIVE_UI_GEOCODE_CACHE_KEY,
  isWeatherCacheFresh,
  getMsUntilNextMinute,
  reverseGeocodeLocation
} from '../../src/responsive-ui/atmosphereService.ts';

describe('Tier 1: Performance Optimizations Batch 1 (Issue #79)', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterEach(() => {
    restoreFetch();
  });

  it('#4: createEpisodeAirChecker matches isEpisodeAired for dated and undated TBA episodes', async () => {
    const tz = await getTimezoneModule();
    const now = Date.UTC(2026, 6, 15, 12, 0, 0);
    const episodes = [
      { seasonNumber: 1, episodeNumber: 1, airDate: '2026-01-10', airstamp: '2026-01-10T20:00:00Z' },
      { seasonNumber: 1, episodeNumber: 2 }, // undated between two aired episodes -> aired
      { seasonNumber: 1, episodeNumber: 3, airDate: '2026-01-24', airstamp: '2026-01-24T20:00:00Z' },
      { seasonNumber: 2, episodeNumber: 1, airDate: '2026-08-01', airstamp: '2026-08-01T20:00:00Z' },
      { seasonNumber: 2, episodeNumber: 2 }, // undated after future episode -> un-aired
      { seasonNumber: 3, episodeNumber: 1 }, // undated in later season after future -> un-aired
      { seasonNumber: 4, episodeNumber: 1 } // undated with earlier future -> un-aired
    ];

    const checker = tz.createEpisodeAirChecker(episodes, 'America/New_York', now);
    for (const ep of episodes) {
      assert.equal(
        checker(ep),
        tz.isEpisodeAired(ep, 'America/New_York', now, episodes),
        `Mismatch for S${ep.seasonNumber}E${ep.episodeNumber}`
      );
    }

    assert.equal(checker(episodes[0]), true);
    assert.equal(checker(episodes[1]), true);
    assert.equal(checker(episodes[3]), false);
    assert.equal(checker(episodes[4]), false);
    assert.equal(tz.getSystemTimeZone(), tz.getSystemTimeZone());
  });

  it('#5: subscribeLiveTicker registers and unsubscribes listeners cleanly', async () => {
    const ticker = await getLiveTickerModule();
    const received = [];
    const unsubscribe = ticker.subscribeLiveTicker((now) => received.push(now));

    ticker.triggerLiveTick(1000);
    ticker.triggerLiveTick(2000);
    unsubscribe();
    ticker.triggerLiveTick(3000);

    assert.deepEqual(received, [1000, 2000]);
  });

  it('#8: batched episode updates preserve fields and use compound season index', async () => {
    const dbMod = await getDbModule();
    const show = await dbMod.saveMediaItem(
      { id: 'batch_show', title: 'Batch Show', type: 'tv', source: 'custom', status: 'plan_to_watch' },
      [
        { seasonNumber: 1, episodeNumber: 1, title: 'S1E1', overview: 'Keep me 1', airDate: '2024-01-01', runtime: 42 },
        { seasonNumber: 1, episodeNumber: 2, title: 'S1E2', overview: 'Keep me 2', airDate: '2024-01-08', runtime: 45 },
        { seasonNumber: 2, episodeNumber: 1, title: 'S2E1', overview: 'Keep me 3', airDate: '2025-01-01', runtime: 50 }
      ]
    );

    await dbMod.setExactProgress(show.id, 1, 1, true);
    let eps = await dbMod.getEpisodesForMedia(show.id);
    assert.equal(eps[0].isWatched, 1);
    assert.equal(eps[0].overview, 'Keep me 1');
    assert.equal(eps[0].runtime, 42);
    assert.equal(eps[1].isWatched, 0);

    await dbMod.markEpisodesUpToWatched(show.id, 1, 2);
    eps = await dbMod.getEpisodesForMedia(show.id);
    assert.equal(eps[0].isWatched, 1);
    assert.equal(eps[1].isWatched, 1);
    assert.equal(eps[2].isWatched, 0);

    await dbMod.setSeasonWatched(show.id, 2, true);
    eps = await dbMod.getEpisodesForMedia(show.id);
    assert.equal(eps[2].isWatched, 1);
    assert.equal(eps[2].overview, 'Keep me 3');

    await dbMod.setSeasonWatched(show.id, 2, false);
    eps = await dbMod.getEpisodesForMedia(show.id);
    assert.equal(eps[2].isWatched, 0);

    await dbMod.updateMediaStatus(show.id, 'completed');
    eps = await dbMod.getEpisodesForMedia(show.id);
    assert.ok(eps.every((e) => e.isWatched === 1));
    assert.equal((await dbMod.getMediaById(show.id)).watchedEpisodesCount, 3);
  });

  it('#9: mergeSyncPayload deduplicates across IMDb, TMDB, TVMaze, IGDB, and title indexes', async () => {
    const sync = await getCloudSyncModule();
    const localMedia = [
      {
        id: 'loc_1',
        title: 'Dune',
        type: 'movie',
        source: 'tmdb',
        externalId: 438631,
        tmdbId: 438631,
        imdbId: 'tt1160419',
        year: 2021,
        updatedAt: '2026-01-01T00:00:00.000Z'
      },
      {
        id: 'loc_2',
        title: 'Hades',
        type: 'game',
        source: 'igdb',
        externalId: 113112,
        igdbId: 113112,
        year: 2020,
        updatedAt: '2026-01-01T00:00:00.000Z'
      }
    ];

    const remotePayload = {
      version: 1,
      updatedAt: '2026-01-02T00:00:00.000Z',
      deviceId: 'remote',
      media: [
        {
          id: 'rem_1',
          title: 'Dune',
          type: 'movie',
          source: 'custom',
          imdbId: 'tt1160419',
          year: 2021,
          rating: 9,
          updatedAt: '2026-01-02T00:00:00.000Z'
        },
        {
          id: 'rem_2',
          title: 'Hades',
          type: 'game',
          source: 'custom',
          igdbId: 113112,
          year: 2020,
          hoursPlayed: 12,
          updatedAt: '2026-01-02T00:00:00.000Z'
        }
      ],
      episodes: [],
      customLists: [],
      canvases: [],
      tombstones: []
    };

    const res = sync.mergeSyncPayload(
      { media: localMedia, episodes: [], customLists: [], canvases: [], tombstones: [] },
      remotePayload
    );

    assert.equal(res.mergedMedia.length, 2);
    assert.equal(res.deletedMediaIds.length, 2);
    const dune = res.mergedMedia.find((m) => m.title === 'Dune');
    assert.equal(dune.id, 'loc_1');
    assert.equal(dune.rating, 9);
    const hades = res.mergedMedia.find((m) => m.title === 'Hades');
    assert.equal(hades.id, 'loc_2');
    assert.equal(hades.hoursPlayed, 12);
  });

  it('#10: exportAllData minimal mode returns deduplicated watched + custom episodes and saveExportToLocal avoids double serialization', async () => {
    const dbMod = await getDbModule();
    const exportMod = await getExportServiceModule();

    await dbMod.saveMediaItem(
      { id: 'tv_exp', title: 'TV Exp', type: 'tv', source: 'tvmaze', externalId: 1 },
      [
        { seasonNumber: 1, episodeNumber: 1, title: 'E1', isWatched: 1 },
        { seasonNumber: 1, episodeNumber: 2, title: 'E2', isWatched: 0 }
      ]
    );
    await dbMod.saveMediaItem(
      { id: 'cust_exp', title: 'Custom Exp', type: 'tv', source: 'custom' },
      [
        { seasonNumber: 1, episodeNumber: 1, title: 'CE1', isWatched: 1 },
        { seasonNumber: 1, episodeNumber: 2, title: 'CE2', isWatched: 0 }
      ]
    );

    const minimal = await dbMod.exportAllData({ mode: 'minimal' });
    const ids = minimal.episodes.map((e) => e.id).sort();
    assert.deepEqual(ids, ['cust_exp_S1E1', 'cust_exp_S1E2', 'tv_exp_S1E1']);

    let capturedBody = null;
    mockFetch(async (url, init) => {
      if (url === '/api/export') {
        capturedBody = init?.body;
        return new Response(JSON.stringify({ success: true, filename: 'backup.json' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const saveRes = await exportMod.saveExportToLocal('backup.json', { mode: 'minimal' });
    assert.equal(saveRes.success, true);
    assert.equal(saveRes.method, 'local_server');
    const parsed = JSON.parse(capturedBody);
    assert.equal(parsed.filename, 'backup.json');
    assert.equal(parsed.payload.backupMode, 'minimal');
    assert.equal(parsed.payload.episodes.length, 3);
  });

  it('#11: fetchTMDBCollection enforces 24h TTL, coalesces in-flight fetches, and syncMovieStreamingDetails skips unchanged writes', async () => {
    const dbMod = await getDbModule();
    const apiMod = await getApiModule();
    await dbMod.setSetting('tmdb_api_key', 'test-tmdb-key');

    let collectionFetchCount = 0;
    mockFetch(async (url) => {
      if (url.includes('/collection/999')) {
        collectionFetchCount++;
        await new Promise((r) => setTimeout(r, 10));
        return {
          ok: true,
          json: async () => ({
            id: 999,
            name: 'Test Trilogy',
            overview: 'Overview',
            parts: [{ id: 10, title: 'Part 1', release_date: '2020-01-01' }]
          })
        };
      }
      if (url.includes('/movie/555')) {
        return {
          ok: true,
          json: async () => ({
            id: 555,
            title: 'Unchanged Movie',
            release_date: '2022-01-01',
            runtime: 120,
            vote_average: 7.5,
            vote_count: 100,
            belongs_to_collection: null,
            release_dates: { results: [] },
            'watch/providers': { results: {} }
          })
        };
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    // Coalesce concurrent requests
    const [c1, c2] = await Promise.all([
      apiMod.fetchTMDBCollection(999),
      apiMod.fetchTMDBCollection(999)
    ]);
    assert.equal(collectionFetchCount, 1);
    assert.equal(c1.name, 'Test Trilogy');
    assert.equal(c2.name, 'Test Trilogy');

    // Warm cache hit within 24h TTL
    const c3 = await apiMod.fetchTMDBCollection(999);
    assert.equal(collectionFetchCount, 1);
    assert.equal(c3.id, 999);

    // Force refresh bypasses cache
    await apiMod.fetchTMDBCollection(999, { forceRefresh: true });
    assert.equal(collectionFetchCount, 2);

    // Conditional movie write skip
    const savedMovie = await dbMod.saveMediaItem({
      id: 'movie_555',
      title: 'Unchanged Movie',
      type: 'movie',
      source: 'tmdb',
      externalId: 555,
      tmdbId: 555,
      runtime: 120,
      theatricalReleaseDate: '2022-01-01',
      communityRating: 7.5,
      communityRatingCount: 100,
      streamingProviders: []
    });
    const beforeUpdatedAt = savedMovie.updatedAt;
    await new Promise((r) => setTimeout(r, 10));

    const syncRes = await apiMod.syncMovieStreamingDetails(savedMovie, 'US', 'test-tmdb-key');
    assert.equal(syncRes.hasUpdates, false);
    const afterMovie = await dbMod.getMediaById('movie_555');
    assert.equal(afterMovie.updatedAt, beforeUpdatedAt, 'Unchanged movie should not rewrite updatedAt');
    assert.ok(afterMovie.lastSyncedAt, 'lastSyncedAt should be touched');
  });

  it('#12: Responsive UI cache helpers enforce TTL, minute boundary, and geocode caching', async () => {
    const now = Date.UTC(2026, 5, 1, 10, 30, 15, 0);
    assert.equal(getMsUntilNextMinute(now), 45_000);
    assert.equal(getMsUntilNextMinute(Date.UTC(2026, 5, 1, 10, 30, 0, 0)), 60_000);

    assert.equal(isWeatherCacheFresh({ fetchedAt: now - WEATHER_CACHE_TTL_MS + 1000 }, now), true);
    assert.equal(isWeatherCacheFresh({ fetchedAt: now - WEATHER_CACHE_TTL_MS - 1 }, now), false);
    assert.equal(isWeatherCacheFresh({ fetchedAt: undefined }, now), false);

    let geocodeCalls = 0;
    mockFetch(async (url) => {
      if (url.includes('reverse-geocode-client')) {
        geocodeCalls++;
        return {
          ok: true,
          json: async () => ({
            city: 'Melbourne',
            principalSubdivision: 'Victoria',
            countryName: 'Australia'
          })
        };
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const loc1 = await reverseGeocodeLocation(-37.8136, 144.9631, 'Local');
    const loc2 = await reverseGeocodeLocation(-37.814, 144.962, 'Local');
    assert.equal(geocodeCalls, 1);
    assert.equal(loc1.name, 'Melbourne');
    assert.equal(loc2.name, 'Melbourne');
    assert.ok(localStorage.getItem(RESPONSIVE_UI_GEOCODE_CACHE_KEY));
  });
});
