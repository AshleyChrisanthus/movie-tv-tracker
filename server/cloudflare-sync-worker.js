/**
 * Standalone Reference Cloudflare Worker for BingeLog E2EE Cloud Sync (Issue #49)
 * and IGDB Games Metadata Proxy (Issue #74)
 *
 * Provides:
 * 1. Zero-knowledge storage for encrypted AES-GCM (256-bit) vault envelopes (`/api/vault/:vaultId`).
 *    The server never sees or stores plaintext media items, watch history, or decryption keys.
 * 2. CORS-friendly server-to-server proxy for IGDB API v4 (`/api/igdb/*`) using Twitch App
 *    Credentials stored securely as Worker secrets (never exposed to browser clients).
 *
 * Prerequisites in Cloudflare Dashboard:
 * 1. Create a KV Namespace named: SYNC_VAULTS
 * 2. Bind KV Namespace to variable: SYNC_VAULTS
 * 3. Configure optional Worker secrets for IGDB proxy:
 *    - TWITCH_CLIENT_ID      (required for IGDB)
 *    - TWITCH_CLIENT_SECRET  (required for IGDB)
 *    - IGDB_PROXY_KEY        (optional shared header key to lock down IGDB routes)
 *    - ALLOWED_ORIGINS       (optional comma-separated origin allowlist for IGDB routes)
 * 4. Deploy this worker script!
 */

const IGDB_TOKEN_KV_KEY = 'igdb:oauth_token';
const IGDB_TOKEN_EXPIRY_BUFFER_MS = 60_000;

const IGDB_RELATED_ITEM_FIELDS = [
  'id',
  'name',
  'cover.image_id',
  'first_release_date',
  'total_rating',
  'game_type.id',
  'game_type.type',
  'version_title'
];

const IGDB_SEARCH_FIELDS = [
  'id',
  'name',
  'summary',
  'storyline',
  'first_release_date',
  'total_rating',
  'total_rating_count',
  'aggregated_rating',
  'aggregated_rating_count',
  'rating',
  'rating_count',
  'hypes',
  'cover.image_id',
  'artworks.image_id',
  'screenshots.image_id',
  'genres.name',
  'platforms.id',
  'platforms.name',
  'platforms.abbreviation',
  'involved_companies.developer',
  'involved_companies.publisher',
  'involved_companies.company.name',
  'franchises.id',
  'franchises.name',
  'collections.id',
  'collections.name',
  'game_type.id',
  'game_type.type',
  'parent_game',
  'version_parent',
  'version_title'
].join(', ');

const IGDB_GAME_FIELDS = [
  ...IGDB_SEARCH_FIELDS
    .split(', ')
    .filter(f => f !== 'parent_game' && f !== 'version_parent'),
  'parent_game.id',
  'parent_game.name',
  'parent_game.cover.image_id',
  'parent_game.first_release_date',
  'version_parent.id',
  'version_parent.name',
  'version_parent.cover.image_id',
  'version_parent.first_release_date',
  ...IGDB_RELATED_ITEM_FIELDS.map(f => `dlcs.${f}`),
  ...IGDB_RELATED_ITEM_FIELDS.map(f => `expansions.${f}`),
  ...IGDB_RELATED_ITEM_FIELDS.map(f => `standalone_expansions.${f}`),
  ...IGDB_RELATED_ITEM_FIELDS.map(f => `remakes.${f}`),
  ...IGDB_RELATED_ITEM_FIELDS.map(f => `remasters.${f}`),
  ...IGDB_RELATED_ITEM_FIELDS.map(f => `expanded_games.${f}`),
  ...IGDB_RELATED_ITEM_FIELDS.map(f => `ports.${f}`),
  'similar_games.id',
  'similar_games.name',
  'similar_games.cover.image_id',
  'similar_games.first_release_date',
  'similar_games.total_rating',
  'similar_games.total_rating_count',
  'similar_games.platforms.abbreviation',
  'similar_games.genres.name',
  'websites.url',
  'websites.type.id',
  'websites.type.type',
  'websites.category',
  'videos.video_id',
  'videos.name',
  'release_dates.date',
  'release_dates.human',
  'release_dates.platform.abbreviation',
  'release_dates.platform.name',
  'game_modes.name',
  'player_perspectives.name',
  'themes.name',
  'game_engines.name',
  'multiplayer_modes.campaigncoop',
  'multiplayer_modes.dropin',
  'multiplayer_modes.lancoop',
  'multiplayer_modes.offlinecoop',
  'multiplayer_modes.offlinecoopmax',
  'multiplayer_modes.offlinemax',
  'multiplayer_modes.onlinecoop',
  'multiplayer_modes.onlinecoopmax',
  'multiplayer_modes.onlinemax',
  'multiplayer_modes.splitscreen',
  'multiplayer_modes.splitscreenonline',
  'age_ratings.organization.name',
  'age_ratings.rating_category.rating',
  'age_ratings.category',
  'age_ratings.rating'
].join(', ');

const IGDB_GROUP_FIELDS = [
  'id',
  'name',
  'games.id',
  'games.name',
  'games.first_release_date',
  'games.cover.image_id',
  'games.artworks.image_id',
  'games.screenshots.image_id',
  'games.total_rating',
  'games.total_rating_count',
  'games.aggregated_rating',
  'games.rating',
  'games.hypes',
  'games.summary',
  'games.genres.name',
  'games.platforms.id',
  'games.platforms.name',
  'games.platforms.abbreviation',
  'games.game_type.id',
  'games.game_type.type',
  'games.category',
  'games.parent_game',
  'games.version_parent',
  'games.version_title',
  'games.remasters',
  'games.remakes',
  'games.expanded_games',
  'games.ports',
  'games.dlcs',
  'games.expansions',
  'games.standalone_expansions',
  'games.involved_companies.developer',
  'games.involved_companies.publisher',
  'games.involved_companies.company.name'
].join(', ');

const IGDB_COLLECTION_FIELDS = [
  IGDB_GROUP_FIELDS,
  'as_parent_relations.child_collection.id',
  'as_parent_relations.child_collection.name',
  'as_child_relations.parent_collection.id',
  'as_child_relations.parent_collection.name'
].join(', ');

let cachedTwitchToken = null;
let cachedTwitchTokenExpiresAt = 0;

/**
 * Reset in-memory Twitch OAuth token cache (used for clean unit testing).
 */
export function resetIgdbTokenCache() {
  cachedTwitchToken = null;
  cachedTwitchTokenExpiresAt = 0;
}

function createHttpError(message, status = 500) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function sanitizeIgdbSearchQuery(rawQuery) {
  return String(rawQuery || '')
    .replace(/["\\;\r\n]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const LARGE_BODY_FASTPATH_BYTES = 256 * 1024;

async function computeSha256EtagFromBytes(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hex = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  return `"${hex}"`;
}

async function computeSha256Etag(text) {
  return await computeSha256EtagFromBytes(new TextEncoder().encode(text));
}

function inspectLargeEnvelopeBuffer(bodyBuf) {
  const bytes = new Uint8Array(bodyBuf);
  const decoder = new TextDecoder();
  const edgeLen = Math.min(4096, bytes.byteLength);
  const head = decoder.decode(bytes.subarray(0, edgeLen));
  const tail = bytes.byteLength > edgeLen ? decoder.decode(bytes.subarray(bytes.byteLength - edgeLen)) : head;
  if (!head.trimStart().startsWith('{') || !tail.trimEnd().endsWith('}')) {
    return { valid: false, error: 'Invalid JSON body' };
  }
  const combined = `${head}\n${tail}`;
  if (!/"ciphertext"\s*:\s*"[^"]+/.test(combined) || !/"iv"\s*:\s*"[^"]+/.test(combined)) {
    return { valid: false, error: 'Invalid envelope structure' };
  }
  return { valid: true };
}

function normalizeEtagToken(raw) {
  return String(raw || '')
    .trim()
    .replace(/^W\//i, '')
    .replace(/^"|"$/g, '');
}

function etagMatches(ifNoneMatchHeader, currentEtag) {
  if (!ifNoneMatchHeader || !currentEtag) return false;
  const target = normalizeEtagToken(currentEtag);
  if (!target) return false;
  return ifNoneMatchHeader
    .split(',')
    .map(part => part.trim())
    .some(part => part === '*' || normalizeEtagToken(part) === target);
}

function jsonResponse(payload, status, corsHeaders) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: corsHeaders
  });
}

function checkIgdbAccess(request, env, origin, corsHeaders) {
  const rawAllowed = typeof env?.ALLOWED_ORIGINS === 'string' ? env.ALLOWED_ORIGINS : '';
  if (rawAllowed.trim().length > 0) {
    const allowedList = rawAllowed
      .split(',')
      .map(entry => entry.trim())
      .filter(Boolean);
    if (allowedList.length > 0 && !allowedList.includes(origin)) {
      return jsonResponse({ error: 'Origin not allowed for IGDB proxy.' }, 403, corsHeaders);
    }
  }

  const requiredKey = typeof env?.IGDB_PROXY_KEY === 'string' ? env.IGDB_PROXY_KEY.trim() : '';
  if (requiredKey.length > 0) {
    const headerKey = (request.headers.get('X-Proxy-Key') || '').trim();
    const authHeader = (request.headers.get('Authorization') || '').trim();
    const bearerKey = authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader.slice(7).trim()
      : '';
    if (headerKey !== requiredKey && bearerKey !== requiredKey) {
      return jsonResponse({ error: 'Unauthorized: invalid or missing proxy key.' }, 401, corsHeaders);
    }
  }

  return null;
}

async function invalidateTwitchTokenCache(env) {
  cachedTwitchToken = null;
  cachedTwitchTokenExpiresAt = 0;
  if (env?.SYNC_VAULTS && typeof env.SYNC_VAULTS.delete === 'function') {
    try {
      await env.SYNC_VAULTS.delete(IGDB_TOKEN_KV_KEY);
    } catch {
      // Best-effort cache invalidation only
    }
  }
}

async function getTwitchAccessToken(env, forceRefresh = false) {
  const clientId = typeof env?.TWITCH_CLIENT_ID === 'string' ? env.TWITCH_CLIENT_ID.trim() : '';
  const clientSecret =
    typeof env?.TWITCH_CLIENT_SECRET === 'string' ? env.TWITCH_CLIENT_SECRET.trim() : '';

  if (!clientId || !clientSecret) {
    throw createHttpError(
      'IGDB proxy is not configured: missing TWITCH_CLIENT_ID or TWITCH_CLIENT_SECRET Worker secret.',
      503
    );
  }

  const now = Date.now();
  if (!forceRefresh) {
    if (cachedTwitchToken && now < cachedTwitchTokenExpiresAt - IGDB_TOKEN_EXPIRY_BUFFER_MS) {
      return { token: cachedTwitchToken, tokenSource: 'memory' };
    }

    if (env?.SYNC_VAULTS && typeof env.SYNC_VAULTS.get === 'function') {
      try {
        const stored = await env.SYNC_VAULTS.get(IGDB_TOKEN_KV_KEY);
        if (stored) {
          const parsed = JSON.parse(stored);
          if (
            parsed &&
            typeof parsed.access_token === 'string' &&
            parsed.access_token.length > 0 &&
            typeof parsed.expires_at === 'number' &&
            parsed.expires_at > now + IGDB_TOKEN_EXPIRY_BUFFER_MS
          ) {
            cachedTwitchToken = parsed.access_token;
            cachedTwitchTokenExpiresAt = parsed.expires_at;
            return { token: cachedTwitchToken, tokenSource: 'kv' };
          }
        }
      } catch {
        // Ignore KV read errors and mint a fresh token
      }
    }
  }

  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: 'client_credentials'
  });

  const res = await fetch('https://id.twitch.tv/oauth2/token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json'
    },
    body: body.toString()
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw createHttpError(
      `Twitch OAuth token request failed (HTTP ${res.status})${errText ? `: ${errText.slice(0, 200)}` : ''}`,
      502
    );
  }

  const data = await res.json();
  const accessToken = data && typeof data.access_token === 'string' ? data.access_token : '';
  const expiresInSec =
    data && typeof data.expires_in === 'number' && Number.isFinite(data.expires_in)
      ? data.expires_in
      : 3600;

  if (!accessToken) {
    throw createHttpError('Twitch OAuth response did not include an access_token.', 502);
  }

  const expiresAt = Date.now() + expiresInSec * 1000;
  cachedTwitchToken = accessToken;
  cachedTwitchTokenExpiresAt = expiresAt;

  if (env?.SYNC_VAULTS && typeof env.SYNC_VAULTS.put === 'function') {
    try {
      await env.SYNC_VAULTS.put(
        IGDB_TOKEN_KV_KEY,
        JSON.stringify({ access_token: accessToken, expires_at: expiresAt }),
        { expirationTtl: Math.max(60, Math.floor(expiresInSec - 300)) }
      );
    } catch {
      // Best-effort KV caching only; never fail the request on KV write errors
    }
  }

  return { token: accessToken, tokenSource: 'fresh' };
}

async function queryIgdb(env, endpoint, apicalypseQuery) {
  const clientId = typeof env?.TWITCH_CLIENT_ID === 'string' ? env.TWITCH_CLIENT_ID.trim() : '';
  let tokenInfo = await getTwitchAccessToken(env, false);

  const runRequest = async token => {
    return await fetch(`https://api.igdb.com/v4/${endpoint}`, {
      method: 'POST',
      headers: {
        'Client-ID': clientId,
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        'Content-Type': 'text/plain'
      },
      body: apicalypseQuery
    });
  };

  let res = await runRequest(tokenInfo.token);
  if (res.status === 401) {
    await invalidateTwitchTokenCache(env);
    tokenInfo = await getTwitchAccessToken(env, true);
    res = await runRequest(tokenInfo.token);
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw createHttpError(
      `IGDB ${endpoint} request failed (HTTP ${res.status})${errText ? `: ${errText.slice(0, 200)}` : ''}`,
      res.status >= 400 && res.status < 600 ? res.status : 502
    );
  }

  const data = await res.json();
  return { data, tokenSource: tokenInfo.tokenSource };
}

function parsePositiveIntId(raw) {
  if (!/^\d+$/.test(String(raw || ''))) return null;
  const num = Number(raw);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin') || '*';

    // CORS preflight supporting file://, localhost, and *.here.now
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        headers: {
          'Access-Control-Allow-Origin': origin,
          'Access-Control-Allow-Methods': 'GET, PUT, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-App-Client, X-Proxy-Key, If-None-Match, If-Match',
          'Access-Control-Expose-Headers': 'ETag',
          'Access-Control-Max-Age': '86400'
        }
      });
    }

    const corsHeaders = {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-App-Client, X-Proxy-Key, If-None-Match, If-Match',
      'Access-Control-Expose-Headers': 'ETag',
      'Content-Type': 'application/json'
    };

    try {
      // ── IGDB Proxy Routes ──────────────────────────────────
      if (url.pathname === '/api/igdb' || url.pathname.startsWith('/api/igdb/')) {
        const accessError = checkIgdbAccess(request, env, origin, corsHeaders);
        if (accessError) return accessError;

        if (request.method !== 'GET') {
          return jsonResponse({ error: 'Method not allowed' }, 405, corsHeaders);
        }

        // GET /api/igdb/health
        if (url.pathname === '/api/igdb/health') {
          const tokenInfo = await getTwitchAccessToken(env, false);
          await queryIgdb(env, 'games', 'fields id; limit 1;');
          return jsonResponse(
            {
              ok: true,
              provider: 'igdb',
              configured: true,
              tokenSource: tokenInfo.tokenSource
            },
            200,
            corsHeaders
          );
        }

        // GET /api/igdb/search?q=...&limit=...
        if (url.pathname === '/api/igdb/search') {
          const rawQ = url.searchParams.get('q') || '';
          const sanitized = sanitizeIgdbSearchQuery(rawQ);
          if (!sanitized) {
            return jsonResponse({ error: 'Missing required query parameter: q' }, 400, corsHeaders);
          }
          const rawLimit = Number(url.searchParams.get('limit'));
          const limit = Number.isFinite(rawLimit)
            ? Math.min(25, Math.max(1, Math.floor(rawLimit)))
            : 15;

          const query = `search "${sanitized}"; fields ${IGDB_SEARCH_FIELDS}; limit ${limit};`;
          const { data } = await queryIgdb(env, 'games', query);
          return jsonResponse({ results: Array.isArray(data) ? data : [] }, 200, corsHeaders);
        }

        // GET /api/igdb/game/:id
        const gameMatch = url.pathname.match(/^\/api\/igdb\/game\/([^/]+)$/);
        if (gameMatch) {
          const gameId = parsePositiveIntId(gameMatch[1]);
          if (!gameId) {
            return jsonResponse({ error: 'Invalid IGDB game ID' }, 400, corsHeaders);
          }

          const { data: games } = await queryIgdb(
            env,
            'games',
            `fields ${IGDB_GAME_FIELDS}; where id = ${gameId}; limit 1;`
          );
          const game = Array.isArray(games) && games.length > 0 ? games[0] : null;
          if (!game) {
            return jsonResponse({ error: 'Game not found' }, 404, corsHeaders);
          }

          let timeToBeat = null;
          try {
            const { data: ttbRows } = await queryIgdb(
              env,
              'game_time_to_beats',
              `fields game_id, hastily, normally, completely, count; where game_id = ${gameId}; limit 1;`
            );
            timeToBeat = Array.isArray(ttbRows) && ttbRows.length > 0 ? ttbRows[0] : null;
          } catch {
            timeToBeat = null;
          }

          return jsonResponse({ game, timeToBeat }, 200, corsHeaders);
        }

        // GET /api/igdb/franchise/:id
        const franchiseMatch = url.pathname.match(/^\/api\/igdb\/franchise\/([^/]+)$/);
        if (franchiseMatch) {
          const franchiseId = parsePositiveIntId(franchiseMatch[1]);
          if (!franchiseId) {
            return jsonResponse({ error: 'Invalid IGDB franchise ID' }, 400, corsHeaders);
          }

          const { data: rows } = await queryIgdb(
            env,
            'franchises',
            `fields ${IGDB_GROUP_FIELDS}; where id = ${franchiseId}; limit 1;`
          );
          const franchise = Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
          if (!franchise) {
            return jsonResponse({ error: 'Franchise not found' }, 404, corsHeaders);
          }

          return jsonResponse({ franchise }, 200, corsHeaders);
        }

        // GET /api/igdb/collection/:id
        const collectionMatch = url.pathname.match(/^\/api\/igdb\/collection\/([^/]+)$/);
        if (collectionMatch) {
          const collectionId = parsePositiveIntId(collectionMatch[1]);
          if (!collectionId) {
            return jsonResponse({ error: 'Invalid IGDB collection ID' }, 400, corsHeaders);
          }

          const { data: rows } = await queryIgdb(
            env,
            'collections',
            `fields ${IGDB_COLLECTION_FIELDS}; where id = ${collectionId}; limit 1;`
          );
          const collection = Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
          if (!collection) {
            return jsonResponse({ error: 'Collection not found' }, 404, corsHeaders);
          }

          return jsonResponse({ collection }, 200, corsHeaders);
        }

        return jsonResponse({ error: 'Endpoint not found' }, 404, corsHeaders);
      }

      // ── Cloud Sync Vault Route: /api/vault/:vaultId ────────
      const match = url.pathname.match(/^\/api\/vault\/([a-zA-Z0-9_-]+)$/);
      if (!match) {
        return jsonResponse({ error: 'Endpoint not found' }, 404, corsHeaders);
      }

      const vaultId = match[1];

      if (request.method === 'GET') {
        const kvKey = `vault:${vaultId}`;
        const ifNoneMatch = request.headers.get('If-None-Match');
        let rawEnvelope = null;
        let storedEtag = null;

        if (typeof env.SYNC_VAULTS.getWithMetadata === 'function') {
          const entry = await env.SYNC_VAULTS.getWithMetadata(kvKey);
          rawEnvelope = entry?.value ?? null;
          storedEtag = entry?.metadata?.etag || null;
        } else {
          rawEnvelope = await env.SYNC_VAULTS.get(kvKey);
        }

        if (!rawEnvelope) {
          return jsonResponse({ error: 'Vault not found' }, 404, corsHeaders);
        }

        const etag = storedEtag || (await computeSha256Etag(rawEnvelope));
        if (ifNoneMatch && etagMatches(ifNoneMatch, etag)) {
          return new Response(null, {
            status: 304,
            headers: {
              ...corsHeaders,
              ETag: etag
            }
          });
        }

        return new Response(rawEnvelope, {
          status: 200,
          headers: {
            ...corsHeaders,
            ETag: etag
          }
        });
      }

      if (request.method === 'PUT') {
        const bodyBuf = await request.arrayBuffer();
        let payloadToStore;
        let etag;

        if (bodyBuf.byteLength >= LARGE_BODY_FASTPATH_BYTES) {
          const check = inspectLargeEnvelopeBuffer(bodyBuf);
          if (!check.valid) {
            return jsonResponse({ error: check.error }, 400, corsHeaders);
          }
          payloadToStore = bodyBuf;
          etag = await computeSha256EtagFromBytes(bodyBuf);
        } else {
          let envelope;
          try {
            envelope = JSON.parse(new TextDecoder().decode(bodyBuf));
          } catch {
            return jsonResponse({ error: 'Invalid JSON body' }, 400, corsHeaders);
          }
          if (!envelope || !envelope.ciphertext || !envelope.iv) {
            return jsonResponse({ error: 'Invalid envelope structure' }, 400, corsHeaders);
          }
          const bodyStr = JSON.stringify(envelope);
          payloadToStore = bodyStr;
          etag = await computeSha256Etag(bodyStr);
        }

        // Store encrypted blob in KV with 180-day retention and ETag metadata
        await env.SYNC_VAULTS.put(`vault:${vaultId}`, payloadToStore, {
          expirationTtl: 60 * 60 * 24 * 180,
          metadata: { etag }
        });

        return jsonResponse(
          {
            success: true,
            vaultId,
            updatedAt: new Date().toISOString(),
            etag
          },
          200,
          {
            ...corsHeaders,
            ETag: etag
          }
        );
      }

      return jsonResponse({ error: 'Method not allowed' }, 405, corsHeaders);
    } catch (err) {
      const status =
        err && typeof err === 'object' && typeof err.status === 'number' ? err.status : 500;
      return jsonResponse(
        { error: err instanceof Error ? err.message : String(err) },
        status,
        corsHeaders
      );
    }
  }
};
