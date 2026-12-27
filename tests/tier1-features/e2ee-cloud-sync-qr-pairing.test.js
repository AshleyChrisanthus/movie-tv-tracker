import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  getDbModule,
  getCloudSyncModule,
  resetDatabase,
  mockFetch,
  restoreFetch
} from '../helpers/setup.js';
import workerModule from '../../server/cloudflare-sync-worker.js';

describe('Tier 1 — E2EE Zero-Knowledge Cloud Sync & QR Device Pairing (Issue #49)', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterEach(async () => {
    const sync = await getCloudSyncModule();
    sync.syncManager.disconnectVault();
    restoreFetch();
  });

  it('encrypts and decrypts payloads with AES-GCM 256-bit and fresh 12-byte IVs, rejecting tampered ciphertexts', async () => {
    const sync = await getCloudSyncModule();

    const secretKey = await sync.generateSecretKey();
    assert.equal(secretKey.length, 43, 'Base64URL encoded 32-byte key should be 43 chars');
    assert.equal(sync.base64UrlToBytes(secretKey).byteLength, 32);

    const vaultId = sync.generateVaultId();
    assert.match(vaultId, /^[a-f0-9]{32}$/);

    const samplePayload = {
      version: 1,
      updatedAt: new Date().toISOString(),
      deviceId: 'dev_desktop_1',
      media: [
        {
          id: 'media_sev_1',
          title: 'Severance',
          type: 'tv',
          status: 'watching',
          source: 'tvmaze',
          externalId: 44933,
          year: 2022,
          totalEpisodes: 2,
          watchedEpisodesCount: 1,
          createdAt: '2026-10-01T00:00:00.000Z',
          updatedAt: '2026-10-27T10:00:00.000Z'
        }
      ],
      episodes: [
        {
          id: 'media_sev_1_S1E1',
          mediaId: 'media_sev_1',
          seasonNumber: 1,
          episodeNumber: 1,
          title: 'Good News About Hell',
          isWatched: 1,
          watchedAt: '2026-10-27T10:00:00.000Z'
        }
      ],
      customLists: [],
      canvases: [],
      tombstones: []
    };

    const env1 = await sync.encryptPayload(samplePayload, secretKey, 'dev_desktop_1');
    const env2 = await sync.encryptPayload(samplePayload, secretKey, 'dev_desktop_1');

    assert.equal(env1.v, 1);
    assert.notEqual(env1.iv, env2.iv, 'Every encryption must use a fresh random 12-byte IV');
    assert.notEqual(env1.ciphertext, env2.ciphertext);
    assert.ok(!env1.ciphertext.includes('Severance'), 'Ciphertext must not leak plaintext');

    const decrypted = await sync.decryptPayload(env1, secretKey);
    assert.equal(decrypted.media[0].title, 'Severance');
    assert.equal(decrypted.episodes[0].isWatched, 1);

    // Wrong key must fail authentication
    const wrongKey = await sync.generateSecretKey();
    await assert.rejects(async () => {
      await sync.decryptPayload(env1, wrongKey);
    });

    // PBKDF2 passphrase derivation
    const derived1 = await sync.deriveKeyFromPassphrase('correct horse battery staple');
    const saltBytes = sync.base64ToBytes(derived1.salt);
    const derived2 = await sync.deriveKeyFromPassphrase('correct horse battery staple', saltBytes);
    assert.equal(derived1.secretKey, derived2.secretKey);
  });

  it('validates reference Cloudflare Worker KV store and QR code SVG generator', async () => {
    const sync = await getCloudSyncModule();

    // Test QR SVG generator with a full pairing URL
    const pairingUrl =
      'https://bingelog.example.com/#sync=v1:0123456789abcdef0123456789abcdef:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopq:custom:https%3A%2F%2Fworker.example.com';
    const matrix = sync.generateQrMatrix(pairingUrl);
    assert.ok(matrix.length >= 21 && matrix.length <= 73);
    const svg = sync.generateQrSvg(pairingUrl);
    assert.ok(svg.startsWith('<svg') && svg.includes('<path d="M'));

    // Test reference Cloudflare Worker (GET / PUT / OPTIONS)
    const kvMap = new Map();
    const mockEnv = {
      SYNC_VAULTS: {
        get: async (k) => kvMap.get(k) || null,
        put: async (k, v) => {
          kvMap.set(k, v);
        }
      }
    };

    const optRes = await workerModule.fetch(
      new Request('https://worker.example.com/api/vault/testvault1', {
        method: 'OPTIONS',
        headers: { Origin: 'https://bingelog.example.com' }
      }),
      mockEnv
    );
    assert.equal(optRes.status, 200);
    assert.equal(
      optRes.headers.get('Access-Control-Allow-Origin'),
      'https://bingelog.example.com'
    );

    const getMissing = await workerModule.fetch(
      new Request('https://worker.example.com/api/vault/testvault1', { method: 'GET' }),
      mockEnv
    );
    assert.equal(getMissing.status, 404);

    const putRes = await workerModule.fetch(
      new Request('https://worker.example.com/api/vault/testvault1', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          v: 1,
          iv: 'dGVzdGl2MTIzNDU2',
          ciphertext: 'ZW5jcnlwdGVk',
          updatedAt: new Date().toISOString(),
          deviceId: 'dev_1'
        })
      }),
      mockEnv
    );
    assert.equal(putRes.status, 200);

    const getFound = await workerModule.fetch(
      new Request('https://worker.example.com/api/vault/testvault1', { method: 'GET' }),
      mockEnv
    );
    assert.equal(getFound.status, 200);
    const body = await getFound.json();
    assert.equal(body.ciphertext, 'ZW5jcnlwdGVk');
  });

  it('pairs Desktop and Mobile PWA via #sync=v1:... hash, syncs +1 Ep and books, and propagates deletion tombstones', async () => {
    const dbMod = await getDbModule();
    const sync = await getCloudSyncModule();

    // Simulated cloud locker backed by our reference Cloudflare Worker
    const kvStore = new Map();
    const workerEnv = {
      SYNC_VAULTS: {
        get: async (k) => kvStore.get(k) || null,
        put: async (k, v) => {
          kvStore.set(k, v);
        }
      }
    };

    mockFetch(async (url, init) => {
      const req = new Request(url, {
        method: init?.method || 'GET',
        headers: init?.headers,
        body: init?.body
      });
      return await workerModule.fetch(req, workerEnv);
    });

    // 1. Desktop creates a TV show with 3 episodes (1 watched) and a Book
    const show = await dbMod.saveMediaItem(
      {
        title: 'Andor',
        type: 'tv',
        source: 'tvmaze',
        externalId: 48020,
        imdbId: 'tt9253284',
        year: 2022,
        airStatus: 'Returning Series',
        status: 'watching'
      },
      [
        { seasonNumber: 1, episodeNumber: 1, title: 'Kassa', airDate: '2022-09-21', isWatched: 1 },
        { seasonNumber: 1, episodeNumber: 2, title: 'That Would Be Me', airDate: '2022-09-21', isWatched: 0 },
        { seasonNumber: 1, episodeNumber: 3, title: 'Reckoning', airDate: '2022-09-21', isWatched: 0 }
      ]
    );

    const book = await dbMod.saveMediaItem({
      title: 'Project Hail Mary',
      type: 'book',
      source: 'openlibrary',
      externalId: 'OL2000W',
      author: 'Andy Weir',
      totalPages: 496,
      currentPage: 100,
      status: 'watching'
    });

    // Desktop creates a new E2EE Sync Vault
    const desktopConfig = await sync.syncManager.createNewVault({
      provider: 'custom',
      customEndpoint: 'https://worker.example.com'
    });
    assert.ok(desktopConfig.vaultId);
    assert.equal(desktopConfig.secretKey.length, 43);

    // Verify encrypted envelope was uploaded to cloud KV
    const rawCloudBlob = kvStore.get(`vault:${desktopConfig.vaultId}`);
    assert.ok(rawCloudBlob, 'Encrypted vault envelope should be stored in cloud KV');
    assert.ok(!rawCloudBlob.includes('Andor'), 'Cloud KV blob must be zero-knowledge ciphertext');

    const pairingUrl = sync.syncManager.getPairingUrl();
    assert.ok(pairingUrl.includes(`#sync=v1:${desktopConfig.vaultId}:${desktopConfig.secretKey}`));

    // Snapshot Desktop state before simulating Mobile device
    const desktopSnapshot = await dbMod.exportAllData({ mode: 'full' });
    const desktopConfigRaw = localStorage.getItem(sync.CONFIG_STORAGE_KEY);

    // 2. Simulate fresh Mobile PWA opening the QR pairing URL (#sync=v1:...)
    await resetDatabase();
    const hashPart = '#' + pairingUrl.split('#')[1];
    globalThis.window.location = {
      protocol: 'https:',
      hostname: 'bingelog.example.com',
      origin: 'https://bingelog.example.com',
      pathname: '/',
      search: '',
      hash: hashPart
    };
    let replacedUrl = null;
    globalThis.window.history = {
      replaceState: (_state, _title, url) => {
        replacedUrl = url;
        globalThis.window.location.hash = '';
      }
    };
    const prevConfirm = globalThis.window.confirm;
    let confirmPrompt = null;
    globalThis.window.confirm = (msg) => {
      confirmPrompt = msg;
      return true;
    };

    let paired = false;
    try {
      paired = await sync.syncManager.checkUrlPairing();
    } finally {
      globalThis.window.confirm = prevConfirm;
    }
    assert.equal(paired, true, 'Mobile PWA should detect and consume #sync=v1:... hash after user confirmation');
    assert.ok(confirmPrompt && confirmPrompt.includes(desktopConfig.vaultId), 'Confirmation prompt must display Vault ID');
    assert.ok(confirmPrompt.includes('https://worker.example.com'), 'Confirmation prompt must display target endpoint');
    assert.equal(replacedUrl, '/', 'URL hash must be scrubbed immediately via history.replaceState');
    assert.equal(globalThis.window.location.hash, '');

    // Verify Mobile decrypted and imported Desktop's library
    const mobileMedia = await dbMod.getAllMedia();
    assert.equal(mobileMedia.length, 2);
    const mobileAndor = mobileMedia.find((m) => m.title === 'Andor');
    assert.ok(mobileAndor);
    assert.equal(mobileAndor.watchedEpisodesCount, 1);

    // 3. On Mobile PWA: log +1 Ep on Andor (S1E2), update book pages to 250, and delete the book?
    // First let's test +1 Ep and book update syncing back to Desktop, then test deletion tombstone!
    await dbMod.toggleEpisodeWatched(show.id, 1, 2);
    await dbMod.updateBookProgress(book.id, { currentPage: 250, progressMode: 'pages' });
    await sync.syncManager.syncNow();

    // 4. Switch back to Desktop device, restore its pre-mobile local DB, and run syncNow()
    await resetDatabase();
    await dbMod.importData(desktopSnapshot, true);
    localStorage.setItem(sync.CONFIG_STORAGE_KEY, desktopConfigRaw);
    sync.syncManager.loadConfig();

    // Also on Desktop, mark S1E3 watched before syncing to verify per-episode merge!
    await dbMod.toggleEpisodeWatched(show.id, 1, 3);
    await sync.syncManager.syncNow();

    const mergedDesktopMedia = await dbMod.getAllMedia();
    const mergedAndor = mergedDesktopMedia.find((m) => m.id === show.id);
    const mergedBook = mergedDesktopMedia.find((m) => m.id === book.id);

    // Both Mobile's S1E2 watch AND Desktop's S1E3 watch must be preserved (3/3 watched -> caught_up)
    assert.equal(mergedAndor.watchedEpisodesCount, 3);
    assert.equal(mergedAndor.currentSeason, 1);
    assert.equal(mergedAndor.currentEpisode, 3);
    assert.equal(mergedAndor.status, 'caught_up');
    assert.equal(mergedBook.currentPage, 250);

    // 5. Delete the book on Desktop -> records a tombstone in localStorage and removes it on sync
    await dbMod.deleteMediaItem(book.id);
    const tombstones = sync.syncManager.getLocalTombstones();
    assert.ok(tombstones.some((t) => t.id === book.id && t.type === 'media'));

    await sync.syncManager.syncNow();

    // Verify remote payload now reflects the tombstone and only 1 media item remains
    const remoteEnvAfterDelete = await workerModule
      .fetch(
        new Request(`https://worker.example.com/api/vault/${desktopConfig.vaultId}`, {
          method: 'GET'
        }),
        workerEnv
      )
      .then((r) => r.json());

    const decryptedAfterDelete = await sync.decryptPayload(
      remoteEnvAfterDelete,
      desktopConfig.secretKey
    );
    assert.equal(decryptedAfterDelete.media.length, 1);
    assert.equal(decryptedAfterDelete.media[0].title, 'Andor');
    assert.ok(decryptedAfterDelete.tombstones.some((t) => t.id === book.id && t.type === 'media'));
  });

  it('defaults worker and live PWA URLs to empty strings when env vars are unset and guards empty endpoints', async () => {
    const sync = await getCloudSyncModule();
    assert.equal(sync.DEFAULT_CLOUDFLARE_WORKER_URL, '');
    assert.equal(sync.DEFAULT_LIVE_PWA_URL, '');

    const locker = new sync.CustomWorkerLocker('');
    await assert.rejects(
      () => locker.get('vault123'),
      /Cloud sync endpoint is not configured/
    );
    await assert.rejects(
      () =>
        locker.put('vault123', {
          v: 1,
          iv: 'dGVzdGl2MTIzNDU2',
          ciphertext: 'ZW5jcnlwdGVk',
          updatedAt: new Date().toISOString(),
          deviceId: 'dev_1'
        }),
      /Cloud sync endpoint is not configured/
    );
  });

  it('scrubs #sync=v1:... hash and refuses auto-pairing when cancelled, unavailable, or endpoint is invalid', async () => {
    const sync = await getCloudSyncModule();
    const vaultId = sync.generateVaultId();
    const secretKey = await sync.generateSecretKey();
    const prevConfirm = globalThis.window.confirm;
    const prevHistory = globalThis.window.history;
    const prevLocation = globalThis.window.location;

    try {
      let replacedUrl = null;
      globalThis.window.location = {
        protocol: 'https:',
        hostname: 'bingelog.example.com',
        origin: 'https://bingelog.example.com',
        pathname: '/',
        search: '',
        hash: `#sync=v1:${vaultId}:${secretKey}:custom:${encodeURIComponent('https://worker.example.com')}`
      };
      globalThis.window.history = {
        replaceState: (_state, _title, url) => {
          replacedUrl = url;
          globalThis.window.location.hash = '';
        }
      };

      // 1. User cancels confirmation
      let promptCalls = 0;
      globalThis.window.confirm = () => {
        promptCalls++;
        return false;
      };
      const cancelled = await sync.syncManager.checkUrlPairing();
      assert.equal(cancelled, false);
      assert.equal(promptCalls, 1);
      assert.equal(replacedUrl, '/');
      assert.equal(globalThis.window.location.hash, '');
      assert.equal(sync.syncManager.isConfigured(), false);

      // 2. confirm unavailable -> fails closed
      globalThis.window.location.hash = `#sync=v1:${vaultId}:${secretKey}:custom:${encodeURIComponent('https://worker.example.com')}`;
      globalThis.window.confirm = undefined;
      const failClosed = await sync.syncManager.checkUrlPairing();
      assert.equal(failClosed, false);
      assert.equal(globalThis.window.location.hash, '');
      assert.equal(sync.syncManager.isConfigured(), false);

      // 3. Invalid non-HTTPS remote endpoint -> rejected without prompting
      let invalidPrompted = false;
      globalThis.window.location.hash = `#sync=v1:${vaultId}:${secretKey}:custom:${encodeURIComponent('http://evil.example.com')}`;
      globalThis.window.confirm = () => {
        invalidPrompted = true;
        return true;
      };
      const rejectedEndpoint = await sync.syncManager.checkUrlPairing();
      assert.equal(rejectedEndpoint, false);
      assert.equal(invalidPrompted, false);
      assert.equal(globalThis.window.location.hash, '');
      assert.equal(sync.syncManager.isConfigured(), false);
    } finally {
      globalThis.window.confirm = prevConfirm;
      globalThis.window.history = prevHistory;
      globalThis.window.location = prevLocation;
    }
  });

  it('derives deterministic HKDF-SHA256 bearer auth tokens matching the shared contract', async () => {
    const sync = await getCloudSyncModule();
    const secretKey = await sync.generateSecretKey();
    const otherKey = await sync.generateSecretKey();

    const token1 = await sync.deriveVaultAuthToken(secretKey);
    const token2 = await sync.deriveVaultAuthToken(secretKey);
    const otherToken = await sync.deriveVaultAuthToken(otherKey);

    // Independent Web Crypto derivation using exact shared contract
    const rawBytes = sync.base64UrlToBytes(secretKey);
    const enc = new TextEncoder();
    const hkdfKey = await crypto.subtle.importKey('raw', rawBytes, { name: 'HKDF' }, false, ['deriveBits']);
    const expectedBits = await crypto.subtle.deriveBits(
      {
        name: 'HKDF',
        hash: 'SHA-256',
        salt: enc.encode('app-directory-sync-auth-salt-v1'),
        info: enc.encode('app-directory-sync-auth-v1')
      },
      hkdfKey,
      256
    );
    const expectedToken = sync.bytesToBase64Url(new Uint8Array(expectedBits));

    assert.equal(token1, expectedToken);
    assert.equal(token1, token2);
    assert.notEqual(token1, secretKey);
    assert.notEqual(token1, otherToken);
    assert.equal(token1.length, 43);
  });

  it('sends derived HKDF bearer token on CustomWorkerLocker GET/PUT, respects customAuthHeader override, and keeps ETag/304', async () => {
    const sync = await getCloudSyncModule();
    const secretKey = await sync.generateSecretKey();
    const expectedDerived = await sync.deriveVaultAuthToken(secretKey);
    const requests = [];

    mockFetch(async (url, init) => {
      const headers = new Headers(init?.headers || {});
      requests.push({
        method: init?.method || 'GET',
        url,
        auth: headers.get('Authorization'),
        ifNoneMatch: headers.get('If-None-Match'),
        ifMatch: headers.get('If-Match')
      });

      if (headers.get('If-None-Match') === '"etag-v1"') {
        return new Response(null, {
          status: 304,
          headers: { ETag: '"etag-v1"', 'X-Vault-Version': '1' }
        });
      }
      if ((init?.method || 'GET') === 'GET') {
        return new Response(
          JSON.stringify({ v: 1, iv: 'aXY=', ciphertext: 'Y3Q=', updatedAt: '2026-12-25T00:00:00Z', deviceId: 'd1', revision: 1 }),
          { status: 200, headers: { 'Content-Type': 'application/json', ETag: '"etag-v1"', 'X-Vault-Version': '1' } }
        );
      }
      return new Response(
        JSON.stringify({ success: true, etag: '"etag-v2"', version: 2 }),
        { status: 200, headers: { 'Content-Type': 'application/json', ETag: '"etag-v2"', 'X-Vault-Version': '2' } }
      );
    });

    const adapter = sync.createLockerAdapter({
      enabled: true,
      vaultId: 'v12345678901234567890123456789012',
      secretKey,
      provider: 'custom',
      customEndpoint: 'https://worker.example.com',
      autoSync: true,
      deviceId: 'dev_1'
    });

    const okRes = await adapter.getConditional('v12345678901234567890123456789012');
    assert.equal(okRes.status, 'ok');
    assert.equal(okRes.etag, '"etag-v1"');
    assert.equal(okRes.revision, 1);
    assert.equal(requests[0].auth, `Bearer ${expectedDerived}`);

    const notModRes = await adapter.getConditional('v12345678901234567890123456789012', {
      ifNoneMatch: '"etag-v1"'
    });
    assert.equal(notModRes.status, 'not_modified');
    assert.equal(notModRes.etag, '"etag-v1"');
    assert.equal(notModRes.revision, 1);
    assert.equal(requests[1].auth, `Bearer ${expectedDerived}`);
    assert.equal(requests[1].ifNoneMatch, '"etag-v1"');

    const putRes = await adapter.putWithResult(
      'v12345678901234567890123456789012',
      { v: 1, iv: 'aXY=', ciphertext: 'Y3Q=', updatedAt: '2026-12-25T00:00:00Z', deviceId: 'd1', expectedRevision: 1 },
      { ifMatch: '"etag-v1"' }
    );
    assert.equal(putRes.success, true);
    assert.equal(putRes.etag, '"etag-v2"');
    assert.equal(putRes.revision, 2);
    assert.equal(requests[2].auth, `Bearer ${expectedDerived}`);
    assert.equal(requests[2].ifMatch, '"etag-v1"');

    // Custom auth header override (raw & Bearer-prefixed)
    const rawOverride = new sync.CustomWorkerLocker('https://worker.example.com', 'raw-custom-token', secretKey);
    await rawOverride.getConditional('v12345678901234567890123456789012');
    assert.equal(requests[3].auth, 'Bearer raw-custom-token');

    const bearerOverride = new sync.CustomWorkerLocker('https://worker.example.com', 'Bearer already-prefixed', secretKey);
    await bearerOverride.putWithResult('v12345678901234567890123456789012', {
      v: 1,
      iv: 'aXY=',
      ciphertext: 'Y3Q=',
      updatedAt: '2026-12-25T00:00:00Z',
      deviceId: 'd1'
    });
    assert.equal(requests[4].auth, 'Bearer already-prefixed');
  });

  it('syncs end-to-end against a hardened worker enforcing HKDF Bearer auth, 304, and expectedRevision 409 concurrency', async () => {
    const dbMod = await getDbModule();
    const sync = await getCloudSyncModule();

    const vaults = new Map();
    const sha256Hex = async (text) => {
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
      return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
    };

    const seenPuts = [];
    let lastGetStatus = 0;

    mockFetch(async (url, init) => {
      const method = init?.method || 'GET';
      const headers = new Headers(init?.headers || {});
      const auth = headers.get('Authorization') || '';
      const tokenMatch = auth.match(/^Bearer\s+(\S+)$/i);
      if (!tokenMatch) {
        return new Response(JSON.stringify({ error: 'Missing bearer token' }), { status: 401 });
      }
      const presentedHash = await sha256Hex(tokenMatch[1]);
      const vaultId = new URL(url).pathname.split('/').pop();

      if (method === 'GET') {
        const entry = vaults.get(vaultId);
        if (!entry) {
          lastGetStatus = 404;
          return new Response(JSON.stringify({ error: 'Not found' }), { status: 404 });
        }
        if (entry.authHash !== presentedHash) {
          lastGetStatus = 403;
          return new Response(JSON.stringify({ error: 'Forbidden' }), { status: 403 });
        }
        const ifNoneMatch = headers.get('If-None-Match');
        if (ifNoneMatch && ifNoneMatch === entry.etag) {
          lastGetStatus = 304;
          return new Response(null, {
            status: 304,
            headers: { ETag: entry.etag, 'X-Vault-Version': String(entry.version) }
          });
        }
        lastGetStatus = 200;
        const parsed = JSON.parse(entry.raw);
        return new Response(JSON.stringify({ ...parsed, revision: entry.version }), {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            ETag: entry.etag,
            'X-Vault-Version': String(entry.version)
          }
        });
      }

      if (method === 'PUT') {
        const body = JSON.parse(String(init?.body || '{}'));
        seenPuts.push({ expectedRevision: body.expectedRevision });
        const existing = vaults.get(vaultId);
        let nextVersion = 1;
        if (existing) {
          if (existing.authHash !== presentedHash) {
            return new Response(JSON.stringify({ error: 'Forbidden' }), { status: 403 });
          }
          if (body.expectedRevision !== existing.version) {
            return new Response(
              JSON.stringify({ error: 'Version conflict', currentVersion: existing.version }),
              {
                status: 409,
                headers: {
                  'Content-Type': 'application/json',
                  ETag: existing.etag,
                  'X-Vault-Version': String(existing.version)
                }
              }
            );
          }
          nextVersion = existing.version + 1;
        }
        const { expectedRevision: _er, revision: _r, ...cleanEnv } = body;
        const raw = JSON.stringify(cleanEnv);
        const etag = `"${await sha256Hex(raw)}"`;
        vaults.set(vaultId, { raw, etag, version: nextVersion, authHash: presentedHash });
        return new Response(
          JSON.stringify({ success: true, version: nextVersion, etag }),
          {
            status: 200,
            headers: {
              'Content-Type': 'application/json',
              ETag: etag,
              'X-Vault-Version': String(nextVersion)
            }
          }
        );
      }

      return new Response(null, { status: 405 });
    });

    await dbMod.saveMediaItem({
      id: 'hard_m1',
      title: 'Arrival',
      type: 'movie',
      source: 'tmdb',
      externalId: 329865,
      tmdbId: 329865,
      status: 'completed'
    });

    // 1. Initial vault creation (no expectedRevision -> v1)
    const cfg = await sync.syncManager.createNewVault({
      provider: 'custom',
      customEndpoint: 'https://worker.example.com'
    });
    assert.equal(cfg.lastSyncedRevision, 1);
    assert.equal(seenPuts[0].expectedRevision, undefined);

    // 2. Clean syncNow -> 304 Not Modified, keeps revision 1
    await sync.syncManager.syncNow();
    assert.equal(lastGetStatus, 304);
    assert.equal(sync.syncManager.getConfig().lastSyncedRevision, 1);
    assert.equal(seenPuts.length, 1);

    // 3. Dirty syncNow -> sends expectedRevision: 1 -> bumps to v2
    await dbMod.updateMediaRatingAndNotes('hard_m1', 9, 'Great');
    await sync.syncManager.syncNow();
    assert.equal(seenPuts[1].expectedRevision, 1);
    assert.equal(sync.syncManager.getConfig().lastSyncedRevision, 2);

    // 4. Simulate another device updating the vault to v3, then force pushToCloud
    const currentEntry = vaults.get(cfg.vaultId);
    vaults.set(cfg.vaultId, { ...currentEntry, version: 3, etag: '"concurrent-v3"' });
    const pushed = await sync.syncManager.pushToCloud({ forceOverwrite: true });
    assert.equal(pushed, true);
    assert.equal(seenPuts[2].expectedRevision, 3, 'pushToCloud must preflight revision to avoid 409');
    assert.equal(sync.syncManager.getConfig().lastSyncedRevision, 4);

    // 5. Force pullFromCloud tracks v4, clean sync gets 304, subsequent dirty sync sends expectedRevision: 4 -> v5
    const pulled = await sync.syncManager.pullFromCloud({ forceOverwrite: true });
    assert.equal(pulled, true);
    assert.equal(sync.syncManager.getConfig().lastSyncedRevision, 4);

    await sync.syncManager.syncNow();
    assert.equal(lastGetStatus, 304);

    await dbMod.updateMediaRatingAndNotes('hard_m1', 10, 'Perfect');
    await sync.syncManager.syncNow();
    assert.equal(seenPuts[3].expectedRevision, 4);
    assert.equal(sync.syncManager.getConfig().lastSyncedRevision, 5);
  });

  it('strips bulky local-only IGDB display cache fields from sync payloads, preserves them locally on merge, and ignores igdb_series_cache_v1 dirty hooks (Issue #86)', async () => {
    const dbMod = await getDbModule();
    const sync = await getCloudSyncModule();

    const richGame = {
      id: 'game_rich_1',
      type: 'game',
      source: 'igdb',
      externalId: 1942,
      igdbId: 1942,
      title: 'The Witcher 3: Wild Hunt',
      year: 2015,
      status: 'watching',
      hoursPlayed: 45,
      completionPercent: 55,
      playtimeTarget: 'completionist',
      completedDlcIds: [11001],
      rating: 9.8,
      notes: 'Masterpiece',
      selectedPlatform: 'PC',
      lists: [],
      gameCollections: [{ id: 62, name: 'The Witcher' }],
      gameFranchises: [{ id: 123, name: 'The Witcher' }],
      screenshots: ['https://images.igdb.com/shot1.jpg'],
      artworks: ['https://images.igdb.com/art1.jpg'],
      similarGames: [{ id: 333, title: 'Skyrim', year: 2011 }],
      relatedGames: [{ id: 11001, title: 'Hearts of Stone', year: 2015, relation: 'expansion' }],
      trailers: [{ name: 'Launch Trailer', videoId: 'abc', url: 'https://youtube.com/watch?v=abc' }],
      storeLinks: [{ label: 'Steam', url: 'https://store.steampowered.com/app/292030', store: 'steam' }],
      platformReleaseDates: [{ platform: 'PC', date: '2015-05-19', human: 'May 19, 2015' }],
      totalEpisodes: 1,
      watchedEpisodesCount: 0,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z'
    };

    const stripped = sync.stripLocalOnlyMediaFields(richGame);
    assert.equal('screenshots' in stripped, false);
    assert.equal('artworks' in stripped, false);
    assert.equal('similarGames' in stripped, false);
    assert.equal('relatedGames' in stripped, false);
    assert.equal('trailers' in stripped, false);
    assert.equal('storeLinks' in stripped, false);
    assert.equal('platformReleaseDates' in stripped, false);
    assert.equal(stripped.hoursPlayed, 45);
    assert.equal(stripped.playtimeTarget, 'completionist');
    assert.deepEqual(stripped.completedDlcIds, [11001]);
    assert.deepEqual(stripped.gameCollections, [{ id: 62, name: 'The Witcher' }]);
    assert.deepEqual(stripped.gameFranchises, [{ id: 123, name: 'The Witcher' }]);
    assert.equal(stripped.notes, 'Masterpiece');

    // Merge with newer stripped remote copy -> must preserve local screenshots/similarGames
    const remoteNewer = {
      ...stripped,
      hoursPlayed: 50,
      updatedAt: '2026-01-02T00:00:00.000Z'
    };
    const mergedRes = sync.mergeSyncPayload(
      { media: [richGame], episodes: [], customLists: [], canvases: [], tombstones: [] },
      {
        version: 1,
        updatedAt: '2026-01-02T00:00:00.000Z',
        deviceId: 'other_device',
        media: [remoteNewer],
        episodes: [],
        customLists: [],
        canvases: [],
        tombstones: []
      }
    );
    assert.equal(mergedRes.mergedMedia[0].hoursPlayed, 50);
    assert.deepEqual(mergedRes.mergedMedia[0].screenshots, ['https://images.igdb.com/shot1.jpg']);
    assert.deepEqual(mergedRes.mergedMedia[0].similarGames, [{ id: 333, title: 'Skyrim', year: 2011 }]);

    // Only local-only fields differ -> hasRemoteChanges must be false
    const sameRes = sync.mergeSyncPayload(
      { media: [richGame], episodes: [], customLists: [], canvases: [], tombstones: [] },
      {
        version: 1,
        updatedAt: '2026-01-01T00:00:00.000Z',
        deviceId: 'other_device',
        media: [stripped],
        episodes: [],
        customLists: [],
        canvases: [],
        tombstones: []
      }
    );
    assert.equal(sameRes.hasRemoteChanges, false);

    // Saving igdb_series_cache_v1 via saveCachedGameSeries or db.settings.put must NOT mark sync dirty
    const { saveCachedGameSeries } = await import('../../src/db/gameSeriesCache.ts');
    sync.syncManager.saveConfig({
      enabled: true,
      provider: 'custom',
      customEndpoint: 'https://worker.example.com',
      vaultId: 'v'.repeat(32),
      secretKey: 's'.repeat(43),
      deviceId: 'dev_test',
      autoSync: false,
      hasPendingLocalChanges: false
    });
    await saveCachedGameSeries({ id: 62, name: 'The Witcher', kind: 'collection', games: [] });
    assert.equal(sync.syncManager.getConfig().hasPendingLocalChanges, false);
  });

  it('gzip-compresses E2EE payloads before encryption and stays backward-compatible with uncompressed envelopes (Issue #88)', async () => {
    const sync = await getCloudSyncModule();
    const secretKey = await sync.generateSecretKey();

    const repeatedBoards = Array.from({ length: 12 }, (_, idx) => ({
      id: `canvas_${idx}`,
      name: `Franchise Board ${idx}`,
      description: 'Shared recurring board description for compression test',
      nodes: Array.from({ length: 10 }, (__, nIdx) => ({
        id: `n_${idx}_${nIdx}`,
        type: 'mediaNode',
        position: { x: nIdx * 240, y: 0 },
        data: {
          title: `Episode/Film Title ${nIdx}`,
          type: 'movie',
          overview: 'A repetitive synopsis sentence used to verify client-side gzip compression before AES-GCM encryption.'
        }
      })),
      edges: [],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z'
    }));

    const payload = {
      version: 1,
      updatedAt: '2026-12-27T00:00:00.000Z',
      deviceId: 'dev_gzip_test',
      media: [],
      episodes: [],
      customLists: [],
      canvases: repeatedBoards,
      tombstones: []
    };

    const compressedEnv = await sync.encryptPayload(payload, secretKey, 'dev_gzip_test');
    const uncompressedEnv = await sync.encryptPayload(payload, secretKey, 'dev_gzip_test', undefined, {
      compress: false
    });

    // Outer envelope schema stays identical (zero shared Worker changes)
    assert.deepEqual(Object.keys(compressedEnv).sort(), ['ciphertext', 'deviceId', 'iv', 'updatedAt', 'v']);
    assert.equal(compressedEnv.v, 1);
    assert.ok(
      compressedEnv.ciphertext.length < uncompressedEnv.ciphertext.length * 0.35,
      `Expected gzip ciphertext (${compressedEnv.ciphertext.length}) to be far smaller than uncompressed (${uncompressedEnv.ciphertext.length})`
    );

    // Both gzipped and legacy uncompressed envelopes decrypt cleanly
    const fromGzip = await sync.decryptPayload(compressedEnv, secretKey);
    const fromRaw = await sync.decryptPayload(uncompressedEnv, secretKey);
    assert.deepEqual(fromGzip, payload);
    assert.deepEqual(fromRaw, payload);
  });

  it('sends If-None-Match on dirty syncNow() and pushToCloud(), skipping download on 304 and merging on 200 (Issue #88)', async () => {
    const dbMod = await getDbModule();
    const sync = await getCloudSyncModule();

    const vaults = new Map();
    const seenGets = [];
    const seenPuts = [];

    mockFetch(async (url, init) => {
      const method = init?.method || 'GET';
      const headers = new Headers(init?.headers || {});
      const vaultId = new URL(url).pathname.split('/').pop();

      if (method === 'GET') {
        const ifNoneMatch = headers.get('If-None-Match');
        seenGets.push({ ifNoneMatch });
        const entry = vaults.get(vaultId);
        if (!entry) return new Response(JSON.stringify({ error: 'Not found' }), { status: 404 });
        if (ifNoneMatch && ifNoneMatch === entry.etag) {
          return new Response(null, {
            status: 304,
            headers: { ETag: entry.etag, 'X-Vault-Version': String(entry.version) }
          });
        }
        return new Response(JSON.stringify({ ...JSON.parse(entry.raw), revision: entry.version }), {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            ETag: entry.etag,
            'X-Vault-Version': String(entry.version)
          }
        });
      }

      if (method === 'PUT') {
        const body = JSON.parse(String(init?.body || '{}'));
        seenPuts.push({ expectedRevision: body.expectedRevision });
        const existing = vaults.get(vaultId);
        const nextVersion = existing ? existing.version + 1 : 1;
        if (existing && body.expectedRevision !== existing.version) {
          return new Response(JSON.stringify({ error: 'Conflict' }), { status: 409 });
        }
        const { expectedRevision: _er, revision: _r, ...cleanEnv } = body;
        const raw = JSON.stringify(cleanEnv);
        const etag = `"etag-v${nextVersion}"`;
        vaults.set(vaultId, { raw, etag, version: nextVersion });
        return new Response(JSON.stringify({ success: true, version: nextVersion, etag }), {
          status: 200,
          headers: { 'Content-Type': 'application/json', ETag: etag, 'X-Vault-Version': String(nextVersion) }
        });
      }
      return new Response(null, { status: 405 });
    });

    await dbMod.saveMediaItem({
      id: 'cond_m1',
      title: 'Blade Runner 2049',
      type: 'movie',
      source: 'tmdb',
      externalId: 335984,
      tmdbId: 335984,
      status: 'completed'
    });

    const cfg = await sync.syncManager.createNewVault({
      provider: 'custom',
      customEndpoint: 'https://worker.example.com'
    });
    assert.equal(cfg.lastSyncedEtag, '"etag-v1"');
    assert.equal(cfg.lastSyncedRevision, 1);

    // Dirty syncNow() sends If-None-Match -> 304 -> skips body download -> PUT with expectedRevision: 1
    await dbMod.updateMediaRatingAndNotes('cond_m1', 10, 'Stunning');
    await sync.syncManager.syncNow();
    assert.equal(seenGets[seenGets.length - 1].ifNoneMatch, '"etag-v1"');
    assert.equal(seenPuts[seenPuts.length - 1].expectedRevision, 1);
    assert.equal(sync.syncManager.getConfig().lastSyncedRevision, 2);
    assert.equal(sync.syncManager.getConfig().lastSyncedEtag, '"etag-v2"');

    // pushToCloud() preflight also sends If-None-Match -> 304 -> PUT with expectedRevision: 2
    await sync.syncManager.pushToCloud({ forceOverwrite: true });
    assert.equal(seenGets[seenGets.length - 1].ifNoneMatch, '"etag-v2"');
    assert.equal(seenPuts[seenPuts.length - 1].expectedRevision, 2);
    assert.equal(sync.syncManager.getConfig().lastSyncedRevision, 3);
  });
});
