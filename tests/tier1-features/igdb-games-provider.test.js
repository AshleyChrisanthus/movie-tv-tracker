import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { getApiModule, getDbModule, resetDatabase, mockFetch, restoreFetch } from '../helpers/setup.js';
import worker, { resetIgdbTokenCache } from '../../server/cloudflare-sync-worker.js';
import igdbWorker, { resetIgdbTokenCache as resetStandaloneIgdbCache } from '../../server/cloudflare-igdb-worker.js';
import { isMediaMatch } from '../../src/utils/mediaMatch.ts';

function createMockKv() {
  const store = new Map();
  return {
    store,
    async get(key) {
      return store.has(key) ? store.get(key) : null;
    },
    async put(key, value) {
      store.set(key, value);
    },
    async delete(key) {
      store.delete(key);
    }
  };
}

const SAMPLE_IGDB_GAME = {
  id: 119133,
  name: 'Elden Ring',
  summary: 'An action RPG developed by FromSoftware.',
  first_release_date: 1645747200, // 2022-02-25T00:00:00Z
  total_rating: 94.3,
  total_rating_count: 1850,
  hypes: 1200,
  cover: { image_id: 'co4jni' },
  artworks: [{ image_id: 'ar1abc' }],
  screenshots: [{ image_id: 'sc1xyz' }],
  genres: [{ name: 'Role-playing (RPG)' }, { name: 'Adventure' }, { name: 'Adventure' }],
  platforms: [
    { id: 6, name: 'PC (Microsoft Windows)', abbreviation: 'PC' },
    { id: 167, name: 'PlayStation 5', abbreviation: 'PS5' }
  ],
  involved_companies: [
    { developer: true, publisher: false, company: { name: 'FromSoftware' } },
    { developer: false, publisher: true, company: { name: 'Bandai Namco Entertainment' } }
  ],
  franchises: [{ id: 1412, name: 'Elden Ring' }],
  collections: [{ id: 7654, name: 'Elden Ring Series' }]
};

const SAMPLE_TIME_TO_BEAT = {
  game_id: 119133,
  hastily: 126000, // 35h
  normally: 212400, // 59h
  completely: 486000, // 135h
  count: 420
};

describe('Tier 1: IGDB Cloudflare Worker Proxy & Client API (Issue #74)', () => {
  let apiModule;
  let dbModule;

  beforeEach(async () => {
    await resetDatabase();
    resetIgdbTokenCache();
    globalThis.localStorage.clear();
    apiModule = await getApiModule();
    dbModule = await getDbModule();
  });

  afterEach(() => {
    restoreFetch();
    resetIgdbTokenCache();
    globalThis.localStorage.clear();
  });

  it('preserves existing Cloud Sync vault GET/PUT and CORS OPTIONS headers', async () => {
    const kv = createMockKv();
    const env = { SYNC_VAULTS: kv };

    const optRes = await worker.fetch(
      new Request('https://worker.example.com/api/igdb/search?q=test', {
        method: 'OPTIONS',
        headers: { Origin: 'http://localhost:5173' }
      }),
      env
    );
    assert.equal(optRes.status, 200);
    assert.match(optRes.headers.get('Access-Control-Allow-Methods') || '', /POST/);
    assert.match(optRes.headers.get('Access-Control-Allow-Headers') || '', /X-Proxy-Key/);

    const putRes = await worker.fetch(
      new Request('https://worker.example.com/api/vault/vault_123', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5173' },
        body: JSON.stringify({ ciphertext: 'abc', iv: 'def' })
      }),
      env
    );
    assert.equal(putRes.status, 200);
    const putJson = await putRes.json();
    assert.equal(putJson.success, true);

    const getRes = await worker.fetch(
      new Request('https://worker.example.com/api/vault/vault_123', {
        method: 'GET',
        headers: { Origin: 'http://localhost:5173' }
      }),
      env
    );
    assert.equal(getRes.status, 200);
    const getJson = await getRes.json();
    assert.deepEqual(getJson, { ciphertext: 'abc', iv: 'def' });
  });

  it('returns 503 from /api/igdb/health when Twitch secrets are missing', async () => {
    const res = await worker.fetch(
      new Request('https://worker.example.com/api/igdb/health', { method: 'GET' }),
      { SYNC_VAULTS: createMockKv() }
    );
    assert.equal(res.status, 503);
    const json = await res.json();
    assert.match(json.error, /TWITCH_CLIENT_ID/);
  });

  it('caches Twitch OAuth token in KV and memory across /health and /search and sanitizes APICalypse queries', async () => {
    const kv = createMockKv();
    const env = {
      SYNC_VAULTS: kv,
      TWITCH_CLIENT_ID: 'twitch_id_1',
      TWITCH_CLIENT_SECRET: 'twitch_secret_1'
    };

    let tokenCalls = 0;
    let lastIgdbQuery = '';
    mockFetch(async (url, opts) => {
      if (url === 'https://id.twitch.tv/oauth2/token') {
        tokenCalls += 1;
        return new Response(JSON.stringify({ access_token: 'tok_abc', expires_in: 5000000 }), { status: 200 });
      }
      if (url === 'https://api.igdb.com/v4/games') {
        lastIgdbQuery = String(opts?.body || '');
        return new Response(JSON.stringify([SAMPLE_IGDB_GAME]), { status: 200 });
      }
      throw new Error('Unexpected fetch URL: ' + url);
    });

    const healthRes = await worker.fetch(
      new Request('https://worker.example.com/api/igdb/health', { method: 'GET' }),
      env
    );
    assert.equal(healthRes.status, 200);
    const healthJson = await healthRes.json();
    assert.equal(healthJson.ok, true);
    assert.equal(healthJson.tokenSource, 'fresh');
    assert.equal(tokenCalls, 1);
    assert.ok(kv.store.has('igdb:oauth_token'));

    const searchRes = await worker.fetch(
      new Request('https://worker.example.com/api/igdb/search?q=' + encodeURIComponent('Elden"; drop\\ring\nnow') + '&limit=50', {
        method: 'GET'
      }),
      env
    );
    assert.equal(searchRes.status, 200);
    const searchJson = await searchRes.json();
    assert.equal(searchJson.results.length, 1);
    assert.equal(tokenCalls, 1, 'Expected cached token reuse without extra Twitch calls');
    assert.match(lastIgdbQuery, /^search "Elden drop ring now";/);
    assert.match(lastIgdbQuery, /collections\.id, collections\.name/);
    assert.match(lastIgdbQuery, /limit 25;$/);
    assert.ok(!lastIgdbQuery.includes('time_to_beats'), 'Must not request time_to_beats inline on /v4/games');

    // Simulate cold Worker memory while KV still holds token
    resetIgdbTokenCache();
    const healthFromKv = await worker.fetch(
      new Request('https://worker.example.com/api/igdb/health', { method: 'GET' }),
      env
    );
    assert.equal(healthFromKv.status, 200);
    const kvJson = await healthFromKv.json();
    assert.equal(kvJson.tokenSource, 'kv');
    assert.equal(tokenCalls, 1);
  });

  it('invalidates cached token and retries once when IGDB returns 401', async () => {
    const kv = createMockKv();
    const env = {
      SYNC_VAULTS: kv,
      TWITCH_CLIENT_ID: 'twitch_id_2',
      TWITCH_CLIENT_SECRET: 'twitch_secret_2'
    };

    let tokenCalls = 0;
    let igdbCalls = 0;
    mockFetch(async (url, opts) => {
      if (url === 'https://id.twitch.tv/oauth2/token') {
        tokenCalls += 1;
        return new Response(
          JSON.stringify({ access_token: tokenCalls === 1 ? 'stale_tok' : 'fresh_tok', expires_in: 50000 }),
          { status: 200 }
        );
      }
      if (url === 'https://api.igdb.com/v4/games') {
        igdbCalls += 1;
        if (igdbCalls === 1) {
          assert.equal(opts.headers.Authorization, 'Bearer stale_tok');
          return new Response(JSON.stringify({ message: 'Unauthorized' }), { status: 401 });
        }
        assert.equal(opts.headers.Authorization, 'Bearer fresh_tok');
        return new Response(JSON.stringify([SAMPLE_IGDB_GAME]), { status: 200 });
      }
      throw new Error('Unexpected fetch URL: ' + url);
    });

    const res = await worker.fetch(
      new Request('https://worker.example.com/api/igdb/search?q=Elden', { method: 'GET' }),
      env
    );
    assert.equal(res.status, 200);
    assert.equal(tokenCalls, 2);
    assert.equal(igdbCalls, 2);
  });

  it('enforces optional IGDB_PROXY_KEY and ALLOWED_ORIGINS on IGDB routes', async () => {
    const env = {
      SYNC_VAULTS: createMockKv(),
      TWITCH_CLIENT_ID: 'id',
      TWITCH_CLIENT_SECRET: 'secret',
      IGDB_PROXY_KEY: 'my-secret-proxy-key',
      ALLOWED_ORIGINS: 'https://bingelog.example.com, http://localhost:5173'
    };

    mockFetch(async (url) => {
      if (url === 'https://id.twitch.tv/oauth2/token') {
        return new Response(JSON.stringify({ access_token: 'tok_ok', expires_in: 5000 }), { status: 200 });
      }
      return new Response(JSON.stringify([{ id: 1 }]), { status: 200 });
    });

    const blockedOrigin = await worker.fetch(
      new Request('https://worker.example.com/api/igdb/health', {
        headers: { Origin: 'https://evil.example.com', 'X-Proxy-Key': 'my-secret-proxy-key' }
      }),
      env
    );
    assert.equal(blockedOrigin.status, 403);

    const unauthorized = await worker.fetch(
      new Request('https://worker.example.com/api/igdb/health', {
        headers: { Origin: 'http://localhost:5173' }
      }),
      env
    );
    assert.equal(unauthorized.status, 401);

    const allowed = await worker.fetch(
      new Request('https://worker.example.com/api/igdb/health', {
        headers: { Origin: 'http://localhost:5173', 'X-Proxy-Key': 'my-secret-proxy-key' }
      }),
      env
    );
    assert.equal(allowed.status, 200);
  });

  it('serves /api/igdb/game/:id (tolerating failed time-to-beat), /franchise/:id, and /collection/:id', async () => {
    const env = {
      SYNC_VAULTS: createMockKv(),
      TWITCH_CLIENT_ID: 'id',
      TWITCH_CLIENT_SECRET: 'secret'
    };

    let failTtb = false;
    mockFetch(async (url) => {
      if (url === 'https://id.twitch.tv/oauth2/token') {
        return new Response(JSON.stringify({ access_token: 'tok_g', expires_in: 5000 }), { status: 200 });
      }
      if (url === 'https://api.igdb.com/v4/games') {
        return new Response(JSON.stringify([SAMPLE_IGDB_GAME]), { status: 200 });
      }
      if (url === 'https://api.igdb.com/v4/game_time_to_beats') {
        if (failTtb) return new Response('Server error', { status: 500 });
        return new Response(JSON.stringify([SAMPLE_TIME_TO_BEAT]), { status: 200 });
      }
      if (url === 'https://api.igdb.com/v4/franchises') {
        return new Response(JSON.stringify([{ id: 1412, name: 'Elden Ring', games: [SAMPLE_IGDB_GAME] }]), { status: 200 });
      }
      if (url === 'https://api.igdb.com/v4/collections') {
        return new Response(JSON.stringify([{ id: 7654, name: 'Elden Ring Series', games: [SAMPLE_IGDB_GAME] }]), { status: 200 });
      }
      throw new Error('Unexpected URL: ' + url);
    });

    const gameRes = await worker.fetch(new Request('https://worker.example.com/api/igdb/game/119133'), env);
    assert.equal(gameRes.status, 200);
    const gameJson = await gameRes.json();
    assert.equal(gameJson.game.id, 119133);
    assert.equal(gameJson.timeToBeat.normally, 212400);

    failTtb = true;
    const gameResFallback = await worker.fetch(new Request('https://worker.example.com/api/igdb/game/119133'), env);
    assert.equal(gameResFallback.status, 200);
    const fallbackJson = await gameResFallback.json();
    assert.equal(fallbackJson.game.id, 119133);
    assert.equal(fallbackJson.timeToBeat, null);

    const franchiseRes = await worker.fetch(new Request('https://worker.example.com/api/igdb/franchise/1412'), env);
    assert.equal(franchiseRes.status, 200);
    const franchiseJson = await franchiseRes.json();
    assert.equal(franchiseJson.franchise.name, 'Elden Ring');
    assert.equal(franchiseJson.franchise.games.length, 1);

    const collectionRes = await worker.fetch(new Request('https://worker.example.com/api/igdb/collection/7654'), env);
    assert.equal(collectionRes.status, 200);
    const collectionJson = await collectionRes.json();
    assert.equal(collectionJson.collection.name, 'Elden Ring Series');
  });

  it('resolves getIgdbProxyConfig precedence (settings > cloud_sync > none)', async () => {
    const noneCfg = await apiModule.getIgdbProxyConfig();
    assert.equal(noneCfg.source, 'none');
    assert.equal(noneCfg.proxyUrl, '');

    globalThis.localStorage.setItem(
      'bingelog_sync_config_v1',
      JSON.stringify({ provider: 'custom', customEndpoint: 'https://sync.example.com/' })
    );
    const syncCfg = await apiModule.getIgdbProxyConfig();
    assert.equal(syncCfg.source, 'cloud_sync');
    assert.equal(syncCfg.proxyUrl, 'https://sync.example.com');

    await dbModule.setSetting(apiModule.IGDB_PROXY_URL_SETTING_KEY, 'https://override.example.com///');
    await dbModule.setSetting(apiModule.IGDB_PROXY_KEY_SETTING_KEY, 'secret-k');
    const overrideCfg = await apiModule.getIgdbProxyConfig();
    assert.equal(overrideCfg.source, 'settings');
    assert.equal(overrideCfg.proxyUrl, 'https://override.example.com');
    assert.equal(overrideCfg.proxyKey, 'secret-k');
  });

  it('normalizes searchMedia(typeFilter: "game"), merges timeToBeat in fetchFullMediaDetails, and skips IGDB when unconfigured', async () => {
    // 1. When unconfigured, typeFilter: 'all' must make zero IGDB calls
    const seenUrls = [];
    mockFetch(async (url) => {
      seenUrls.push(String(url));
      return { ok: true, json: async () => [] };
    });
    await apiModule.searchMedia('scifi', { typeFilter: 'all' });
    assert.ok(!seenUrls.some(u => u.includes('/api/igdb/')), 'Should not call IGDB when proxy URL is unset');

    // 2. Configure proxy URL and search games + fetch details
    await dbModule.setSetting(apiModule.IGDB_PROXY_URL_SETTING_KEY, 'https://my-worker.workers.dev');
    await dbModule.setSetting(apiModule.IGDB_PROXY_KEY_SETTING_KEY, 'k123');

    mockFetch(async (url, opts) => {
      assert.equal(opts.headers['X-Proxy-Key'], 'k123');
      if (url.includes('/api/igdb/search')) {
        return { ok: true, json: async () => ({ results: [SAMPLE_IGDB_GAME] }) };
      }
      if (url.includes('/api/igdb/game/119133')) {
        return { ok: true, json: async () => ({ game: SAMPLE_IGDB_GAME, timeToBeat: SAMPLE_TIME_TO_BEAT }) };
      }
      throw new Error('Unexpected URL: ' + url);
    });

    const results = await apiModule.searchMedia('Elden Ring', { typeFilter: 'game' });
    assert.equal(results.length, 1);
    const g = results[0];
    assert.equal(g.source, 'igdb');
    assert.equal(g.type, 'game');
    assert.equal(g.igdbId, 119133);
    assert.equal(g.title, 'Elden Ring');
    assert.equal(g.year, 2022);
    assert.equal(g.releaseDate, '2022-02-25');
    assert.equal(g.rating, null);
    assert.equal(g.communityRating, 9.4);
    assert.equal(g.communityRatingCount, 1850);
    assert.equal(g.posterUrl, 'https://images.igdb.com/igdb/image/upload/t_cover_big_2x/co4jni.jpg');
    assert.equal(g.backdropUrl, 'https://images.igdb.com/igdb/image/upload/t_1080p/ar1abc.jpg');
    assert.deepEqual(g.genres, ['Role-playing (RPG)', 'Adventure']);
    assert.deepEqual(g.platforms, ['PC (Microsoft Windows)', 'PlayStation 5']);
    assert.equal(g.developer, 'FromSoftware');
    assert.equal(g.publisher, 'Bandai Namco Entertainment');
    assert.equal(g.gameFranchiseId, 1412);
    assert.equal(g.gameCollectionId, 7654);

    const details = await apiModule.fetchFullMediaDetails({
      ...g,
      selectedPlatform: 'PC (Microsoft Windows)',
      hoursPlayed: 42,
      completionPercent: 60,
      rating: 9.5,
      status: 'watching',
      notes: 'Amazing bosses'
    });
    assert.equal(details.media.estimatedPlaytimeHours, 59);
    assert.equal(details.media.selectedPlatform, 'PC (Microsoft Windows)');
    assert.equal(details.media.hoursPlayed, 42);
    assert.equal(details.media.completionPercent, 60);
    assert.equal(details.media.rating, 9.5);
    assert.equal(details.media.notes, 'Amazing bosses');
    assert.deepEqual(details.episodes, []);
  });

  it('matches games by igdb source externalId and cross-source igdbId', () => {
    assert.equal(
      isMediaMatch(
        { source: 'igdb', externalId: 119133, type: 'game', title: 'Elden Ring' },
        { source: 'igdb', externalId: '119133', type: 'game', title: 'Elden Ring' }
      ),
      true
    );
    assert.equal(
      isMediaMatch(
        { source: 'igdb', externalId: 119133, type: 'game', title: 'Elden Ring' },
        { source: 'custom', igdbId: 119133, type: 'game', title: 'ELDEN RING' }
      ),
      true
    );
    assert.equal(
      isMediaMatch(
        { source: 'igdb', externalId: 119133, type: 'game', title: 'Elden Ring' },
        { source: 'igdb', externalId: 99999, type: 'game', title: 'Elden Ring' }
      ),
      false
    );
  });

  it('skips IGDB in searchMedia(typeFilter: "all") when includeGames is false/omitted even if configured, and queries IGDB when includeGames is true', async () => {
    await dbModule.setSetting(apiModule.IGDB_PROXY_URL_SETTING_KEY, 'https://my-worker.workers.dev');

    let seenUrls = [];
    mockFetch(async (url) => {
      seenUrls.push(String(url));
      if (String(url).includes('/api/igdb/search')) {
        return { ok: true, json: async () => ({ results: [SAMPLE_IGDB_GAME] }) };
      }
      return { ok: true, json: async () => [] };
    });

    await apiModule.searchMedia('dune', { typeFilter: 'all' });
    assert.ok(!seenUrls.some(u => u.includes('/api/igdb/')), 'Default all-search must NOT hit IGDB even when configured');

    seenUrls = [];
    const withGames = await apiModule.searchMedia('dune', { typeFilter: 'all', includeGames: true });
    assert.ok(seenUrls.some(u => u.includes('/api/igdb/search')), 'all-search with includeGames: true MUST hit IGDB');
    assert.ok(withGames.some(item => item.type === 'game' && item.source === 'igdb'));
  });

  it('serves standalone IGDB worker routes without KV or vault endpoints and returns rich fields', async () => {
    resetStandaloneIgdbCache();
    const env = { TWITCH_CLIENT_ID: 'cid', TWITCH_CLIENT_SECRET: 'csec' };
    let igdbQueryBody = '';

    mockFetch(async (url, opts) => {
      if (String(url).includes('id.twitch.tv/oauth2/token')) {
        return { ok: true, json: async () => ({ access_token: 'tok_standalone', expires_in: 3600 }) };
      }
      if (String(url).includes('api.igdb.com/v4/games')) {
        igdbQueryBody = String(opts?.body || '');
        return { ok: true, json: async () => [SAMPLE_IGDB_GAME] };
      }
      if (String(url).includes('api.igdb.com/v4/game_time_to_beats')) {
        return { ok: true, json: async () => [SAMPLE_TIME_TO_BEAT] };
      }
      return { ok: false, status: 404, text: async () => 'not found' };
    });

    const vaultRes = await igdbWorker.fetch(new Request('https://igdb.workers.dev/api/vault/test'), env);
    assert.equal(vaultRes.status, 404);

    const gameRes = await igdbWorker.fetch(new Request('https://igdb.workers.dev/api/igdb/game/119133'), env);
    assert.equal(gameRes.status, 200);
    const body = await gameRes.json();
    assert.equal(body.game.id, 119133);
    assert.equal(body.timeToBeat.normally, 212400);
    assert.match(igdbQueryBody, /similar_games\.id/);
    assert.match(igdbQueryBody, /remasters\.id/);
    assert.match(igdbQueryBody, /websites\.url/);
    resetStandaloneIgdbCache();
  });

  it('normalizes 3-tier playtime, critic/player ratings, age rating, related & similar games, store links, and caches series offline', async () => {
    const richGame = {
      ...SAMPLE_IGDB_GAME,
      aggregated_rating: 96,
      aggregated_rating_count: 100,
      rating: 91,
      rating_count: 500,
      game_type: { id: 0, type: 'Main Game' },
      remasters: [{ id: 222, name: 'Elden Ring Enhanced', first_release_date: 1735689600, total_rating: 95, cover: { image_id: 'co999' } }],
      similar_games: [{ id: 333, name: 'Dark Souls III', first_release_date: 1458777600, total_rating: 89, platforms: [{ abbreviation: 'PC' }] }],
      websites: [{ url: 'https://store.steampowered.com/app/1245620/ELDEN_RING/', type: { type: 'Steam' } }],
      videos: [{ video_id: 'E3Huy2cdih0', name: 'Official Trailer' }],
      release_dates: [{ date: 1645747200, human: 'Feb 25, 2022', platform: { abbreviation: 'PC' } }],
      game_modes: [{ name: 'Single player' }, { name: 'Co-operative' }],
      multiplayer_modes: [{ onlinecoop: true, onlinecoopmax: 3 }],
      player_perspectives: [{ name: 'Third person' }],
      themes: [{ name: 'Open world' }],
      game_engines: [{ name: 'Proprietary' }],
      age_ratings: [{ organization: { name: 'ESRB' }, rating_category: { rating: 'M' } }],
      collections: [
        { id: 7654, name: 'Elden Ring Series' },
        { id: 9999, name: 'Soulsborne' }
      ],
      franchises: [
        { id: 1412, name: 'Elden Ring' },
        { id: 1500, name: 'FromSoftware Action RPG' }
      ]
    };

    const norm = apiModule.normalizeIGDBGame(richGame, SAMPLE_TIME_TO_BEAT);
    assert.deepEqual(norm.gameCollections, [
      { id: 7654, name: 'Elden Ring Series' },
      { id: 9999, name: 'Soulsborne' }
    ]);
    assert.deepEqual(norm.gameFranchises, [
      { id: 1412, name: 'Elden Ring' },
      { id: 1500, name: 'FromSoftware Action RPG' }
    ]);
    assert.equal(norm.gameCollectionId, 7654);
    assert.equal(norm.gameFranchiseId, 1412);
    assert.equal(norm.playtimeMainHours, 35);
    assert.equal(norm.playtimeMainExtrasHours, 59);
    assert.equal(norm.playtimeCompletionistHours, 135);
    assert.equal(norm.criticRating, 9.6);
    assert.equal(norm.playerRating, 9.1);
    assert.equal(norm.certification, 'M');
    assert.equal(norm.gameType, 'main_game');
    assert.equal(norm.relatedGames?.length, 1);
    assert.equal(norm.relatedGames?.[0].relation, 'remaster');
    assert.equal(norm.similarGames?.[0].title, 'Dark Souls III');
    assert.equal(norm.storeLinks?.[0].store, 'steam');
    assert.equal(norm.trailers?.[0].videoId, 'E3Huy2cdih0');
    assert.equal(norm.platformReleaseDates?.[0].platform, 'PC');
    assert.equal(norm.multiplayerInfo?.onlineCoop, true);
    assert.equal(norm.multiplayerInfo?.maxOnlineCoopPlayers, 3);

    await dbModule.setSetting(apiModule.IGDB_PROXY_URL_SETTING_KEY, 'https://igdb.workers.dev');
    let fetchCount = 0;
    mockFetch(async () => {
      fetchCount++;
      return {
        ok: true,
        json: async () => ({
          collection: {
            id: 7654,
            name: 'Elden Ring Series',
            games: [richGame],
            as_parent_relations: [{ child_collection: { id: 8000, name: 'Elden Ring Spin-offs' } }]
          }
        })
      };
    });

    const first = await apiModule.fetchIGDBFranchise(7654, 'collection');
    assert.equal(first?.relatedCollections?.[0]?.name, 'Elden Ring Spin-offs');
    assert.equal(fetchCount, 1);

    const second = await apiModule.fetchIGDBFranchise(7654, 'collection');
    assert.equal(second?.name, 'Elden Ring Series');
    assert.equal(fetchCount, 1, 'Second fetch within TTL must hit offline cache');
  });
});
