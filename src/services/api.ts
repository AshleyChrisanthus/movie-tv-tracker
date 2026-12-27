/**
 * API Service for fetching Movie & TV Show metadata.
 * Supports:
 * 1. TMDB API (Rich Movies + TV Shows with full episode data when API key is configured)
 * 2. TVMaze API (TV Shows with zero API key configuration needed)
 * 3. iTunes Search API (Free fallback for movie search when no TMDB key is set)
 */

import { getSetting, getEpisodesForMedia, saveMediaItem, touchMediaSyncedAt, getFranchiseCollection, saveFranchiseCollection } from '../db/index';
import { getCachedGameSeries, saveCachedGameSeries } from '../db/gameSeriesCache';
import { DEFAULT_CLOUDFLARE_WORKER_URL } from './cloudSync/backend';
import { parseAudioDuration, extractNarrator } from '../utils/audioDuration';
import { getEffectiveStreamingRegion, parseTMDBReleaseDates, parseTMDBWatchProviders } from '../utils/region';
import { buildGameSeriesHierarchy } from '../utils/gameSeries';
import type {
  MediaItem,
  EpisodeItem,
  WatchedStatus,
  MediaSource,
  MediaType,
  SyncResult,
  SyncQueueOptions,
  SyncQueueResult,
  MediaSearchResult,
  FullMediaDetailsResponse,
  TMDBMovie,
  TMDBTV,
  TMDBSeasonDetail,
  TMDBMultiSearchResult,
  TMDBCollectionSearchResult,
  TMDBCollectionPart,
  TMDBCollectionDetail,
  CanvasNode,
  CanvasEdge,
  TVMazeShow,
  TVMazeSearchResultItem,
  TVMazeEpisode,
  ITunesResult,
  ITunesSearchResponse,
  OpenLibrarySearchResponse,
  BookEdition,
  BookSearchProvider,
  AudiobookSearchProvider,
  GameSearchProvider,
  FallbackNotice,
  IGDBGame,
  IGDBGameRef,
  IGDBTimeToBeat,
  IGDBFranchiseDetail,
  IGDBRelatedCollection,
  IGDBProxyConfig,
  IGDBHealthResponse,
  CheapSharkGameResult,
  GameTypeCategory,
  GameRelationKind,
  GameRelatedEntry,
  GameSimilarEntry,
  GameStoreLink,
  GameTrailer,
  GamePlatformReleaseDate,
  GameMultiplayerSummary
} from '../types';

const TMDB_BASE_URL = 'https://api.themoviedb.org/3';
const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p';
const TVMAZE_BASE_URL = 'https://api.tvmaze.com';
const OPENLIBRARY_BASE_URL = 'https://openlibrary.org';
const IGDB_IMAGE_BASE = 'https://images.igdb.com/igdb/image/upload';
const CHEAPSHARK_BASE_URL = 'https://www.cheapshark.com/api/1.0';
const CLOUD_SYNC_CONFIG_STORAGE_KEY = 'bingelog_sync_config_v1';

export const IGDB_PROXY_URL_SETTING_KEY = 'igdb_proxy_url';
export const IGDB_PROXY_KEY_SETTING_KEY = 'igdb_proxy_key';
export const SEARCH_INCLUDE_IGDB_IN_ALL_SETTING_KEY = 'search_include_igdb_in_all';

function normalizeBaseUrl(raw?: string | null): string {
  return String(raw || '').trim().replace(/\/+$/, '');
}

function readEnvVar(name: 'VITE_IGDB_PROXY_URL' | 'VITE_IGDB_PROXY_KEY'): string {
  const fromVite = typeof import.meta !== 'undefined' ? import.meta.env?.[name] : undefined;
  if (fromVite) return String(fromVite).trim();
  const fromNode = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.[name];
  return fromNode ? String(fromNode).trim() : '';
}

/**
 * Resolve the active IGDB Cloudflare Worker proxy URL and optional shared key.
 * Precedence:
 * 1. Explicit Settings override (`igdb_proxy_url` in IndexedDB)
 * 2. Cloud Sync custom Worker endpoint (`bingelog_sync_config_v1` in localStorage)
 * 3. `VITE_IGDB_PROXY_URL` env var
 * 4. `DEFAULT_CLOUDFLARE_WORKER_URL` (`VITE_SYNC_WORKER_URL`)
 */
export async function getIgdbProxyConfig(): Promise<IGDBProxyConfig> {
  const savedProxyUrl = normalizeBaseUrl(await getSetting<string>(IGDB_PROXY_URL_SETTING_KEY));
  const savedProxyKey = String((await getSetting<string>(IGDB_PROXY_KEY_SETTING_KEY)) || '').trim();
  const envProxyKey = readEnvVar('VITE_IGDB_PROXY_KEY');
  const proxyKey = savedProxyKey || envProxyKey;

  if (savedProxyUrl) {
    return { proxyUrl: savedProxyUrl, proxyKey, source: 'settings' };
  }

  try {
    if (typeof localStorage !== 'undefined') {
      const rawSync = localStorage.getItem(CLOUD_SYNC_CONFIG_STORAGE_KEY);
      if (rawSync) {
        const parsed = JSON.parse(rawSync) as { provider?: string; customEndpoint?: string };
        const customEndpoint = normalizeBaseUrl(parsed?.customEndpoint);
        if (parsed?.provider === 'custom' && customEndpoint) {
          return { proxyUrl: customEndpoint, proxyKey, source: 'cloud_sync' };
        }
      }
    }
  } catch {
    // ignore malformed localStorage config
  }

  const envProxyUrl = normalizeBaseUrl(readEnvVar('VITE_IGDB_PROXY_URL'));
  if (envProxyUrl) {
    return { proxyUrl: envProxyUrl, proxyKey, source: 'env' };
  }

  const syncEnvUrl = normalizeBaseUrl(DEFAULT_CLOUDFLARE_WORKER_URL);
  if (syncEnvUrl) {
    return { proxyUrl: syncEnvUrl, proxyKey, source: 'sync_env' };
  }

  return { proxyUrl: '', proxyKey, source: 'none' };
}

function buildIgdbProxyHeaders(proxyKey?: string): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json'
  };
  if (proxyKey && proxyKey.trim()) {
    headers['X-Proxy-Key'] = proxyKey.trim();
  }
  return headers;
}

/**
 * Construct an IGDB CDN image URL from an `image_id` and IGDB size token.
 */
export function buildIgdbImageUrl(imageId?: string | null, size: string = 'cover_big_2x'): string | null {
  const trimmed = String(imageId || '').trim();
  if (!trimmed) return null;
  return `${IGDB_IMAGE_BASE}/t_${size}/${trimmed}.jpg`;
}

const IGDB_CATEGORY_TO_GAME_TYPE: Record<number, GameTypeCategory> = {
  0: 'main_game',
  1: 'dlc',
  2: 'expansion',
  3: 'bundle',
  4: 'standalone_expansion',
  5: 'mod',
  6: 'episode',
  7: 'season',
  8: 'remake',
  9: 'remaster',
  10: 'expanded_game',
  11: 'port',
  12: 'fork',
  13: 'pack',
  14: 'update'
};

function parseIgdbGameType(
  rawType?: { id?: number; type?: string } | number | null,
  legacyCategory?: number,
  hasVersionParent: boolean = false
): GameTypeCategory {
  let mapped: GameTypeCategory = 'unknown';

  if (typeof rawType === 'number' && IGDB_CATEGORY_TO_GAME_TYPE[rawType]) {
    mapped = IGDB_CATEGORY_TO_GAME_TYPE[rawType];
  } else if (rawType && typeof rawType === 'object') {
    const label = String(rawType.type || '').trim().toLowerCase();
    if (label.includes('standalone') && label.includes('expansion')) mapped = 'standalone_expansion';
    else if (label.includes('dlc') || label.includes('addon')) mapped = 'dlc';
    else if (label.includes('expansion')) mapped = 'expansion';
    else if (label.includes('remaster')) mapped = 'remaster';
    else if (label.includes('remake')) mapped = 'remake';
    else if (label.includes('expanded')) mapped = 'expanded_game';
    else if (label.includes('bundle')) mapped = 'bundle';
    else if (label.includes('port')) mapped = 'port';
    else if (label.includes('mod')) mapped = 'mod';
    else if (label.includes('episode')) mapped = 'episode';
    else if (label.includes('season')) mapped = 'season';
    else if (label.includes('fork')) mapped = 'fork';
    else if (label.includes('pack')) mapped = 'pack';
    else if (label.includes('update')) mapped = 'update';
    else if (label.includes('main')) mapped = 'main_game';
    else if (typeof rawType.id === 'number' && IGDB_CATEGORY_TO_GAME_TYPE[rawType.id]) {
      mapped = IGDB_CATEGORY_TO_GAME_TYPE[rawType.id];
    }
  } else if (typeof legacyCategory === 'number' && IGDB_CATEGORY_TO_GAME_TYPE[legacyCategory]) {
    mapped = IGDB_CATEGORY_TO_GAME_TYPE[legacyCategory];
  }

  if (hasVersionParent && (mapped === 'main_game' || mapped === 'unknown')) {
    return 'edition';
  }
  return mapped;
}

function parseIgdbEpochDate(unixSeconds?: number): { releaseDate: string; year: number | string } {
  if (typeof unixSeconds === 'number' && Number.isFinite(unixSeconds)) {
    const dt = new Date(unixSeconds * 1000);
    if (!Number.isNaN(dt.getTime())) {
      return {
        releaseDate: dt.toISOString().slice(0, 10),
        year: dt.getUTCFullYear()
      };
    }
  }
  return { releaseDate: '', year: 'N/A' };
}

function extractNumericIds(list?: Array<number | IGDBGameRef>): number[] {
  if (!Array.isArray(list)) return [];
  const ids = new Set<number>();
  for (const item of list) {
    const rawId = typeof item === 'number' ? item : item?.id;
    if (typeof rawId === 'number' && Number.isSafeInteger(rawId) && rawId > 0) {
      ids.add(rawId);
    }
  }
  return Array.from(ids);
}

function parseIgdbStoreLinks(websites?: IGDBGame['websites']): GameStoreLink[] {
  if (!Array.isArray(websites)) return [];
  const results: GameStoreLink[] = [];
  const seenStore = new Set<string>();

  const classify = (
    url: string,
    typeLabel: string,
    category?: number
  ): { store: GameStoreLink['store']; label: string } | null => {
    const u = url.toLowerCase();
    const t = typeLabel.toLowerCase();
    if (u.includes('store.steampowered.com') || t.includes('steam') || category === 13) {
      return { store: 'steam', label: 'Steam' };
    }
    if (u.includes('store.playstation.com') || t.includes('playstation')) {
      return { store: 'playstation', label: 'PlayStation' };
    }
    if (u.includes('xbox.com') || u.includes('microsoft.com/en-us/p/') || t.includes('xbox')) {
      return { store: 'xbox', label: 'Xbox' };
    }
    if (u.includes('nintendo.com') || t.includes('nintendo')) {
      return { store: 'nintendo', label: 'Nintendo' };
    }
    if (u.includes('epicgames.com') || t.includes('epic') || category === 16) {
      return { store: 'epic', label: 'Epic Games' };
    }
    if (u.includes('gog.com') || t.includes('gog') || category === 17) {
      return { store: 'gog', label: 'GOG' };
    }
    if (u.includes('itch.io') || t.includes('itch') || category === 15) {
      return { store: 'itch', label: 'itch.io' };
    }
    if (t.includes('official') || category === 1) {
      return { store: 'official', label: 'Official Site' };
    }
    return null;
  };

  for (const site of websites) {
    const url = typeof site?.url === 'string' ? site.url.trim() : '';
    if (!url || !/^https?:\/\//i.test(url)) continue;
    const typeLabel =
      site.type && typeof site.type === 'object' ? String(site.type.type || '') : '';
    const match = classify(url, typeLabel, site.category);
    if (!match || seenStore.has(match.store)) continue;
    seenStore.add(match.store);
    results.push({ label: match.label, url, store: match.store });
  }

  return results;
}

function parseIgdbTrailers(videos?: IGDBGame['videos']): GameTrailer[] {
  if (!Array.isArray(videos)) return [];
  const results: GameTrailer[] = [];
  const seen = new Set<string>();
  for (const v of videos) {
    const videoId = typeof v?.video_id === 'string' ? v.video_id.trim() : '';
    if (!videoId || seen.has(videoId)) continue;
    seen.add(videoId);
    results.push({
      videoId,
      name: (v.name || 'Trailer').trim(),
      url: `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`
    });
    if (results.length >= 6) break;
  }
  return results;
}

function parseIgdbPlatformReleaseDates(
  releaseDates?: IGDBGame['release_dates']
): GamePlatformReleaseDate[] {
  if (!Array.isArray(releaseDates)) return [];
  const byPlatform = new Map<string, GamePlatformReleaseDate>();
  for (const rd of releaseDates) {
    const plat = (rd?.platform?.abbreviation || rd?.platform?.name || '').trim();
    if (!plat) continue;
    const dateStr =
      typeof rd.date === 'number' && Number.isFinite(rd.date)
        ? parseIgdbEpochDate(rd.date).releaseDate
        : '';
    const human = (rd.human || dateStr || 'TBA').trim();
    const existing = byPlatform.get(plat);
    if (!existing) {
      byPlatform.set(plat, { platform: plat, ...(dateStr ? { date: dateStr } : {}), human });
    } else if (dateStr && (!existing.date || dateStr < existing.date)) {
      byPlatform.set(plat, { platform: plat, date: dateStr, human });
    }
  }
  return Array.from(byPlatform.values()).sort((a, b) => {
    if (a.date && b.date) return a.date.localeCompare(b.date);
    if (a.date) return -1;
    if (b.date) return 1;
    return a.platform.localeCompare(b.platform);
  });
}

function parseIgdbMultiplayerInfo(
  modes?: IGDBGame['multiplayer_modes']
): GameMultiplayerSummary | null {
  if (!Array.isArray(modes) || modes.length === 0) return null;
  const summary: GameMultiplayerSummary = {};
  let hasAny = false;
  for (const m of modes) {
    if (!m) continue;
    if (m.onlinecoop) { summary.onlineCoop = true; hasAny = true; }
    if (m.offlinecoop) { summary.offlineCoop = true; hasAny = true; }
    if (m.campaigncoop) { summary.campaignCoop = true; hasAny = true; }
    if (m.splitscreen || m.splitscreenonline) { summary.splitscreen = true; hasAny = true; }
    if (m.lancoop) { summary.lanCoop = true; hasAny = true; }
    if (m.dropin) { summary.dropIn = true; hasAny = true; }
    if (typeof m.onlinemax === 'number' && m.onlinemax > (summary.maxOnlinePlayers || 0)) {
      summary.maxOnlinePlayers = m.onlinemax; hasAny = true;
    }
    if (typeof m.offlinemax === 'number' && m.offlinemax > (summary.maxOfflinePlayers || 0)) {
      summary.maxOfflinePlayers = m.offlinemax; hasAny = true;
    }
    if (typeof m.onlinecoopmax === 'number' && m.onlinecoopmax > (summary.maxOnlineCoopPlayers || 0)) {
      summary.maxOnlineCoopPlayers = m.onlinecoopmax; hasAny = true;
    }
    if (typeof m.offlinecoopmax === 'number' && m.offlinecoopmax > (summary.maxOfflineCoopPlayers || 0)) {
      summary.maxOfflineCoopPlayers = m.offlinecoopmax; hasAny = true;
    }
  }
  return hasAny ? summary : null;
}

const LEGACY_ESRB_RATING: Record<number, string> = {
  6: 'RP',
  7: 'EC',
  8: 'E',
  9: 'E10+',
  10: 'T',
  11: 'M',
  12: 'AO'
};

const LEGACY_PEGI_RATING: Record<number, string> = {
  1: 'PEGI 3',
  2: 'PEGI 7',
  3: 'PEGI 12',
  4: 'PEGI 16',
  5: 'PEGI 18'
};

function parseIgdbCertification(ageRatings?: IGDBGame['age_ratings']): string | null {
  if (!Array.isArray(ageRatings) || ageRatings.length === 0) return null;
  let esrb: string | null = null;
  let pegi: string | null = null;
  let fallback: string | null = null;

  for (const ar of ageRatings) {
    const orgName = String(ar?.organization?.name || '').trim().toUpperCase();
    const catRating = String(ar?.rating_category?.rating || '').trim();
    if (orgName === 'ESRB' && catRating) {
      esrb = catRating === 'E10' ? 'E10+' : catRating;
    } else if (orgName === 'PEGI' && catRating) {
      pegi = catRating.toUpperCase().startsWith('PEGI') ? catRating : `PEGI ${catRating}`;
    } else if (ar?.category === 1 && typeof ar.rating === 'number' && LEGACY_ESRB_RATING[ar.rating]) {
      esrb = LEGACY_ESRB_RATING[ar.rating];
    } else if (ar?.category === 2 && typeof ar.rating === 'number' && LEGACY_PEGI_RATING[ar.rating]) {
      pegi = LEGACY_PEGI_RATING[ar.rating];
    } else if (catRating && !fallback) {
      fallback = orgName ? `${orgName} ${catRating}` : catRating;
    }
  }

  return esrb || pegi || fallback || null;
}

function parseIgdbRelatedGames(raw: IGDBGame): GameRelatedEntry[] {
  const specs: Array<{ list?: Array<number | IGDBGameRef>; relation: GameRelationKind }> = [
    { list: raw.remakes, relation: 'remake' },
    { list: raw.remasters, relation: 'remaster' },
    { list: raw.expanded_games, relation: 'expanded_game' },
    { list: raw.standalone_expansions, relation: 'standalone_expansion' },
    { list: raw.expansions, relation: 'expansion' },
    { list: raw.dlcs, relation: 'dlc' },
    { list: raw.ports, relation: 'port' }
  ];

  const entries: GameRelatedEntry[] = [];
  const seen = new Set<number>();

  for (const spec of specs) {
    if (!Array.isArray(spec.list)) continue;
    for (const item of spec.list) {
      if (!item || typeof item !== 'object' || typeof item.id !== 'number' || !item.name) continue;
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      const { releaseDate, year } = parseIgdbEpochDate(item.first_release_date);
      entries.push({
        id: item.id,
        title: item.name,
        year,
        releaseDate: releaseDate || undefined,
        posterUrl: buildIgdbImageUrl(item.cover?.image_id, 'cover_big'),
        communityRating:
          typeof item.total_rating === 'number' && Number.isFinite(item.total_rating)
            ? Math.round((item.total_rating / 10) * 10) / 10
            : null,
        relation: spec.relation,
        versionTitle: item.version_title || null,
        gameType: parseIgdbGameType(item.game_type, item.category, false)
      });
    }
  }

  return entries;
}

function parseIgdbSimilarGames(rawList?: IGDBGame['similar_games']): GameSimilarEntry[] {
  if (!Array.isArray(rawList)) return [];
  const entries: GameSimilarEntry[] = [];
  const seen = new Set<number>();
  for (const item of rawList) {
    if (!item || typeof item !== 'object' || typeof item.id !== 'number' || !item.name) continue;
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    const { releaseDate, year } = parseIgdbEpochDate(item.first_release_date);
    const platforms = Array.from(
      new Set((item.platforms || []).map(p => (p?.abbreviation || p?.name || '').trim()).filter(Boolean))
    );
    const genres = Array.from(
      new Set((item.genres || []).map(g => (g?.name || '').trim()).filter(Boolean))
    );
    entries.push({
      id: item.id,
      title: item.name,
      year,
      releaseDate: releaseDate || undefined,
      posterUrl: buildIgdbImageUrl(item.cover?.image_id, 'cover_big'),
      communityRating:
        typeof item.total_rating === 'number' && Number.isFinite(item.total_rating)
          ? Math.round((item.total_rating / 10) * 10) / 10
          : null,
      platforms: platforms.length > 0 ? platforms : undefined,
      genres: genres.length > 0 ? genres : undefined
    });
    if (entries.length >= 12) break;
  }
  return entries;
}

/**
 * Normalize a raw IGDB v4 game object (and optional time-to-beat record) into MediaSearchResult.
 */
export function normalizeIGDBGame(raw: IGDBGame, timeToBeat?: IGDBTimeToBeat | null): MediaSearchResult {
  const { releaseDate, year } = parseIgdbEpochDate(raw.first_release_date);

  let communityRating: number | null = null;
  let communityRatingCount: number | null = null;
  if (typeof raw.total_rating === 'number' && Number.isFinite(raw.total_rating)) {
    communityRating = Math.round((raw.total_rating / 10) * 10) / 10;
    communityRatingCount = typeof raw.total_rating_count === 'number' ? raw.total_rating_count : null;
  } else if (typeof raw.aggregated_rating === 'number' && Number.isFinite(raw.aggregated_rating)) {
    communityRating = Math.round((raw.aggregated_rating / 10) * 10) / 10;
    communityRatingCount = typeof raw.aggregated_rating_count === 'number' ? raw.aggregated_rating_count : null;
  } else if (typeof raw.rating === 'number' && Number.isFinite(raw.rating)) {
    communityRating = Math.round((raw.rating / 10) * 10) / 10;
    communityRatingCount = typeof raw.rating_count === 'number' ? raw.rating_count : null;
  }

  const criticRating =
    typeof raw.aggregated_rating === 'number' && Number.isFinite(raw.aggregated_rating)
      ? Math.round((raw.aggregated_rating / 10) * 10) / 10
      : null;
  const criticRatingCount =
    typeof raw.aggregated_rating_count === 'number' ? raw.aggregated_rating_count : null;
  const playerRating =
    typeof raw.rating === 'number' && Number.isFinite(raw.rating)
      ? Math.round((raw.rating / 10) * 10) / 10
      : null;
  const playerRatingCount =
    typeof raw.rating_count === 'number' ? raw.rating_count : null;

  const posterUrl =
    buildIgdbImageUrl(raw.cover?.image_id, 'cover_big_2x') ||
    buildIgdbImageUrl(raw.artworks?.[0]?.image_id, 'cover_big_2x') ||
    buildIgdbImageUrl(raw.screenshots?.[0]?.image_id, 'screenshot_big');

  const backdropUrl =
    buildIgdbImageUrl(raw.artworks?.[0]?.image_id, '1080p') ||
    buildIgdbImageUrl(raw.screenshots?.[0]?.image_id, 'screenshot_big');

  const screenshots = Array.from(
    new Set(
      (raw.screenshots || [])
        .map(s => buildIgdbImageUrl(s?.image_id, 'screenshot_big'))
        .filter((u): u is string => Boolean(u))
    )
  ).slice(0, 10);

  const artworks = Array.from(
    new Set(
      (raw.artworks || [])
        .map(a => buildIgdbImageUrl(a?.image_id, '1080p'))
        .filter((u): u is string => Boolean(u))
    )
  ).slice(0, 6);

  const genres = Array.from(
    new Set(
      (raw.genres || [])
        .map(g => (g?.name || '').trim())
        .filter(Boolean)
    )
  );

  const platforms = Array.from(
    new Set(
      (raw.platforms || [])
        .map(p => (p?.name || p?.abbreviation || '').trim())
        .filter(Boolean)
    )
  );

  const developers = Array.from(
    new Set(
      (raw.involved_companies || [])
        .filter(ic => ic?.developer && ic.company?.name)
        .map(ic => String(ic.company!.name).trim())
        .filter(Boolean)
    )
  );

  const publishers = Array.from(
    new Set(
      (raw.involved_companies || [])
        .filter(ic => ic?.publisher && ic.company?.name)
        .map(ic => String(ic.company!.name).trim())
        .filter(Boolean)
    )
  );

  const seenFranchise = new Set<number>();
  const gameFranchises = (raw.franchises || [])
    .filter((f): f is { id: number; name: string } => typeof f?.id === 'number' && Number.isSafeInteger(f.id) && f.id > 0 && Boolean(f?.name && f.name.trim()))
    .map(f => ({ id: f.id, name: f.name.trim() }))
    .filter(f => (seenFranchise.has(f.id) ? false : (seenFranchise.add(f.id), true)));

  const seenCollection = new Set<number>();
  const gameCollections = (raw.collections || [])
    .filter((c): c is { id: number; name: string } => typeof c?.id === 'number' && Number.isSafeInteger(c.id) && c.id > 0 && Boolean(c?.name && c.name.trim()))
    .map(c => ({ id: c.id, name: c.name.trim() }))
    .filter(c => (seenCollection.has(c.id) ? false : (seenCollection.add(c.id), true)));

  const primaryFranchise = gameFranchises[0] || raw.franchises?.[0];
  const primaryCollection = gameCollections[0] || raw.collections?.[0];

  const parentGameId =
    typeof raw.parent_game === 'number'
      ? raw.parent_game
      : raw.parent_game && typeof raw.parent_game === 'object'
        ? raw.parent_game.id
        : null;
  const parentGameName =
    raw.parent_game && typeof raw.parent_game === 'object' ? raw.parent_game.name || null : null;

  const versionParentId =
    typeof raw.version_parent === 'number'
      ? raw.version_parent
      : raw.version_parent && typeof raw.version_parent === 'object'
        ? raw.version_parent.id
        : null;
  const versionParentName =
    raw.version_parent && typeof raw.version_parent === 'object'
      ? raw.version_parent.name || null
      : null;

  const gameType = parseIgdbGameType(raw.game_type, raw.category, versionParentId != null);

  const toHours = (sec?: number) =>
    typeof sec === 'number' && Number.isFinite(sec) && sec > 0
      ? Math.round((sec / 3600) * 10) / 10
      : null;

  const playtimeMainHours = toHours(timeToBeat?.hastily);
  const playtimeMainExtrasHours = toHours(timeToBeat?.normally);
  const playtimeCompletionistHours = toHours(timeToBeat?.completely);
  const estimatedPlaytimeHours =
    playtimeMainExtrasHours ?? playtimeMainHours ?? playtimeCompletionistHours ?? null;

  const relatedGames = parseIgdbRelatedGames(raw);
  const similarGames = parseIgdbSimilarGames(raw.similar_games);
  const storeLinks = parseIgdbStoreLinks(raw.websites);
  const trailers = parseIgdbTrailers(raw.videos);
  const platformReleaseDates = parseIgdbPlatformReleaseDates(raw.release_dates);
  const multiplayerInfo = parseIgdbMultiplayerInfo(raw.multiplayer_modes);
  const certification = parseIgdbCertification(raw.age_ratings);

  const gameModes = Array.from(
    new Set((raw.game_modes || []).map(m => (m?.name || '').trim()).filter(Boolean))
  );
  const playerPerspectives = Array.from(
    new Set((raw.player_perspectives || []).map(p => (p?.name || '').trim()).filter(Boolean))
  );
  const themes = Array.from(
    new Set((raw.themes || []).map(t => (t?.name || '').trim()).filter(Boolean))
  );
  const gameEngines = Array.from(
    new Set((raw.game_engines || []).map(e => (e?.name || '').trim()).filter(Boolean))
  );

  const remasterIds = extractNumericIds(raw.remasters);
  const remakeIds = extractNumericIds(raw.remakes);
  const expandedGameIds = extractNumericIds(raw.expanded_games);
  const portIds = extractNumericIds(raw.ports);
  const dlcIds = extractNumericIds(raw.dlcs);
  const expansionIds = extractNumericIds(raw.expansions);
  const standaloneExpansionIds = extractNumericIds(raw.standalone_expansions);

  return {
    externalId: raw.id,
    igdbId: raw.id,
    source: 'igdb',
    type: 'game',
    title: raw.name || 'Untitled Game',
    year,
    releaseDate,
    overview: raw.summary || raw.storyline || '',
    rating: null,
    communityRating,
    communityRatingCount,
    criticRating,
    criticRatingCount,
    playerRating,
    playerRatingCount,
    certification,
    posterUrl,
    backdropUrl,
    screenshots: screenshots.length > 0 ? screenshots : undefined,
    artworks: artworks.length > 0 ? artworks : undefined,
    popularity: typeof raw.hypes === 'number' ? raw.hypes : undefined,
    genres: genres.length > 0 ? genres : undefined,
    platforms: platforms.length > 0 ? platforms : undefined,
    developer: developers[0] || undefined,
    developers: developers.length > 0 ? developers : undefined,
    publisher: publishers[0] || undefined,
    publishers: publishers.length > 0 ? publishers : undefined,
    estimatedPlaytimeHours,
    playtimeMainHours,
    playtimeMainExtrasHours,
    playtimeCompletionistHours,
    gameFranchiseId: primaryFranchise?.id ?? null,
    gameFranchiseName: primaryFranchise?.name ?? null,
    gameCollectionId: primaryCollection?.id ?? null,
    gameCollectionName: primaryCollection?.name ?? null,
    gameFranchises: gameFranchises.length > 0 ? gameFranchises : undefined,
    gameCollections: gameCollections.length > 0 ? gameCollections : undefined,
    gameType,
    parentGameId,
    parentGameName,
    versionParentId,
    versionParentName,
    versionTitle: raw.version_title || null,
    relatedGames: relatedGames.length > 0 ? relatedGames : undefined,
    similarGames: similarGames.length > 0 ? similarGames : undefined,
    storeLinks: storeLinks.length > 0 ? storeLinks : undefined,
    trailers: trailers.length > 0 ? trailers : undefined,
    platformReleaseDates: platformReleaseDates.length > 0 ? platformReleaseDates : undefined,
    gameModes: gameModes.length > 0 ? gameModes : undefined,
    multiplayerInfo,
    playerPerspectives: playerPerspectives.length > 0 ? playerPerspectives : undefined,
    themes: themes.length > 0 ? themes : undefined,
    gameEngines: gameEngines.length > 0 ? gameEngines : undefined,
    remasterIds: remasterIds.length > 0 ? remasterIds : undefined,
    remakeIds: remakeIds.length > 0 ? remakeIds : undefined,
    expandedGameIds: expandedGameIds.length > 0 ? expandedGameIds : undefined,
    portIds: portIds.length > 0 ? portIds : undefined,
    dlcIds: dlcIds.length > 0 ? dlcIds : undefined,
    expansionIds: expansionIds.length > 0 ? expansionIds : undefined,
    standaloneExpansionIds: standaloneExpansionIds.length > 0 ? standaloneExpansionIds : undefined
  };
}

async function parseProxyErrorMessage(res: Response, fallbackPrefix: string): Promise<string> {
  try {
    const json = (await res.json()) as { error?: string };
    if (json && typeof json.error === 'string' && json.error.trim()) {
      return json.error.trim();
    }
  } catch {
    // ignore JSON parse errors
  }
  return `${fallbackPrefix} (HTTP ${res.status})`;
}

/**
 * Verify connectivity and Twitch secret configuration on the IGDB Cloudflare Worker proxy.
 */
export async function testIgdbProxyConnection(
  overrideUrl?: string,
  overrideKey?: string
): Promise<IGDBHealthResponse> {
  const resolved = await getIgdbProxyConfig();
  const baseUrl = overrideUrl !== undefined ? normalizeBaseUrl(overrideUrl) || resolved.proxyUrl : resolved.proxyUrl;
  const proxyKey = overrideKey !== undefined ? String(overrideKey).trim() : resolved.proxyKey;

  if (!baseUrl) {
    throw new Error('Please enter a Cloudflare Worker URL or configure Cloud Sync first.');
  }

  const res = await fetch(`${baseUrl}/api/igdb/health`, {
    method: 'GET',
    headers: buildIgdbProxyHeaders(proxyKey)
  });

  if (!res.ok) {
    throw new Error(await parseProxyErrorMessage(res, 'IGDB proxy health check failed'));
  }

  return (await res.json()) as IGDBHealthResponse;
}

/**
 * Search video games via the configured IGDB Cloudflare Worker proxy.
 */
export async function searchIGDBGames(query: string, limit: number = 15): Promise<MediaSearchResult[]> {
  const trimmed = String(query || '').trim();
  if (!trimmed) return [];

  const { proxyUrl, proxyKey } = await getIgdbProxyConfig();
  if (!proxyUrl) {
    throw new Error(
      'IGDB proxy is not configured. Add your Cloudflare Worker URL in Settings -> IGDB Games API (or configure Cloud Sync).'
    );
  }

  const safeLimit = Math.min(25, Math.max(1, Math.floor(limit)));
  const url = `${proxyUrl}/api/igdb/search?q=${encodeURIComponent(trimmed)}&limit=${safeLimit}`;
  const res = await fetch(url, {
    method: 'GET',
    headers: buildIgdbProxyHeaders(proxyKey)
  });

  if (!res.ok) {
    throw new Error(await parseProxyErrorMessage(res, 'IGDB search failed'));
  }

  const data = (await res.json()) as { results?: IGDBGame[] };
  const rows = Array.isArray(data?.results) ? data.results : [];
  return rows.map(row => normalizeIGDBGame(row));
}

/**
 * Search PC video games via CheapShark API (free, zero-key, native browser CORS, PC-only & minimal metadata).
 */
export async function searchCheapSharkGames(
  query: string,
  limit: number = 15
): Promise<MediaSearchResult[]> {
  const trimmed = String(query || '').trim();
  if (!trimmed) return [];

  const safeLimit = Math.min(60, Math.max(1, Math.floor(limit)));
  const url = `${CHEAPSHARK_BASE_URL}/games?title=${encodeURIComponent(trimmed)}&limit=${safeLimit}`;
  const res = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json' }
  });

  if (!res.ok) {
    throw new Error(`CheapShark game search failed (HTTP ${res.status})`);
  }

  const rows = (await res.json()) as CheapSharkGameResult[];
  if (!Array.isArray(rows)) return [];

  return rows.map(g => ({
    externalId: g.gameID,
    source: 'cheapshark' as const,
    type: 'game' as const,
    title: g.external || g.internalName || 'Untitled Game',
    year: 'N/A',
    releaseDate: '',
    overview: g.steamAppID
      ? 'PC game via CheapShark (Steam catalog • minimal metadata)'
      : 'PC game via CheapShark (PC-only • minimal metadata)',
    rating: null,
    communityRating: null,
    posterUrl: g.thumb || null,
    backdropUrl: g.steamAppID
      ? `https://cdn.cloudflare.steamstatic.com/steam/apps/${g.steamAppID}/header.jpg`
      : (g.thumb || null),
    platforms: ['PC']
  }));
}

/**
 * Fetch detailed game metadata and time-to-beat estimates from the IGDB proxy.
 */
export async function fetchIGDBGameDetails(igdbId: string | number): Promise<FullMediaDetailsResponse> {
  const { proxyUrl, proxyKey } = await getIgdbProxyConfig();
  if (!proxyUrl) {
    throw new Error(
      'IGDB proxy is not configured. Add your Cloudflare Worker URL in Settings -> IGDB Games API (or configure Cloud Sync).'
    );
  }

  const url = `${proxyUrl}/api/igdb/game/${encodeURIComponent(String(igdbId))}`;
  const res = await fetch(url, {
    method: 'GET',
    headers: buildIgdbProxyHeaders(proxyKey)
  });

  if (!res.ok) {
    throw new Error(await parseProxyErrorMessage(res, 'IGDB game detail request failed'));
  }

  const data = (await res.json()) as { game?: IGDBGame; timeToBeat?: IGDBTimeToBeat | null };
  if (!data?.game) {
    throw new Error('IGDB returned no game data.');
  }

  const { status: _ignoredStatus, ...gameFields } = normalizeIGDBGame(data.game, data.timeToBeat ?? null);
  return {
    media: {
      ...gameFields,
      totalSeasons: 0,
      totalEpisodes: 1,
      watchedEpisodesCount: 0
    },
    episodes: []
  };
}

/**
 * Fetch an IGDB franchise or collection with its games list (with offline-first caching).
 */
export async function fetchIGDBFranchise(
  id: string | number,
  kind: 'franchise' | 'collection' = 'franchise',
  options?: { forceRefresh?: boolean }
): Promise<IGDBFranchiseDetail | null> {
  const cached = await getCachedGameSeries(kind, id);
  if (cached && cached.isFresh && !options?.forceRefresh) {
    return cached.data;
  }

  const { proxyUrl, proxyKey } = await getIgdbProxyConfig();
  if (!proxyUrl) {
    if (cached) return cached.data;
    throw new Error(
      'IGDB proxy is not configured. Add your Cloudflare Worker URL in Settings -> IGDB Games API (or configure Cloud Sync).'
    );
  }

  const url = `${proxyUrl}/api/igdb/${kind}/${encodeURIComponent(String(id))}`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'GET',
      headers: buildIgdbProxyHeaders(proxyKey)
    });
  } catch (err) {
    if (cached) return cached.data;
    throw err;
  }

  if (res.status === 404) return null;
  if (!res.ok) {
    if (cached) return cached.data;
    throw new Error(await parseProxyErrorMessage(res, `IGDB ${kind} request failed`));
  }

  const data = (await res.json()) as {
    franchise?: { id: number; name: string; games?: IGDBGame[] };
    collection?: {
      id: number;
      name: string;
      games?: IGDBGame[];
      as_parent_relations?: Array<{ child_collection?: { id?: number; name?: string } }>;
      as_child_relations?: Array<{ parent_collection?: { id?: number; name?: string } }>;
    };
  };
  const group = kind === 'franchise' ? data?.franchise : data?.collection;
  if (!group) return null;

  const relatedCollections: IGDBRelatedCollection[] = [];
  if (kind === 'collection' && data?.collection) {
    const seenCol = new Set<number>([group.id]);
    for (const rel of data.collection.as_parent_relations || []) {
      const child = rel?.child_collection;
      if (child && typeof child.id === 'number' && child.name && !seenCol.has(child.id)) {
        seenCol.add(child.id);
        relatedCollections.push({ id: child.id, name: child.name, relation: 'child' });
      }
    }
    for (const rel of data.collection.as_child_relations || []) {
      const parent = rel?.parent_collection;
      if (parent && typeof parent.id === 'number' && parent.name && !seenCol.has(parent.id)) {
        seenCol.add(parent.id);
        relatedCollections.push({ id: parent.id, name: parent.name, relation: 'parent' });
      }
    }
  }

  const detail: IGDBFranchiseDetail = {
    id: group.id,
    name: group.name,
    kind,
    games: Array.isArray(group.games) ? group.games.map(g => normalizeIGDBGame(g)) : [],
    ...(relatedCollections.length > 0 ? { relatedCollections } : {})
  };

  try {
    return await saveCachedGameSeries(detail);
  } catch {
    return detail;
  }
}

/**
 * Sync latest IGDB metadata and time-to-beat estimate for a saved game while
 * strictly preserving all user-owned tracking fields (status, selectedPlatform,
 * hoursPlayed, completionPercent, rating, notes, lists, isPinned, pinnedAt).
 */
export async function syncGameMetadata(
  mediaItem: MediaItem
): Promise<{ hasUpdates: boolean; updatedItem: MediaItem }> {
  if (!mediaItem || mediaItem.type !== 'game') {
    throw new Error('syncGameMetadata can only be called on game items.');
  }

  const igdbId = mediaItem.igdbId ?? (mediaItem.source === 'igdb' ? mediaItem.externalId : null);
  if (igdbId == null || String(igdbId).trim() === '') {
    throw new Error('This game does not have an IGDB ID linked.');
  }

  const fresh = await fetchIGDBGameDetails(igdbId);
  const f = fresh.media;

  const mergedPlatforms =
    f.platforms && f.platforms.length > 0 ? f.platforms : mediaItem.platforms;
  const mergedGenres =
    f.genres && f.genres.length > 0 ? f.genres : mediaItem.genres;
  const mergedDevelopers =
    f.developers && f.developers.length > 0 ? f.developers : mediaItem.developers;
  const mergedPublishers =
    f.publishers && f.publishers.length > 0 ? f.publishers : mediaItem.publishers;

  const targetHours =
    mediaItem.playtimeTarget === 'main'
      ? (f.playtimeMainHours ?? mediaItem.playtimeMainHours)
      : mediaItem.playtimeTarget === 'completionist'
        ? (f.playtimeCompletionistHours ?? mediaItem.playtimeCompletionistHours)
        : (f.playtimeMainExtrasHours ?? mediaItem.playtimeMainExtrasHours);

  const merged: MediaItem = {
    ...mediaItem,
    igdbId: f.igdbId ?? igdbId,
    title: f.title || mediaItem.title,
    year: f.year && f.year !== 'N/A' ? f.year : mediaItem.year,
    releaseDate: f.releaseDate || mediaItem.releaseDate,
    overview: f.overview || mediaItem.overview,
    posterUrl: f.posterUrl || mediaItem.posterUrl,
    backdropUrl: f.backdropUrl || mediaItem.backdropUrl,
    genres: mergedGenres,
    platforms: mergedPlatforms,
    developer: f.developer || mediaItem.developer,
    developers: mergedDevelopers,
    publisher: f.publisher || mediaItem.publisher,
    publishers: mergedPublishers,
    communityRating: f.communityRating ?? mediaItem.communityRating ?? null,
    communityRatingCount: f.communityRatingCount ?? mediaItem.communityRatingCount ?? null,
    criticRating: f.criticRating ?? mediaItem.criticRating ?? null,
    criticRatingCount: f.criticRatingCount ?? mediaItem.criticRatingCount ?? null,
    playerRating: f.playerRating ?? mediaItem.playerRating ?? null,
    playerRatingCount: f.playerRatingCount ?? mediaItem.playerRatingCount ?? null,
    certification: f.certification ?? mediaItem.certification ?? null,
    estimatedPlaytimeHours: targetHours ?? f.estimatedPlaytimeHours ?? mediaItem.estimatedPlaytimeHours ?? null,
    playtimeMainHours: f.playtimeMainHours ?? mediaItem.playtimeMainHours ?? null,
    playtimeMainExtrasHours: f.playtimeMainExtrasHours ?? mediaItem.playtimeMainExtrasHours ?? null,
    playtimeCompletionistHours: f.playtimeCompletionistHours ?? mediaItem.playtimeCompletionistHours ?? null,
    gameFranchiseId: f.gameFranchiseId ?? mediaItem.gameFranchiseId ?? null,
    gameFranchiseName: f.gameFranchiseName ?? mediaItem.gameFranchiseName ?? null,
    gameCollectionId: f.gameCollectionId ?? mediaItem.gameCollectionId ?? null,
    gameCollectionName: f.gameCollectionName ?? mediaItem.gameCollectionName ?? null,
    gameFranchises: f.gameFranchises?.length ? f.gameFranchises : mediaItem.gameFranchises,
    gameCollections: f.gameCollections?.length ? f.gameCollections : mediaItem.gameCollections,
    gameType: f.gameType && f.gameType !== 'unknown' ? f.gameType : mediaItem.gameType,
    parentGameId: f.parentGameId ?? mediaItem.parentGameId ?? null,
    parentGameName: f.parentGameName ?? mediaItem.parentGameName ?? null,
    versionParentId: f.versionParentId ?? mediaItem.versionParentId ?? null,
    versionParentName: f.versionParentName ?? mediaItem.versionParentName ?? null,
    versionTitle: f.versionTitle ?? mediaItem.versionTitle ?? null,
    relatedGames: f.relatedGames?.length ? f.relatedGames : mediaItem.relatedGames,
    similarGames: f.similarGames?.length ? f.similarGames : mediaItem.similarGames,
    storeLinks: f.storeLinks?.length ? f.storeLinks : mediaItem.storeLinks,
    trailers: f.trailers?.length ? f.trailers : mediaItem.trailers,
    platformReleaseDates: f.platformReleaseDates?.length ? f.platformReleaseDates : mediaItem.platformReleaseDates,
    screenshots: f.screenshots?.length ? f.screenshots : mediaItem.screenshots,
    artworks: f.artworks?.length ? f.artworks : mediaItem.artworks,
    gameModes: f.gameModes?.length ? f.gameModes : mediaItem.gameModes,
    multiplayerInfo: f.multiplayerInfo ?? mediaItem.multiplayerInfo ?? null,
    playerPerspectives: f.playerPerspectives?.length ? f.playerPerspectives : mediaItem.playerPerspectives,
    themes: f.themes?.length ? f.themes : mediaItem.themes,
    gameEngines: f.gameEngines?.length ? f.gameEngines : mediaItem.gameEngines,
    // Strictly preserve user fields
    status: mediaItem.status,
    selectedPlatform: mediaItem.selectedPlatform ?? null,
    hoursPlayed: mediaItem.hoursPlayed ?? 0,
    completionPercent: mediaItem.completionPercent ?? 0,
    playtimeTarget: mediaItem.playtimeTarget,
    completedDlcIds: mediaItem.completedDlcIds,
    rating: mediaItem.rating ?? null,
    notes: mediaItem.notes,
    lists: mediaItem.lists,
    isPinned: mediaItem.isPinned,
    pinnedAt: mediaItem.pinnedAt,
    lastSyncedAt: new Date().toISOString()
  };

  const arraysEqual = (a?: string[], b?: string[]) =>
    JSON.stringify(a || []) === JSON.stringify(b || []);

  const hasUpdates =
    merged.title !== mediaItem.title ||
    merged.year !== mediaItem.year ||
    merged.releaseDate !== mediaItem.releaseDate ||
    merged.overview !== mediaItem.overview ||
    merged.posterUrl !== mediaItem.posterUrl ||
    merged.backdropUrl !== mediaItem.backdropUrl ||
    merged.communityRating !== (mediaItem.communityRating ?? null) ||
    merged.communityRatingCount !== (mediaItem.communityRatingCount ?? null) ||
    merged.criticRating !== (mediaItem.criticRating ?? null) ||
    merged.playerRating !== (mediaItem.playerRating ?? null) ||
    merged.certification !== (mediaItem.certification ?? null) ||
    merged.estimatedPlaytimeHours !== (mediaItem.estimatedPlaytimeHours ?? null) ||
    merged.playtimeMainHours !== (mediaItem.playtimeMainHours ?? null) ||
    merged.playtimeMainExtrasHours !== (mediaItem.playtimeMainExtrasHours ?? null) ||
    merged.playtimeCompletionistHours !== (mediaItem.playtimeCompletionistHours ?? null) ||
    merged.developer !== mediaItem.developer ||
    merged.publisher !== mediaItem.publisher ||
    merged.gameFranchiseName !== (mediaItem.gameFranchiseName ?? null) ||
    merged.gameCollectionName !== (mediaItem.gameCollectionName ?? null) ||
    JSON.stringify(merged.gameFranchises || []) !== JSON.stringify(mediaItem.gameFranchises || []) ||
    JSON.stringify(merged.gameCollections || []) !== JSON.stringify(mediaItem.gameCollections || []) ||
    merged.gameType !== mediaItem.gameType ||
    merged.versionParentId !== (mediaItem.versionParentId ?? null) ||
    merged.parentGameId !== (mediaItem.parentGameId ?? null) ||
    JSON.stringify(merged.relatedGames || []) !== JSON.stringify(mediaItem.relatedGames || []) ||
    JSON.stringify(merged.similarGames || []) !== JSON.stringify(mediaItem.similarGames || []) ||
    JSON.stringify(merged.storeLinks || []) !== JSON.stringify(mediaItem.storeLinks || []) ||
    JSON.stringify(merged.trailers || []) !== JSON.stringify(mediaItem.trailers || []) ||
    JSON.stringify(merged.platformReleaseDates || []) !== JSON.stringify(mediaItem.platformReleaseDates || []) ||
    JSON.stringify(merged.multiplayerInfo || null) !== JSON.stringify(mediaItem.multiplayerInfo || null) ||
    !arraysEqual(merged.genres, mediaItem.genres) ||
    !arraysEqual(merged.platforms, mediaItem.platforms) ||
    !arraysEqual(merged.developers, mediaItem.developers) ||
    !arraysEqual(merged.publishers, mediaItem.publishers) ||
    !arraysEqual(merged.gameModes, mediaItem.gameModes) ||
    !arraysEqual(merged.playerPerspectives, mediaItem.playerPerspectives) ||
    !arraysEqual(merged.themes, mediaItem.themes) ||
    !arraysEqual(merged.gameEngines, mediaItem.gameEngines) ||
    !arraysEqual(merged.screenshots, mediaItem.screenshots) ||
    !arraysEqual(merged.artworks, mediaItem.artworks);

  if (hasUpdates) {
    const saved = await saveMediaItem(merged, []);
    return { hasUpdates: true, updatedItem: saved };
  }

  await touchMediaSyncedAt(mediaItem.id);
  return { hasUpdates: false, updatedItem: merged };
}

/**
 * Retrieve TMDB API key from IndexedDB or Vite env.
 */
export async function getTmdbApiKey(): Promise<string> {
  const savedKey = await getSetting<string>('tmdb_api_key');
  return savedKey || import.meta.env?.VITE_TMDB_API_KEY || '';
}

/**
 * Search movies, TV shows, and books.
 * Intelligently queries TMDB + Open Library (default) / Google Books or TVMaze + iTunes + Open Library / Google Books.
 */
export interface SearchMediaOptions {
  typeFilter?: 'all' | 'movie' | 'tv' | 'book' | 'audiobook' | 'game';
  bookProvider?: BookSearchProvider;
  audiobookProvider?: AudiobookSearchProvider;
  gameProvider?: GameSearchProvider;
  includeGames?: boolean;
  onPartialResults?: (results: MediaSearchResult[]) => void;
  onFallbackNotice?: (notice: FallbackNotice) => void;
}

export async function searchMedia(
  query?: string | null,
  options: SearchMediaOptions = {}
): Promise<MediaSearchResult[]> {
  if (!query || query.trim().length === 0) return [];
  const trimmed = query.trim();
  const typeFilter = options.typeFilter || 'all';
  const bookProvider = options.bookProvider || 'openlibrary';
  const audiobookProvider = options.audiobookProvider || 'itunes';
  const apiKey = await getTmdbApiKey();

  // If user explicitly chose 'game', query selected game provider (IGDB via Worker, or free PC-only CheapShark)
  if (typeFilter === 'game') {
    if (options.gameProvider === 'cheapshark') {
      return await searchCheapSharkGames(trimmed);
    }
    return await searchIGDBGames(trimmed);
  }

  // If user explicitly chose 'audiobook', query selected audiobook provider (Apple Books/iTunes or Open Library)
  if (typeFilter === 'audiobook') {
    if (audiobookProvider === 'openlibrary') {
      return await searchOpenLibraryAudiobooks(trimmed, 7000);
    }
    return await searchITunesAudiobooks(trimmed, 7000, options.onFallbackNotice);
  }

  // If user explicitly chose 'book', query selected book provider (Open Library, Google Books, Apple Books, or Audiobooks)
  if (typeFilter === 'book') {
    if (bookProvider === 'audiobooks') {
      return await searchITunesAudiobooks(trimmed, 7000, options.onFallbackNotice);
    }
    if (bookProvider === 'applebooks') {
      return await searchAppleBooksEbooks(trimmed, 7000);
    }
    if (bookProvider === 'googlebooks') {
      return await searchGoogleBooks(trimmed, 7000, options.onFallbackNotice);
    }
    return await searchOpenLibraryBooks(trimmed, 7000);
  }

  // If user chose 'tv' or 'movie', query video providers exclusively
  if (typeFilter === 'tv') {
    if (apiKey) {
      try {
        const results = await searchTMDB(trimmed, apiKey);
        return results.filter(r => r.type === 'tv');
      } catch (err) {
        console.warn('TMDB TV search failed, falling back to TVMaze:', err);
      }
    }
    return await searchTVMaze(trimmed);
  }

  if (typeFilter === 'movie') {
    if (apiKey) {
      try {
        const results = await searchTMDB(trimmed, apiKey);
        return results.filter(r => r.type === 'movie');
      } catch (err) {
        console.warn('TMDB Movie search failed, falling back to iTunes:', err);
      }
    }
    return await searchITunesMovies(trimmed);
  }

  // Type filter is 'all': stream results!
  const videoSearchPromise = (async (): Promise<MediaSearchResult[]> => {
    if (apiKey) {
      try {
        return await searchTMDB(trimmed, apiKey);
      } catch (err) {
        console.warn('TMDB search failed, falling back to free providers:', err);
      }
    }
    const [tvResults, movieResults] = await Promise.allSettled([
      searchTVMaze(trimmed),
      searchITunesMovies(trimmed)
    ]);
    const tv = tvResults.status === 'fulfilled' ? tvResults.value : [];
    const movies = movieResults.status === 'fulfilled' ? movieResults.value : [];
    return [...tv, ...movies];
  })();

  const bookSearchPromise = (
    bookProvider === 'applebooks'
      ? searchAppleBooksEbooks(trimmed, 7000)
      : bookProvider === 'googlebooks'
        ? searchGoogleBooks(trimmed, 7000)
        : searchOpenLibraryBooks(trimmed, 7000)
  ).catch(() => []);

  const gameSearchPromise: Promise<MediaSearchResult[]> = (async () => {
    if (options.includeGames !== true) return [];
    if (options.gameProvider === 'cheapshark') {
      return await searchCheapSharkGames(trimmed).catch(() => []);
    }
    const igdbConfig = await getIgdbProxyConfig();
    if (igdbConfig.proxyUrl) {
      return await searchIGDBGames(trimmed).catch(() => []);
    }
    return await searchCheapSharkGames(trimmed).catch(() => []);
  })();

  // Dispatch video results as soon as available if streaming callback provided
  if (options.onPartialResults) {
    videoSearchPromise.then(videoResults => {
      if (options.onPartialResults && videoResults.length > 0) {
        options.onPartialResults(videoResults);
      }
    });
  }

  const [videoResults, bookResults, gameResults] = await Promise.all([
    videoSearchPromise,
    bookSearchPromise,
    gameSearchPromise
  ]);

  return [...videoResults, ...bookResults, ...gameResults];
}

/**
 * Search TMDB (Movies and TV Shows)
 */
async function searchTMDB(query: string, apiKey: string): Promise<MediaSearchResult[]> {
  if (/^tt\d+$/i.test(query.trim())) {
    const imdbId = query.trim().toLowerCase();
    const findUrl = `${TMDB_BASE_URL}/find/${encodeURIComponent(imdbId)}?api_key=${encodeURIComponent(apiKey)}&external_source=imdb_id`;
    const findRes = await fetch(findUrl);
    if (findRes.ok) {
      const findData = await findRes.json();
      const combined = [
        ...(findData.movie_results || []).map((m: TMDBMovie) => ({ ...m, media_type: 'movie' as const })),
        ...(findData.tv_results || []).map((t: TMDBTV) => ({ ...t, media_type: 'tv' as const }))
      ];
      if (combined.length > 0) {
        return combined.map((item): MediaSearchResult => {
          const isTv = item.media_type === 'tv';
          const title = isTv ? (item as TMDBTV).name : (item as TMDBMovie).title;
          const releaseDate = isTv ? (item as TMDBTV).first_air_date : (item as TMDBMovie).release_date;
          const year = releaseDate ? new Date(releaseDate).getFullYear() : 'N/A';
          const posterUrl = item.poster_path ? `${TMDB_IMAGE_BASE}/w500${item.poster_path}` : null;
          const backdropUrl = item.backdrop_path ? `${TMDB_IMAGE_BASE}/original${item.backdrop_path}` : null;
          return {
            externalId: item.id,
            tmdbId: item.id,
            imdbId,
            source: 'tmdb',
            type: isTv ? 'tv' : 'movie',
            title: title || 'Untitled',
            year,
            releaseDate: releaseDate || '',
            overview: item.overview || '',
            rating: null,
            communityRating: item.vote_average ? Number(item.vote_average.toFixed(1)) : null,
            communityRatingCount: item.vote_count || null,
            posterUrl,
            backdropUrl,
            popularity: item.popularity || 0
          };
        });
      }
    }
  }
  const url = `${TMDB_BASE_URL}/search/multi?api_key=${encodeURIComponent(apiKey)}&query=${encodeURIComponent(query)}&include_adult=false`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`TMDB error: ${res.statusText}`);
  }
  const data: TMDBMultiSearchResult = await res.json();

  return (data.results || [])
    .filter((item): item is (TMDBMovie | TMDBTV) & { media_type: 'movie' | 'tv' } => item.media_type === 'tv' || item.media_type === 'movie')
    .map((item): MediaSearchResult => {
      const isTv = item.media_type === 'tv';
      const title = isTv ? (item as TMDBTV).name : (item as TMDBMovie).title;
      const releaseDate = isTv ? (item as TMDBTV).first_air_date : (item as TMDBMovie).release_date;
      const year = releaseDate ? new Date(releaseDate).getFullYear() : 'N/A';
      const posterUrl = item.poster_path ? `${TMDB_IMAGE_BASE}/w500${item.poster_path}` : null;
      const backdropUrl = item.backdrop_path ? `${TMDB_IMAGE_BASE}/original${item.backdrop_path}` : null;

      return {
        externalId: item.id,
        tmdbId: item.id,
        source: 'tmdb',
        type: isTv ? 'tv' : 'movie',
        title: title || 'Untitled',
        year,
        releaseDate: releaseDate || '',
        overview: item.overview || '',
        rating: null,
        communityRating: item.vote_average ? Number(item.vote_average.toFixed(1)) : null,
        communityRatingCount: item.vote_count || null,
        posterUrl,
        backdropUrl,
        popularity: item.popularity || 0
      };
    })
    .sort((a, b) => (b.popularity || 0) - (a.popularity || 0));
}

/**
 * Search TVMaze (TV shows), iTunes (Movies), and Open Library (Books) with zero API keys required
 */
async function searchFreeProviders(query: string): Promise<MediaSearchResult[]> {
  const [tvResults, movieResults, bookResults] = await Promise.allSettled([
    searchTVMaze(query),
    searchITunesMovies(query),
    searchOpenLibraryBooks(query)
  ]);

  const tv = tvResults.status === 'fulfilled' ? tvResults.value : [];
  const movies = movieResults.status === 'fulfilled' ? movieResults.value : [];
  const books = bookResults.status === 'fulfilled' ? bookResults.value : [];

  return [...tv, ...movies, ...books];
}

/**
 * Free TV Show Search via TVMaze
 */
async function searchTVMaze(query: string): Promise<MediaSearchResult[]> {
  try {
    if (/^tt\d+$/i.test(query.trim())) {
      const lookupRes = await fetch(`${TVMAZE_BASE_URL}/lookup/shows?imdb=${encodeURIComponent(query.trim().toLowerCase())}`);
      if (lookupRes.ok) {
        const show: TVMazeShow = await lookupRes.json();
        if (show && show.id) {
          const year = show.premiered ? new Date(show.premiered).getFullYear() : 'N/A';
          const cleanOverview = show.summary ? show.summary.replace(/<[^>]*>?/gm, '') : '';
          return [{
            externalId: show.id,
            tvmazeId: show.id,
            source: 'tvmaze',
            type: 'tv',
            title: show.name,
            year,
            releaseDate: show.premiered || '',
            overview: cleanOverview,
            rating: null,
            communityRating: show.rating?.average ? Number(show.rating.average) : null,
            communityRatingCount: null,
            posterUrl: show.image?.medium || show.image?.original || null,
            backdropUrl: show.image?.original || null,
            genres: show.genres || [],
            status: show.status,
            imdbId: show.externals?.imdb || null,
            tmdbId: show.externals?.themoviedb || null,
            thetvdbId: show.externals?.thetvdb || null
          }];
        }
      }
    }
    const res = await fetch(`${TVMAZE_BASE_URL}/search/shows?q=${encodeURIComponent(query)}`);
    if (!res.ok) return [];
    const data: TVMazeSearchResultItem[] = await res.json();

    return data.map(({ show }): MediaSearchResult => {
      const year = show.premiered ? new Date(show.premiered).getFullYear() : 'N/A';
      // Strip HTML tags from TVMaze summary
      const cleanOverview = show.summary ? show.summary.replace(/<[^>]*>?/gm, '') : '';

      return {
        externalId: show.id,
        tvmazeId: show.id,
        source: 'tvmaze',
        type: 'tv',
        title: show.name,
        year,
        releaseDate: show.premiered || '',
        overview: cleanOverview,
        rating: null,
        communityRating: show.rating?.average ? Number(show.rating.average) : null,
        communityRatingCount: null,
        posterUrl: show.image?.medium || show.image?.original || null,
        backdropUrl: show.image?.original || null,
        genres: show.genres || [],
        status: show.status,
        imdbId: show.externals?.imdb || null,
        tmdbId: show.externals?.themoviedb || null,
        thetvdbId: show.externals?.thetvdb || null
      };
    });
  } catch (err) {
    console.error('TVMaze search error:', err);
    return [];
  }
}

/**
 * Browser JSONP loader for Apple iTunes API.
 * Bypasses CORS and opaque-origin restrictions when running locally via file:/// or restricted origins.
 */
function fetchITunesJsonp<T>(url: string, timeoutMs: number = 6000): Promise<T> {
  return new Promise((resolve, reject) => {
    if (typeof document === 'undefined') {
      return reject(new Error('JSONP only supported in browser environment'));
    }
    const callbackName = `__itunes_cb_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const script = document.createElement('script');
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('iTunes JSONP timed out'));
    }, timeoutMs);

    const cleanup = () => {
      clearTimeout(timer);
      if (script.parentNode) script.parentNode.removeChild(script);
      delete (window as any)[callbackName];
    };

    (window as any)[callbackName] = (data: T) => {
      cleanup();
      resolve(data);
    };

    script.onerror = () => {
      cleanup();
      reject(new Error('iTunes JSONP script load failed'));
    };

    const separator = url.includes('?') ? '&' : '?';
    script.src = `${url}${separator}callback=${callbackName}`;
    document.body.appendChild(script);
  });
}

/**
 * Free Movie Search via iTunes API (Fallback when no TMDB key is provided)
 */
async function searchITunesMovies(query: string): Promise<MediaSearchResult[]> {
  try {
    const movieUrl = `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=movie&entity=movie&limit=8`;
    let data: ITunesSearchResponse | null = null;
    try {
      const res = await fetch(movieUrl);
      if (res.ok) data = await res.json();
    } catch {
      // Fallback to JSONP if fetch blocked locally
      data = await fetchITunesJsonp<ITunesSearchResponse>(movieUrl, 5000);
    }
    if (!data) return [];

    return (data.results || []).map((movie: ITunesResult): MediaSearchResult => {
      const year = movie.releaseDate ? new Date(movie.releaseDate).getFullYear() : 'N/A';
      // Upgrade iTunes 100x100 artwork to higher resolution (600x600)
      const posterUrl = movie.artworkUrl100
        ? movie.artworkUrl100.replace('100x100bb.jpg', '600x600bb.jpg')
        : null;

      const runtime = movie.trackTimeMillis ? Math.round(movie.trackTimeMillis / 60000) : null;
      const certification = movie.contentAdvisoryRating ? movie.contentAdvisoryRating.trim() : null;

      return {
        externalId: movie.trackId,
        source: 'itunes',
        type: 'movie',
        title: movie.trackName,
        year,
        releaseDate: movie.releaseDate ? movie.releaseDate.split('T')[0] : '',
        overview: movie.longDescription || movie.shortDescription || '',
        rating: null,
        posterUrl,
        backdropUrl: posterUrl,
        genres: movie.primaryGenreName ? [movie.primaryGenreName] : [],
        runtime,
        certification
      };
    });
  } catch (err) {
    console.error('iTunes movie search error:', err);
    return [];
  }
}

/**
 * Free Audiobook Search via Apple iTunes Search API (zero keys required) (Issue #38)
 */
export async function searchITunesAudiobooks(
  query: string,
  timeoutMs: number = 7000,
  onFallbackNotice?: (notice: FallbackNotice) => void
): Promise<MediaSearchResult[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const fetchItunesData = async (reqUrl: string): Promise<any> => {
    try {
      const res = await fetch(reqUrl, { signal: controller.signal });
      if (res.ok) {
        return await res.json();
      }
    } catch (fetchErr) {
      // If standard fetch failed (e.g. file:/// protocol in local browser or CORS block), attempt JSONP
      try {
        return await fetchITunesJsonp<any>(reqUrl, 5000);
      } catch {
        throw fetchErr;
      }
    }
    return null;
  };

  try {
    // 1. Try US catalog first (broadest global audiobook licensing coverage)
    let data = await fetchItunesData(
      `https://itunes.apple.com/search?media=audiobook&entity=audiobook&country=US&limit=25&term=${encodeURIComponent(query)}`
    );
    let items = Array.isArray(data?.results) ? data.results : [];

    // 2. If US catalog returned 0 results, query local storefront (e.g. Australia, UK)
    if (items.length === 0) {
      try {
        const localData = await fetchItunesData(
          `https://itunes.apple.com/search?media=audiobook&entity=audiobook&limit=25&term=${encodeURIComponent(query)}`
        );
        if (Array.isArray(localData?.results) && localData.results.length > 0) {
          items = localData.results;
        }
      } catch {
        // proceed
      }
    }
    clearTimeout(timer);

    if (items.length === 0) {
      console.warn('iTunes audiobooks returned 0 results, falling back to Open Library audiobooks');
      onFallbackNotice?.({
        provider: 'itunes',
        reason: 'iTunes returned 0 results in your region',
        fallbackTo: 'Open Library'
      });
      return await searchOpenLibraryAudiobooks(query, timeoutMs);
    }

    return items.map((item: any): MediaSearchResult => {
      const year = item.releaseDate ? new Date(item.releaseDate).getFullYear() : 'N/A';
      // Upgrade artwork to high-resolution (600x600)
      const posterUrl = item.artworkUrl100
        ? item.artworkUrl100.replace('100x100bb', '600x600bb')
        : (item.artworkUrl60 || null);

      // Clean HTML tags from iTunes description
      const rawDesc = item.description || '';
      const cleanDesc = rawDesc.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').trim();

      // Extract narrator if present in description
      const narrator = extractNarrator(cleanDesc) || extractNarrator(rawDesc);

      return {
        externalId: `itunes_audio_${item.collectionId || item.trackId}`,
        source: 'itunes',
        type: 'book',
        title: item.collectionName || item.trackName || 'Untitled Audiobook',
        year,
        releaseDate: item.releaseDate ? item.releaseDate.split('T')[0] : '',
        overview: cleanDesc || (narrator ? `Narrated by ${narrator}` : `Audiobook by ${item.artistName || 'Unknown'}`),
        rating: null,
        posterUrl,
        backdropUrl: posterUrl,
        author: item.artistName || undefined,
        narrator,
        bookFormat: 'Audiobook',
        audioPreviewUrl: item.previewUrl || undefined,
        genres: item.primaryGenreName ? [item.primaryGenreName] : ['Audiobook'],
        totalPages: 0,
        totalDurationSeconds: item.trackTimeMillis ? Math.round(item.trackTimeMillis / 1000) : undefined
      };
    });
  } catch (err) {
    clearTimeout(timer);
    console.warn('iTunes audiobook search failed, falling back to Open Library audiobooks:', err);
    onFallbackNotice?.({
      provider: 'itunes',
      reason: 'iTunes connection failed or is restricted on this network',
      fallbackTo: 'Open Library'
    });
    return await searchOpenLibraryAudiobooks(query, timeoutMs);
  }
}

/**
 * Free eBook Search via Apple Books / iTunes Search API (zero keys required) (Issue #45)
 */
export async function searchAppleBooksEbooks(
  query: string,
  timeoutMs: number = 7000
): Promise<MediaSearchResult[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const fetchItunesData = async (reqUrl: string): Promise<any> => {
    try {
      const res = await fetch(reqUrl, { signal: controller.signal });
      if (res.ok) {
        return await res.json();
      }
    } catch (fetchErr) {
      // If standard fetch failed (e.g. file:/// protocol in local browser or CORS block), attempt JSONP
      try {
        return await fetchITunesJsonp<any>(reqUrl, 5000);
      } catch {
        throw fetchErr;
      }
    }
    return null;
  };

  try {
    // 1. Query US store first for broadest eBook catalog
    let data = await fetchItunesData(
      `https://itunes.apple.com/search?media=ebook&entity=ebook&country=US&limit=25&term=${encodeURIComponent(query)}`
    );
    let items = Array.isArray(data?.results) ? data.results : [];

    // 2. If US catalog returned 0 results, query local storefront (e.g. Australia, UK)
    if (items.length === 0) {
      try {
        const localData = await fetchItunesData(
          `https://itunes.apple.com/search?media=ebook&entity=ebook&limit=25&term=${encodeURIComponent(query)}`
        );
        if (Array.isArray(localData?.results) && localData.results.length > 0) {
          items = localData.results;
        }
      } catch {
        // proceed
      }
    }
    clearTimeout(timer);

    return items.map((item: any): MediaSearchResult => {
      const year = item.releaseDate ? new Date(item.releaseDate).getFullYear() : 'N/A';
      // Upgrade artwork to high-resolution (600x600)
      const posterUrl = item.artworkUrl100
        ? item.artworkUrl100.replace('100x100bb', '600x600bb')
        : (item.artworkUrl60 || null);

      const rawDesc = item.description || '';
      const cleanDesc = rawDesc.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').trim();

      // Extract potential ISBN from artwork URL or description
      let isbn: string | undefined;
      const urlIsbnMatch = item.artworkUrl100?.match(/(\d{10}|\d{13})\.[a-z]+(\.jpg)?/i);
      if (urlIsbnMatch) {
        isbn = urlIsbnMatch[1];
      } else {
        const descIsbnMatch = cleanDesc.match(/ISBN(?:-1[03])?:?\s*([0-9X-]{10,17})/i);
        if (descIsbnMatch) {
          isbn = descIsbnMatch[1].replace(/[^0-9X]/gi, '');
        }
      }

      const communityRating = typeof item.averageUserRating === 'number'
        ? Math.round(item.averageUserRating * 2 * 10) / 10
        : null;
      const communityRatingCount = typeof item.userRatingCount === 'number' ? item.userRatingCount : null;

      const genres = Array.isArray(item.genres) && item.genres.length > 0
        ? item.genres.filter((g: string) => g !== 'Books')
        : (item.primaryGenreName ? [item.primaryGenreName] : ['E-book']);

      return {
        externalId: `itunes_ebook_${item.trackId}`,
        source: 'itunes',
        type: 'book',
        title: item.trackName || 'Untitled eBook',
        year,
        releaseDate: item.releaseDate ? item.releaseDate.split('T')[0] : '',
        overview: cleanDesc || `Digital eBook by ${item.artistName || 'Unknown'}`,
        rating: null,
        communityRating,
        communityRatingCount,
        posterUrl,
        backdropUrl: posterUrl,
        author: item.artistName || undefined,
        bookFormat: 'E-book',
        genres: genres.length > 0 ? genres : ['E-book'],
        totalPages: 0,
        isbn
      };
    });
  } catch (err) {
    clearTimeout(timer);
    console.warn('Apple Books eBook search failed:', err);
    return [];
  }
}

/**
 * Free Audiobook Search via Open Library API (zero keys required)
 * Strictly searches and filters for works that have verified audio editions (Audio CD, Audio Cassette, Audiobook).
 */
export async function searchOpenLibraryAudiobooks(query: string, timeoutMs: number = 7000): Promise<MediaSearchResult[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const fields = 'key,title,author_name,first_publish_year,format,number_of_pages_median,cover_i,isbn,publisher,subject,first_sentence,ratings_average,ratings_count,edition_count';
    const res = await fetch(`${OPENLIBRARY_BASE_URL}/search.json?q=${encodeURIComponent(query)}&limit=35&fields=${fields}`, {
      signal: controller.signal
    });
    clearTimeout(timer);
    if (!res.ok) return [];
    const data: OpenLibrarySearchResponse = await res.json();

    const isAudioDoc = (doc: any): boolean => {
      const hasAudioFormat = Array.isArray(doc.format) && doc.format.some((f: string) =>
        /audio|cd|cassette|sound|spoken|mp3|player/i.test(f)
      );
      const hasAudioTitle = /audio\s*(book|cd|cassette)|unabridged|abridged/i.test(doc.title || '');
      const hasAudioSubject = Array.isArray(doc.subject) && doc.subject.some((s: string) =>
        /audiobook|audio\s*book|sound\s*recording/i.test(s)
      );
      return Boolean(hasAudioFormat || hasAudioTitle || hasAudioSubject);
    };

    const queryNorm = query.trim().toLowerCase();
    const queryTokens = queryNorm.split(/\s+/).filter(w => w.length > 1);

    const audioDocs = (data.docs || []).filter((doc: any) => {
      if (!isAudioDoc(doc)) return false;
      const titleLower = (doc.title || '').toLowerCase();
      const authorLower = Array.isArray(doc.author_name) ? doc.author_name.join(' ').toLowerCase() : '';
      if (titleLower.includes(queryNorm) || authorLower.includes(queryNorm)) return true;
      if (queryTokens.length > 0 && queryTokens.some(tok => titleLower.includes(tok) || authorLower.includes(tok))) return true;
      return false;
    });

    return audioDocs.map((doc: any): MediaSearchResult => {
      const author = Array.isArray(doc.author_name) && doc.author_name.length > 0
        ? doc.author_name.join(', ')
        : 'Unknown Author';
      const year = doc.first_publish_year ? String(doc.first_publish_year) : 'N/A';
      const posterUrl = doc.cover_i
        ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-M.jpg`
        : null;
      const totalPages = doc.number_of_pages_median || 0;
      const isbn = Array.isArray(doc.isbn) && doc.isbn.length > 0 ? doc.isbn[0] : undefined;
      const publisher = Array.isArray(doc.publisher) && doc.publisher.length > 0 ? doc.publisher[0] : undefined;

      let detectedFormat = 'Audiobook';
      if (Array.isArray(doc.format)) {
        if (doc.format.some((f: string) => /audio\s*cd|cd/i.test(f))) detectedFormat = 'Audio CD';
        else if (doc.format.some((f: string) => /cassette/i.test(f))) detectedFormat = 'Audio Cassette';
        else if (doc.format.some((f: string) => /mp3/i.test(f))) detectedFormat = 'MP3 CD';
      }

      const overview = `Audiobook (${detectedFormat}) by ${author}${totalPages ? ` • (Companion print: ${totalPages} pages)` : ''}${publisher ? ` • Published by ${publisher}` : ''}`;
      const communityRating = typeof doc.ratings_average === 'number'
        ? Math.round((doc.ratings_average * 2) * 10) / 10
        : null;
      const communityRatingCount = typeof doc.ratings_count === 'number' ? doc.ratings_count : null;
      const workId = doc.key.replace('/works/', '');

      return {
        externalId: workId,
        workId,
        editionCount: doc.edition_count || undefined,
        source: 'openlibrary',
        type: 'book',
        title: doc.title || 'Untitled Audiobook',
        year,
        releaseDate: doc.first_publish_year ? `${doc.first_publish_year}-01-01` : '',
        overview,
        rating: null,
        communityRating,
        communityRatingCount,
        posterUrl,
        backdropUrl: posterUrl,
        author,
        totalPages,
        isbn,
        publisher,
        bookFormat: detectedFormat,
        genres: Array.isArray(doc.subject) ? doc.subject.slice(0, 5) : ['Audiobook']
      };
    });
  } catch (err) {
    clearTimeout(timer);
    return [];
  }
}

/**
 * Free Book Search via Open Library API (zero keys required)
 */
export async function searchOpenLibraryBooks(query: string, timeoutMs: number = 7000): Promise<MediaSearchResult[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const fields = 'key,title,author_name,first_publish_year,number_of_pages_median,cover_i,isbn,publisher,subject,first_sentence,ratings_average,ratings_count,edition_count';
    const res = await fetch(`${OPENLIBRARY_BASE_URL}/search.json?q=${encodeURIComponent(query)}&limit=8&fields=${fields}`, {
      signal: controller.signal
    });
    clearTimeout(timer);
    if (!res.ok) return [];
    const data: OpenLibrarySearchResponse = await res.json();

    return (data.docs || []).map((doc): MediaSearchResult => {
      const author = Array.isArray(doc.author_name) && doc.author_name.length > 0
        ? doc.author_name.join(', ')
        : 'Unknown Author';
      const year = doc.first_publish_year ? String(doc.first_publish_year) : 'N/A';
      const posterUrl = doc.cover_i
        ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-M.jpg`
        : null;
      const totalPages = doc.number_of_pages_median || 0;
      const isbn = Array.isArray(doc.isbn) && doc.isbn.length > 0 ? doc.isbn[0] : undefined;
      const publisher = Array.isArray(doc.publisher) && doc.publisher.length > 0 ? doc.publisher[0] : undefined;
      const firstSentence = Array.isArray(doc.first_sentence)
        ? doc.first_sentence[0]
        : (typeof doc.first_sentence === 'string' ? doc.first_sentence : '');
      const overview = firstSentence
        ? `"${firstSentence}" — By ${author}`
        : `By ${author}${totalPages ? ` • ${totalPages} pages` : ''}${publisher ? ` • Published by ${publisher}` : ''}`;
      const communityRating = typeof doc.ratings_average === 'number'
        ? Math.round((doc.ratings_average * 2) * 10) / 10
        : null;
      const communityRatingCount = typeof doc.ratings_count === 'number' ? doc.ratings_count : null;
      const workId = doc.key.replace('/works/', '');

      return {
        externalId: workId,
        workId,
        editionCount: (doc as any).edition_count || undefined,
        source: 'openlibrary',
        type: 'book',
        title: doc.title || 'Untitled Book',
        year,
        releaseDate: doc.first_publish_year ? `${doc.first_publish_year}-01-01` : '',
        overview,
        rating: null,
        communityRating,
        communityRatingCount,
        posterUrl,
        backdropUrl: posterUrl,
        author,
        totalPages,
        isbn,
        publisher,
        genres: Array.isArray(doc.subject) ? doc.subject.slice(0, 5) : []
      };
    });
  } catch (err) {
    clearTimeout(timer);
    // Silent catch on abort or network error
    return [];
  }
}

/**
 * Strip HTML tags from a text blurb.
 */
function stripHtml(html?: string): string {
  if (!html) return '';
  return html.replace(/<[^>]*>?/gm, '').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').trim();
}

/**
 * Search books via Google Books API (Issue #27).
 * Fallback provider and alternative search option.
 */
export async function searchGoogleBooks(
  query: string,
  timeoutMs: number = 7000,
  onFallbackNotice?: (notice: FallbackNotice) => void
): Promise<MediaSearchResult[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const apiKey = await getSetting<string>('google_books_api_key', '');
    const keyParam = apiKey ? `&key=${encodeURIComponent(apiKey)}` : '';
    const res = await fetch(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(query)}&maxResults=12${keyParam}`, {
      signal: controller.signal
    });
    clearTimeout(timer);
    if (!res.ok) {
      const reason = res.status === 429 ? 'Daily quota limit reached (HTTP 429)' : `Google Books returned HTTP ${res.status}`;
      console.warn(`Google Books API returned status ${res.status}, falling back to Open Library`);
      onFallbackNotice?.({
        provider: 'googlebooks',
        reason,
        fallbackTo: 'Open Library'
      });
      return await searchOpenLibraryBooks(query, timeoutMs);
    }
    const data = await res.json();
    const items = Array.isArray(data?.items) ? data.items : [];

    return items.map((item: any): MediaSearchResult => {
      const vi = item.volumeInfo || {};
      const author = Array.isArray(vi.authors) && vi.authors.length > 0
        ? vi.authors.join(', ')
        : 'Unknown Author';
      const year = vi.publishedDate ? vi.publishedDate.slice(0, 4) : 'N/A';
      const totalPages = typeof vi.pageCount === 'number' ? vi.pageCount : 0;
      const rawCover = vi.imageLinks?.thumbnail || vi.imageLinks?.smallThumbnail || null;
      const posterUrl = rawCover ? String(rawCover).replace('http://', 'https://') : null;
      
      let isbn: string | undefined;
      if (Array.isArray(vi.industryIdentifiers)) {
        const isbn13 = vi.industryIdentifiers.find((i: any) => i.type === 'ISBN_13')?.identifier;
        const isbn10 = vi.industryIdentifiers.find((i: any) => i.type === 'ISBN_10')?.identifier;
        isbn = isbn13 || isbn10;
      }

      const description = stripHtml(vi.description);
      const overview = description || `By ${author}${totalPages ? ` • ${totalPages} pages` : ''}${vi.publisher ? ` • Published by ${vi.publisher}` : ''}`;
      
      const communityRating = typeof vi.averageRating === 'number'
        ? Math.round(vi.averageRating * 2 * 10) / 10
        : null;
      const communityRatingCount = typeof vi.ratingsCount === 'number' ? vi.ratingsCount : null;

      return {
        externalId: item.id || `gb_${Math.random().toString(36).slice(2, 9)}`,
        source: 'googlebooks',
        type: 'book',
        title: vi.title || 'Untitled Book',
        year,
        releaseDate: vi.publishedDate || '',
        overview,
        rating: null,
        communityRating,
        communityRatingCount,
        posterUrl,
        backdropUrl: posterUrl,
        author,
        totalPages,
        isbn,
        publisher: vi.publisher,
        genres: Array.isArray(vi.categories) ? vi.categories : []
      };
    });
  } catch (err) {
    clearTimeout(timer);
    console.warn('Google Books search failed, falling back to Open Library:', err);
    onFallbackNotice?.({
      provider: 'googlebooks',
      reason: 'Network connection or service unavailable',
      fallbackTo: 'Open Library'
    });
    return await searchOpenLibraryBooks(query, timeoutMs);
  }
}

/**
 * Fetch editions for an Open Library work (Issue #25).
 */
export async function fetchOpenLibraryEditions(
  workKeyOrId: string,
  limit: number = 30,
  timeoutMs: number = 8000
): Promise<BookEdition[]> {
  const cleanId = String(workKeyOrId).replace(/^\/works\//, '').replace(/^works\//, '');
  if (!cleanId) return [];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${OPENLIBRARY_BASE_URL}/works/${encodeURIComponent(cleanId)}/editions.json?limit=${limit}`, {
      signal: controller.signal
    });
    clearTimeout(timer);
    if (!res.ok) return [];
    const data = await res.json();
    const entries = Array.isArray(data?.entries) ? data.entries : [];

    const editions: BookEdition[] = entries.map((entry: any): BookEdition => {
      const id = entry.key ? String(entry.key).replace('/books/', '') : '';
      const coverId = Array.isArray(entry.covers) && entry.covers.length > 0 && entry.covers[0] > 0
        ? entry.covers[0]
        : null;
      const coverUrl = coverId ? `https://covers.openlibrary.org/b/id/${coverId}-M.jpg` : null;
      const publishers = Array.isArray(entry.publishers) ? entry.publishers : [];
      const isbn10 = Array.isArray(entry.isbn_10) && entry.isbn_10.length > 0 ? String(entry.isbn_10[0]) : undefined;
      const isbn13 = Array.isArray(entry.isbn_13) && entry.isbn_13.length > 0 ? String(entry.isbn_13[0]) : undefined;
      const isbn = isbn13 || isbn10;
      const rawFormat = entry.physical_format || '';
      const isAudio = /audio|cd|cassette|spoken/i.test(rawFormat) ||
                      /audiobook/i.test(entry.title || '') ||
                      /listening length/i.test(String(entry.notes || ''));
      const physicalFormat = entry.physical_format || (isAudio ? 'Audiobook' : (entry.number_of_pages ? 'Print' : 'Edition'));

      let narrator: string | undefined;
      if (Array.isArray(entry.contributors)) {
        const narratorContributor = entry.contributors.find((c: any) =>
          /narrat|reader/i.test(String(c?.role || ''))
        );
        if (narratorContributor?.name) narrator = String(narratorContributor.name).trim();
      }

      let totalDurationSeconds: number | undefined;
      const notesStr = typeof entry.notes === 'string' ? entry.notes : (entry.notes?.value || '');
      const paginationStr = typeof entry.pagination === 'string' ? entry.pagination : '';
      if (notesStr || paginationStr) {
        const dur = parseAudioDuration(notesStr) || parseAudioDuration(paginationStr);
        if (dur > 0) totalDurationSeconds = dur;
      }
      if (!narrator && (notesStr || entry.description)) {
        narrator = extractNarrator(notesStr) || extractNarrator(typeof entry.description === 'string' ? entry.description : entry.description?.value);
      }

      let year = '';
      if (entry.publish_date) {
        const yearMatch = String(entry.publish_date).match(/\b(19\d\d|20\d\d)\b/);
        if (yearMatch) year = yearMatch[1];
      }

      return {
        id,
        key: entry.key || `/books/${id}`,
        title: entry.title || 'Untitled Edition',
        publishers,
        publishDate: entry.publish_date,
        year,
        totalPages: typeof entry.number_of_pages === 'number' ? entry.number_of_pages : undefined,
        totalDurationSeconds,
        narrator,
        isbn10,
        isbn13,
        isbn,
        physicalFormat,
        coverUrl,
        language: Array.isArray(entry.languages) && entry.languages[0]?.key
          ? String(entry.languages[0].key).replace('/languages/', '')
          : undefined
      };
    });

    // Sort to prioritize editions that have both covers and known page counts or audio duration
    return editions.sort((a, b) => {
      const scoreA = (a.coverUrl ? 2 : 0) + (a.totalPages || a.totalDurationSeconds ? 1 : 0);
      const scoreB = (b.coverUrl ? 2 : 0) + (b.totalPages || b.totalDurationSeconds ? 1 : 0);
      return scoreB - scoreA;
    });
  } catch {
    clearTimeout(timer);
    return [];
  }
}

/**
 * Directly lookup a specific book edition by ISBN (10 or 13 digits) or Open Library edition ID (Issue #25).
 * Queries Open Library ISBN endpoint first, then falls back to Google Books.
 */
export async function fetchBookEditionByIsbn(
  isbnOrIdRaw: string,
  timeoutMs: number = 7000
): Promise<BookEdition | null> {
  const query = isbnOrIdRaw.trim();
  if (!query) return null;

  const cleanIsbn = query.replace(/[^0-9X]/gi, '').toUpperCase();
  const isEditionKey = /^OL\d+M$/i.test(query) || /^\/books\/OL\d+M$/i.test(query);
  const isValidIsbn = cleanIsbn.length === 10 || cleanIsbn.length === 13;

  if (!isValidIsbn && !isEditionKey) {
    return null;
  }

  // 1. Try Open Library endpoint (either /books/{id}.json or /isbn/{isbn}.json)
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const url = isEditionKey
      ? `${OPENLIBRARY_BASE_URL}/books/${encodeURIComponent(query.replace('/books/', ''))}.json`
      : `${OPENLIBRARY_BASE_URL}/isbn/${encodeURIComponent(cleanIsbn)}.json`;

    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);

    if (res.ok) {
      const entry = await res.json();
      const id = entry.key ? String(entry.key).replace('/books/', '') : (isEditionKey ? query.replace('/books/', '') : `isbn_${cleanIsbn}`);
      const coverId = Array.isArray(entry.covers) && entry.covers.length > 0 && entry.covers[0] > 0
        ? entry.covers[0]
        : null;
      const coverUrl = coverId
        ? `https://covers.openlibrary.org/b/id/${coverId}-M.jpg`
        : (isValidIsbn ? `https://covers.openlibrary.org/b/isbn/${cleanIsbn}-M.jpg` : null);
      const publishers = Array.isArray(entry.publishers) ? entry.publishers : [];
      const isbn10 = Array.isArray(entry.isbn_10) && entry.isbn_10.length > 0
        ? String(entry.isbn_10[0])
        : (cleanIsbn.length === 10 ? cleanIsbn : undefined);
      const isbn13 = Array.isArray(entry.isbn_13) && entry.isbn_13.length > 0
        ? String(entry.isbn_13[0])
        : (cleanIsbn.length === 13 ? cleanIsbn : undefined);
      const isbn = isbn13 || isbn10 || (isValidIsbn ? cleanIsbn : undefined);
      const rawFormat = entry.physical_format || '';
      const isAudio = /audio|cd|cassette|spoken/i.test(rawFormat) ||
                      /audiobook/i.test(entry.title || '') ||
                      /listening length/i.test(String(entry.notes || ''));
      const physicalFormat = entry.physical_format || (isAudio ? 'Audiobook' : (entry.number_of_pages ? 'Print' : 'Edition'));

      let narrator: string | undefined;
      if (Array.isArray(entry.contributors)) {
        const narratorContributor = entry.contributors.find((c: any) =>
          /narrat|reader/i.test(String(c?.role || ''))
        );
        if (narratorContributor?.name) narrator = String(narratorContributor.name).trim();
      }

      let totalDurationSeconds: number | undefined;
      const notesStr = typeof entry.notes === 'string' ? entry.notes : (entry.notes?.value || '');
      const paginationStr = typeof entry.pagination === 'string' ? entry.pagination : '';
      if (notesStr || paginationStr) {
        const dur = parseAudioDuration(notesStr) || parseAudioDuration(paginationStr);
        if (dur > 0) totalDurationSeconds = dur;
      }
      if (!narrator && (notesStr || entry.description)) {
        narrator = extractNarrator(notesStr) || extractNarrator(typeof entry.description === 'string' ? entry.description : entry.description?.value);
      }

      let year = '';
      if (entry.publish_date) {
        const yearMatch = String(entry.publish_date).match(/\b(19\d\d|20\d\d)\b/);
        if (yearMatch) year = yearMatch[1];
      }

      return {
        id,
        key: entry.key || `/books/${id}`,
        title: entry.title || 'Untitled Edition',
        publishers,
        publishDate: entry.publish_date,
        year,
        totalPages: typeof entry.number_of_pages === 'number' ? entry.number_of_pages : undefined,
        totalDurationSeconds,
        narrator,
        isbn10,
        isbn13,
        isbn,
        physicalFormat,
        coverUrl,
        language: Array.isArray(entry.languages) && entry.languages[0]?.key
          ? String(entry.languages[0].key).replace('/languages/', '')
          : undefined
      };
    }
  } catch {
    clearTimeout(timer);
  }

  // 2. Fallback to Google Books for ISBN lookup
  if (isValidIsbn) {
    try {
      const apiKey = await getSetting<string>('google_books_api_key', '');
      const keyParam = apiKey ? `&key=${encodeURIComponent(apiKey)}` : '';
      const gbController = new AbortController();
      const gbTimer = setTimeout(() => gbController.abort(), timeoutMs);

      const res = await fetch(`https://www.googleapis.com/books/v1/volumes?q=isbn:${encodeURIComponent(cleanIsbn)}${keyParam}`, {
        signal: gbController.signal
      });
      clearTimeout(gbTimer);

      if (res.ok) {
        const data = await res.json();
        const item = data?.items?.[0];
        const volume = item?.volumeInfo;
        if (volume) {
          const id = item.id || `gb_${cleanIsbn}`;
          const publishers = volume.publisher ? [volume.publisher] : [];
          let year = '';
          if (volume.publishedDate) {
            const yearMatch = String(volume.publishedDate).match(/\b(19\d\d|20\d\d)\b/);
            if (yearMatch) year = yearMatch[1];
          }
          let coverUrl: string | null = null;
          if (volume.imageLinks?.thumbnail) {
            coverUrl = volume.imageLinks.thumbnail.replace('http://', 'https://');
          }

          return {
            id,
            key: `/books/${id}`,
            title: volume.title || 'Untitled Edition',
            publishers,
            publishDate: volume.publishedDate,
            year,
            totalPages: typeof volume.pageCount === 'number' ? volume.pageCount : undefined,
            isbn: cleanIsbn,
            isbn10: cleanIsbn.length === 10 ? cleanIsbn : undefined,
            isbn13: cleanIsbn.length === 13 ? cleanIsbn : undefined,
            physicalFormat: volume.printType === 'BOOK' ? 'Print' : volume.printType,
            coverUrl
          };
        }
      }
    } catch {
      // ignore
    }
  }

  return null;
}

/**
 * Enrich book synopsis and categories via Google Books or Open Library Works API (Issue #25).
 */
export async function enrichBookSynopsis(params: {
  isbn?: string;
  title?: string;
  author?: string;
  workId?: string;
}): Promise<{
  overview?: string;
  genres?: string[];
  communityRating?: number | null;
  communityRatingCount?: number | null;
} | null> {
  const { isbn, title, author, workId } = params;

  // 1. Try Google Books by ISBN or title + author
  try {
    const apiKey = await getSetting<string>('google_books_api_key', '');
    const keyParam = apiKey ? `&key=${encodeURIComponent(apiKey)}` : '';
    let url = '';
    if (isbn && isbn.trim()) {
      url = `https://www.googleapis.com/books/v1/volumes?q=isbn:${encodeURIComponent(isbn.trim())}${keyParam}`;
    } else if (title && title.trim()) {
      url = `https://www.googleapis.com/books/v1/volumes?q=intitle:${encodeURIComponent(title.trim())}${author ? `+inauthor:${encodeURIComponent(author.trim())}` : ''}${keyParam}`;
    }

    if (url) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);

      if (res.ok) {
        const data = await res.json();
        const firstItem = data?.items?.[0]?.volumeInfo;
        if (firstItem) {
          const description = stripHtml(firstItem.description);
          const genres = Array.isArray(firstItem.categories) ? firstItem.categories : [];
          const communityRating = typeof firstItem.averageRating === 'number'
            ? Math.round(firstItem.averageRating * 2 * 10) / 10
            : null;
          const communityRatingCount = typeof firstItem.ratingsCount === 'number' ? firstItem.ratingsCount : null;

          if (description || genres.length > 0) {
            return {
              overview: description || undefined,
              genres: genres.length > 0 ? genres : undefined,
              communityRating,
              communityRatingCount
            };
          }
        }
      }
    }
  } catch {
    // ignore Google Books failure and try Open Library work
  }

  // 2. Fallback to Open Library Work details if workId exists
  if (workId) {
    try {
      const cleanWorkId = String(workId).replace(/^\/works\//, '').replace(/^works\//, '');
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(`${OPENLIBRARY_BASE_URL}/works/${encodeURIComponent(cleanWorkId)}.json`, {
        signal: controller.signal
      });
      clearTimeout(timer);

      if (res.ok) {
        const data = await res.json();
        let description = '';
        if (typeof data.description === 'string') {
          description = data.description;
        } else if (data.description && typeof data.description.value === 'string') {
          description = data.description.value;
        }

        const genres = Array.isArray(data.subjects) ? data.subjects.slice(0, 5) : [];
        if (description || genres.length > 0) {
          return {
            overview: description ? stripHtml(description) : undefined,
            genres: genres.length > 0 ? genres : undefined
          };
        }
      }
    } catch {
      // ignore
    }
  }

  return null;
}

/**
 * Verify that a provider response (from TMDB or TVMaze) actually represents the expected media item
 * and is not an unrelated show returned due to a cross-provider numeric ID collision.
 */
export function isMatchingShowIdentity(
  expectedItem: Partial<MediaItem>,
  returnedName?: string | null,
  returnedImdbId?: string | null
): boolean {
  if (!expectedItem) return true;

  // 1. If both have an IMDb ID, they must match
  if (expectedItem.imdbId && returnedImdbId) {
    const expImdb = expectedItem.imdbId.trim().toLowerCase();
    const retImdb = returnedImdbId.trim().toLowerCase();
    if (expImdb && retImdb) {
      return expImdb === retImdb;
    }
  }

  // 2. If expectedItem has a known title and provider returned a name, verify title similarity
  if (expectedItem.title && returnedName) {
    const normExp = expectedItem.title.toLowerCase().replace(/[^a-z0-9]/g, '');
    const normRet = returnedName.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (normExp && normRet) {
      if (normExp === normRet) return true;
      if (normExp.length >= 4 && normRet.includes(normExp)) return true;
      if (normRet.length >= 4 && normExp.includes(normRet)) return true;
      return false;
    }
  }

  return true;
}

/**
 * Safely resolve a TVMaze show ID for a media item.
 * Never treats a TMDB external ID as a TVMaze ID.
 */
export async function resolveTVMazeShowId(item: Partial<MediaItem>): Promise<number | string | null> {
  // If item's source is explicitly TVMaze and externalId is valid
  if (item.source === 'tvmaze' && item.externalId && String(item.externalId) !== String(item.tmdbId)) {
    return item.externalId;
  }

  // If item has a verified tvmazeId that does not collide with its tmdbId / externalId
  if (
    item.tvmazeId &&
    (!item.tmdbId || String(item.tvmazeId) !== String(item.tmdbId)) &&
    (!item.externalId || item.source !== 'tmdb' || String(item.tvmazeId) !== String(item.externalId))
  ) {
    return item.tvmazeId;
  }

  // Lookup TVMaze show via IMDb ID
  if (item.imdbId && /^tt\d+$/i.test(item.imdbId.trim())) {
    try {
      const res = await fetch(`${TVMAZE_BASE_URL}/lookup/shows?imdb=${encodeURIComponent(item.imdbId.trim().toLowerCase())}`);
      if (res.ok) {
        const data = await res.json();
        if (data?.id) return data.id;
      }
    } catch {
      // ignore
    }
  }

  // Lookup TVMaze show via TheTVDB ID
  if (item.thetvdbId) {
    try {
      const res = await fetch(`${TVMAZE_BASE_URL}/lookup/shows?thetvdb=${encodeURIComponent(String(item.thetvdbId).trim())}`);
      if (res.ok) {
        const data = await res.json();
        if (data?.id) return data.id;
      }
    } catch {
      // ignore
    }
  }

  // Search TVMaze by title & premiere year match
  if (item.title) {
    try {
      const res = await fetch(`${TVMAZE_BASE_URL}/search/shows?q=${encodeURIComponent(item.title.trim())}`);
      if (res.ok) {
        const results: TVMazeSearchResultItem[] = await res.json();
        const cleanTitle = item.title.trim().toLowerCase();
        const cleanYear = item.year && item.year !== 'N/A' ? String(item.year) : '';
        const match = results.find(r => {
          const s = r.show;
          if (s.name.trim().toLowerCase() !== cleanTitle) return false;
          if (cleanYear && s.premiered && !s.premiered.startsWith(cleanYear)) return false;
          return true;
        });
        if (match?.show?.id) return match.show.id;
      }
    } catch {
      // ignore
    }
  }

  return null;
}

/**
 * Fetch complete media details along with full season and episode lists.
 */
export async function fetchFullMediaDetails(
  item: Partial<MediaItem> & { externalId?: string | number; source?: MediaSource; type?: MediaType }
): Promise<FullMediaDetailsResponse> {
  const apiKey = await getTmdbApiKey();

  if (item.source === 'igdb' || item.source === 'cheapshark' || item.type === 'game') {
    const igdbId = item.igdbId ?? (item.source === 'igdb' ? item.externalId : undefined);
    if (item.source === 'igdb' && igdbId != null && String(igdbId).trim() !== '') {
      const igdbConfig = await getIgdbProxyConfig();
      if (igdbConfig.proxyUrl) {
        try {
          const fresh = await fetchIGDBGameDetails(igdbId);
          return {
            media: {
              ...fresh.media,
              ...item,
              type: 'game',
              source: 'igdb',
              igdbId: fresh.media.igdbId ?? igdbId,
              externalId: item.externalId ?? igdbId,
              title: fresh.media.title || item.title,
              year: fresh.media.year !== 'N/A' ? fresh.media.year : item.year,
              releaseDate: fresh.media.releaseDate || item.releaseDate,
              overview: fresh.media.overview || item.overview,
              posterUrl: fresh.media.posterUrl || item.posterUrl,
              backdropUrl: fresh.media.backdropUrl || item.backdropUrl,
              genres: fresh.media.genres?.length ? fresh.media.genres : item.genres,
              platforms: fresh.media.platforms?.length ? fresh.media.platforms : item.platforms,
              developer: fresh.media.developer || item.developer,
              developers: fresh.media.developers?.length ? fresh.media.developers : item.developers,
              publisher: fresh.media.publisher || item.publisher,
              publishers: fresh.media.publishers?.length ? fresh.media.publishers : item.publishers,
              communityRating: fresh.media.communityRating ?? item.communityRating ?? null,
              communityRatingCount: fresh.media.communityRatingCount ?? item.communityRatingCount ?? null,
              estimatedPlaytimeHours: fresh.media.estimatedPlaytimeHours ?? item.estimatedPlaytimeHours ?? null,
              playtimeMainHours: fresh.media.playtimeMainHours ?? item.playtimeMainHours ?? null,
              playtimeMainExtrasHours: fresh.media.playtimeMainExtrasHours ?? item.playtimeMainExtrasHours ?? null,
              playtimeCompletionistHours: fresh.media.playtimeCompletionistHours ?? item.playtimeCompletionistHours ?? null,
              criticRating: fresh.media.criticRating ?? item.criticRating ?? null,
              criticRatingCount: fresh.media.criticRatingCount ?? item.criticRatingCount ?? null,
              playerRating: fresh.media.playerRating ?? item.playerRating ?? null,
              playerRatingCount: fresh.media.playerRatingCount ?? item.playerRatingCount ?? null,
              certification: fresh.media.certification ?? item.certification ?? null,
              gameFranchiseId: fresh.media.gameFranchiseId ?? item.gameFranchiseId ?? null,
              gameFranchiseName: fresh.media.gameFranchiseName ?? item.gameFranchiseName ?? null,
              gameCollectionId: fresh.media.gameCollectionId ?? item.gameCollectionId ?? null,
              gameCollectionName: fresh.media.gameCollectionName ?? item.gameCollectionName ?? null,
              gameFranchises: fresh.media.gameFranchises?.length ? fresh.media.gameFranchises : item.gameFranchises,
              gameCollections: fresh.media.gameCollections?.length ? fresh.media.gameCollections : item.gameCollections,
              gameType: fresh.media.gameType && fresh.media.gameType !== 'unknown' ? fresh.media.gameType : item.gameType,
              parentGameId: fresh.media.parentGameId ?? item.parentGameId ?? null,
              parentGameName: fresh.media.parentGameName ?? item.parentGameName ?? null,
              versionParentId: fresh.media.versionParentId ?? item.versionParentId ?? null,
              versionParentName: fresh.media.versionParentName ?? item.versionParentName ?? null,
              versionTitle: fresh.media.versionTitle ?? item.versionTitle ?? null,
              relatedGames: fresh.media.relatedGames?.length ? fresh.media.relatedGames : item.relatedGames,
              similarGames: fresh.media.similarGames?.length ? fresh.media.similarGames : item.similarGames,
              storeLinks: fresh.media.storeLinks?.length ? fresh.media.storeLinks : item.storeLinks,
              trailers: fresh.media.trailers?.length ? fresh.media.trailers : item.trailers,
              platformReleaseDates: fresh.media.platformReleaseDates?.length ? fresh.media.platformReleaseDates : item.platformReleaseDates,
              screenshots: fresh.media.screenshots?.length ? fresh.media.screenshots : item.screenshots,
              artworks: fresh.media.artworks?.length ? fresh.media.artworks : item.artworks,
              gameModes: fresh.media.gameModes?.length ? fresh.media.gameModes : item.gameModes,
              multiplayerInfo: fresh.media.multiplayerInfo ?? item.multiplayerInfo ?? null,
              playerPerspectives: fresh.media.playerPerspectives?.length ? fresh.media.playerPerspectives : item.playerPerspectives,
              themes: fresh.media.themes?.length ? fresh.media.themes : item.themes,
              gameEngines: fresh.media.gameEngines?.length ? fresh.media.gameEngines : item.gameEngines,
              selectedPlatform: item.selectedPlatform ?? null,
              hoursPlayed: item.hoursPlayed ?? 0,
              completionPercent: item.completionPercent ?? (item.status === 'completed' ? 100 : 0),
              rating: item.rating ?? null,
              status: item.status,
              notes: item.notes,
              totalSeasons: 0,
              totalEpisodes: 1,
              watchedEpisodesCount: item.status === 'completed' ? 1 : (item.watchedEpisodesCount ?? 0)
            },
            episodes: []
          };
        } catch (err) {
          console.warn('IGDB detail fetch failed, falling back to local game fields:', err);
        }
      }
    }

    const isCheapShark = item.source === 'cheapshark';
    return {
      media: {
        ...item,
        type: 'game',
        source: item.source || 'igdb',
        platforms: isCheapShark ? (item.platforms?.length ? item.platforms : ['PC']) : item.platforms,
        totalSeasons: 0,
        totalEpisodes: 1,
        watchedEpisodesCount: item.status === 'completed' ? 1 : (item.watchedEpisodesCount ?? 0),
        selectedPlatform: item.selectedPlatform ?? (isCheapShark ? 'PC' : null),
        hoursPlayed: item.hoursPlayed ?? 0,
        completionPercent: item.completionPercent ?? (item.status === 'completed' ? 100 : 0)
      },
      episodes: []
    };
  }

  if (item.source === 'openlibrary' || item.source === 'googlebooks' || item.type === 'book' || item.bookFormat === 'Audiobook') {
    const totalPages = item.totalPages || 0;
    const currentPage = item.currentPage || 0;
    const totalChapters = item.totalChapters || 0;
    const currentChapter = item.currentChapter || 0;
    const totalDurationSeconds = item.totalDurationSeconds || 0;
    const currentDurationSeconds = item.currentDurationSeconds || 0;
    const isAudio = (item.bookFormat && item.bookFormat.toLowerCase().includes('audio')) ||
                    totalDurationSeconds > 0 ||
                    item.progressMode === 'time';
    const progressMode = item.progressMode || (isAudio ? 'time' : 'pages');
    const bookFormat = item.bookFormat || (isAudio ? 'Audiobook' : undefined);

    let totalEpisodes = totalPages || 1;
    let watchedEpisodesCount = currentPage;
    if (progressMode === 'chapters') {
      totalEpisodes = totalChapters || 1;
      watchedEpisodesCount = currentChapter;
    } else if (progressMode === 'time') {
      totalEpisodes = totalDurationSeconds > 0 ? Math.max(1, Math.round(totalDurationSeconds / 60)) : 1;
      watchedEpisodesCount = Math.round(currentDurationSeconds / 60);
    }

    let communityRating = item.communityRating ?? null;
    let communityRatingCount = item.communityRatingCount ?? null;
    if (communityRating == null && item.externalId && (item.source === 'openlibrary' || !item.source)) {
      try {
        const ratingsRes = await fetch(`${OPENLIBRARY_BASE_URL}/works/${item.externalId}/ratings.json`);
        if (ratingsRes.ok) {
          const rData = await ratingsRes.json();
          if (typeof rData?.summary?.average === 'number') {
            communityRating = Math.round((rData.summary.average * 2) * 10) / 10;
            communityRatingCount = typeof rData.summary.count === 'number' ? rData.summary.count : null;
          }
        }
      } catch {
        // ignore rating fetch errors
      }
    }

    let finalOverview = item.overview;
    let finalGenres = item.genres;
    const workId = item.workId || (item.source === 'openlibrary' && item.externalId ? String(item.externalId) : undefined);

    // Auto-enrich synopsis and categories if synopsis is short or placeholder (Issue #25)
    if (!finalOverview || finalOverview.startsWith('By ') || finalOverview.length < 80) {
      try {
        const enriched = await enrichBookSynopsis({
          isbn: item.isbn,
          title: item.title,
          author: item.author,
          workId
        });
        if (enriched?.overview) finalOverview = enriched.overview;
        if (enriched?.genres && (!finalGenres || finalGenres.length === 0)) finalGenres = enriched.genres;
        if (communityRating == null && enriched?.communityRating != null) {
          communityRating = enriched.communityRating;
          communityRatingCount = enriched.communityRatingCount || null;
        }
      } catch {
        // ignore enrichment error
      }
    }

    return {
      media: {
        ...item,
        type: 'book',
        source: item.source || 'openlibrary',
        overview: finalOverview,
        genres: finalGenres,
        workId: workId || item.workId,
        progressMode,
        bookFormat,
        narrator: item.narrator,
        totalDurationSeconds,
        currentDurationSeconds,
        audioPreviewUrl: item.audioPreviewUrl,
        totalSeasons: 0,
        totalEpisodes,
        totalPages,
        currentPage,
        totalChapters,
        currentChapter,
        author: item.author || '',
        watchedEpisodesCount,
        rating: item.rating ?? null,
        communityRating,
        communityRatingCount
      },
      episodes: []
    };
  }

  if (item.source === 'tmdb') {
    // Universal guard: If a TV show has source === 'tmdb', but its externalId differs from its tmdbId
    // (e.g., a TVMaze show like Abbott Elementary 55350 or Shrinking 58323 whose source was mislabeled as 'tmdb'),
    // route it directly to TVMaze with its TVMaze ID!
    if (
      item.type === 'tv' &&
      item.tmdbId &&
      item.externalId &&
      String(item.externalId) !== String(item.tmdbId)
    ) {
      const trueTvmazeId = item.tvmazeId || item.externalId;
      return await fetchTVMazeDetails(trueTvmazeId, {
        ...item,
        source: 'tvmaze',
        externalId: trueTvmazeId,
        tvmazeId: trueTvmazeId,
        tmdbId: item.tmdbId
      });
    }

    if (apiKey && (item.tmdbId || item.externalId)) {
      if (item.type === 'movie') {
        return await fetchTMDBMovieDetails(item.tmdbId || item.externalId!, apiKey, item);
      } else {
        return await fetchTMDBTVDetails(item.tmdbId || item.externalId!, apiKey, item);
      }
    }

    // TMDB item on a device without a configured TMDB API key:
    if (item.type === 'movie') {
      return {
        media: {
          ...item,
          totalSeasons: 0,
          totalEpisodes: 1,
          watchedEpisodesCount: item.status === 'completed' ? 1 : 0,
          runtime: item.runtime || null,
          certification: item.certification || null
        },
        episodes: []
      };
    }

    // For TV shows: safely resolve TVMaze ID via IMDb/TheTVDB/title match
    const resolvedTvmazeId = await resolveTVMazeShowId(item);
    if (resolvedTvmazeId) {
      const tvmazeData = await fetchTVMazeDetails(resolvedTvmazeId, {
        ...item,
        source: 'tmdb',
        externalId: item.externalId,
        tmdbId: item.tmdbId || item.externalId,
        tvmazeId: resolvedTvmazeId
      });
      return {
        media: {
          ...tvmazeData.media,
          source: 'tmdb',
          externalId: item.externalId,
          tmdbId: item.tmdbId || item.externalId,
          tvmazeId: resolvedTvmazeId
        },
        episodes: tvmazeData.episodes
      };
    }

    // If TVMaze counterpart cannot be verified safely, DO NOT query TVMaze with TMDB ID!
    const existingEpisodes = item.id ? await getEpisodesForMedia(item.id) : [];
    return {
      media: {
        ...item,
        totalSeasons: item.totalSeasons || 1,
        totalEpisodes: existingEpisodes.length || item.totalEpisodes || 0,
        watchedEpisodesCount: item.watchedEpisodesCount || 0
      },
      episodes: existingEpisodes
    };
  }

  if (item.source === 'tvmaze' || item.type === 'tv') {
    const showId = item.source === 'tvmaze' ? (item.externalId || item.id || '') : (item.tvmazeId || item.id || '');
    if (showId) {
      return await fetchTVMazeDetails(showId, item);
    }
  }

  // Standalone movie without TMDB key
  return {
    media: {
      ...item,
      totalSeasons: 0,
      totalEpisodes: 1,
      watchedEpisodesCount: 0,
      runtime: item.runtime || null,
      certification: item.certification || null
    },
    episodes: []
  };
}

/**
 * Fetch full TV show details and episodes from TVMaze
 */
async function fetchTVMazeDetails(
  showId: string | number,
  fallbackItem: Partial<MediaItem> = {}
): Promise<FullMediaDetailsResponse> {
  const [showRes, episodesRes] = await Promise.all([
    fetch(`${TVMAZE_BASE_URL}/shows/${showId}`).catch(() => null),
    fetch(`${TVMAZE_BASE_URL}/shows/${showId}/episodes`).catch(() => null)
  ]);

  let showData: TVMazeShow | null = null;
  if (showRes && showRes.ok) {
    showData = await showRes.json();
  }

  // Identity safeguard: Never allow a cross-provider numeric ID collision to overwrite an existing show
  if (showData && !isMatchingShowIdentity(fallbackItem, showData.name, showData.externals?.imdb)) {
    throw new Error(`TVMaze ID collision rejected for "${fallbackItem.title}": ID ${showId} returned "${showData.name}"`);
  }

  let episodesData: TVMazeEpisode[] = [];
  if (episodesRes && episodesRes.ok) {
    episodesData = await episodesRes.json();
  }

  const cleanOverview = showData?.summary
    ? showData.summary.replace(/<[^>]*>?/gm, '')
    : fallbackItem.overview || '';

  // Process episodes
  const formattedEpisodes: Omit<EpisodeItem, 'id' | 'mediaId'>[] = episodesData.map(ep => {
    const epCleanSummary = ep.summary ? ep.summary.replace(/<[^>]*>?/gm, '') : '';
    return {
      seasonNumber: ep.season,
      episodeNumber: ep.number,
      title: ep.name || `Episode ${ep.number}`,
      overview: epCleanSummary,
      airDate: ep.airdate || '',
      airstamp: ep.airstamp || null,
      runtime: ep.runtime || null,
      stillUrl: ep.image?.medium || ep.image?.original || null,
      isWatched: 0 as WatchedStatus
    };
  });

  // Calculate highest season number
  const maxSeason = formattedEpisodes.reduce((max, ep) => Math.max(max, ep.seasonNumber), 1);
  const networkTimezone = showData?.network?.country?.timezone || showData?.webChannel?.country?.timezone || 'America/New_York';

  const communityRating = showData?.rating?.average ? Number(showData.rating.average) : (fallbackItem.communityRating ?? null);

  let tvCertification = fallbackItem.certification || null;
  const tmdbShowId = showData?.externals?.themoviedb || (fallbackItem.tmdbId && String(fallbackItem.tmdbId) !== String(showId) ? fallbackItem.tmdbId : null);
  if (!tvCertification && tmdbShowId) {
    const apiKey = await getTmdbApiKey();
    if (apiKey) {
      try {
        const crRes = await fetch(`${TMDB_BASE_URL}/tv/${tmdbShowId}?api_key=${encodeURIComponent(apiKey)}&append_to_response=content_ratings`);
        if (crRes.ok) {
          const crData = await crRes.json();
          const rawContentRatings = crData.content_ratings as { results?: Array<{ iso_3166_1: string; rating: string }> } | undefined;
          if (rawContentRatings?.results && Array.isArray(rawContentRatings.results)) {
            const effectiveRegion = await getEffectiveStreamingRegion();
            const regionUpper = effectiveRegion.toUpperCase();
            const match =
              rawContentRatings.results.find(r => r.iso_3166_1?.toUpperCase() === regionUpper && r.rating) ||
              rawContentRatings.results.find(r => r.iso_3166_1?.toUpperCase() === 'US' && r.rating) ||
              rawContentRatings.results.find(r => Boolean(r.rating));
            if (match && match.rating) {
              tvCertification = match.rating.trim();
            }
          }
        }
      } catch {
        // graceful
      }
    }
  }

  const media: Partial<MediaItem> = {
    ...fallbackItem,
    rating: fallbackItem.rating ?? null,
    communityRating,
    communityRatingCount: fallbackItem.communityRatingCount ?? null,
    title: showData?.name || fallbackItem.title,
    year: showData?.premiered ? new Date(showData.premiered).getFullYear() : fallbackItem.year,
    releaseDate: showData?.premiered || fallbackItem.releaseDate || '',
    overview: cleanOverview,
    posterUrl: showData?.image?.original || showData?.image?.medium || fallbackItem.posterUrl,
    backdropUrl: showData?.image?.original || fallbackItem.backdropUrl,
    type: 'tv',
    source: fallbackItem.source || 'tvmaze',
    airStatus: showData?.status || fallbackItem.airStatus,
    networkTimezone: networkTimezone || fallbackItem.networkTimezone,
    schedule: showData?.schedule || fallbackItem.schedule,
    externalId: fallbackItem.externalId || showId,
    tvmazeId: showId,
    imdbId: showData?.externals?.imdb || fallbackItem.imdbId || null,
    tmdbId: tmdbShowId,
    thetvdbId: showData?.externals?.thetvdb || fallbackItem.thetvdbId || null,
    totalSeasons: maxSeason,
    totalEpisodes: formattedEpisodes.length,
    watchedEpisodesCount: fallbackItem.watchedEpisodesCount || 0,
    runtime: (showData?.averageRuntime ?? showData?.runtime) || fallbackItem.runtime || null,
    certification: tvCertification,
    currentSeason: fallbackItem.currentSeason || 1,
    currentEpisode: fallbackItem.currentEpisode || 0
  };

  return { media, episodes: formattedEpisodes };
}

/**
 * Extract deduplicated trimmed non-empty names from TMDB entity arrays (companies/networks).
 */
function extractUniqueNames(list?: Array<{ name?: string }>): string[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of list) {
    const name = typeof entry?.name === 'string' ? entry.name.trim() : '';
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

/**
 * Fetch helper with bounded exponential-backoff retries on 429 / 5xx responses,
 * honoring numeric Retry-After headers (capped at 5000 ms).
 */
export async function fetchWithRetry(
  url: string,
  options: { maxRetries?: number; baseDelayMs?: number } = {}
): Promise<Response> {
  const maxRetries = options.maxRetries ?? 2;
  const baseDelayMs = options.baseDelayMs ?? 300;
  let lastError: unknown = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetch(url);
      if ((res.status === 429 || (res.status >= 500 && res.status < 600)) && attempt < maxRetries) {
        const retryAfterHeader = res.headers?.get?.('Retry-After');
        const retryAfterSec = retryAfterHeader ? Number(retryAfterHeader) : NaN;
        const delayMs =
          Number.isFinite(retryAfterSec) && retryAfterSec >= 0
            ? Math.min(5000, Math.max(50, retryAfterSec * 1000))
            : Math.min(5000, baseDelayMs * Math.pow(2, attempt));
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }
      return res;
    } catch (err) {
      lastError = err;
      if (attempt < maxRetries) {
        const delayMs = Math.min(5000, baseDelayMs * Math.pow(2, attempt));
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError || 'Request failed'));
}

/**
 * Fetch TV show details and all episodes for all seasons from TMDB
 */
async function fetchTMDBTVDetails(
  showId: string | number,
  apiKey: string,
  fallbackItem: Partial<MediaItem> = {}
): Promise<FullMediaDetailsResponse> {
  const res = await fetchWithRetry(`${TMDB_BASE_URL}/tv/${showId}?api_key=${encodeURIComponent(apiKey)}&append_to_response=external_ids,watch/providers,content_ratings`);
  if (!res.ok) throw new Error('Failed to fetch TMDB TV details');
  const data: TMDBTV = await res.json();

  // Identity safeguard: Never allow a cross-provider numeric ID collision to overwrite an existing show
  const returnedImdbId = (data as { external_ids?: { imdb_id?: string } })?.external_ids?.imdb_id;
  if (!isMatchingShowIdentity(fallbackItem, data.name, returnedImdbId)) {
    throw new Error(`TMDB ID collision rejected for "${fallbackItem.title}": ID ${showId} returned "${data.name}"`);
  }

  const regularSeasons = (data.seasons || []).filter(s => s.season_number > 0);
  const seasonEpisodesArrays: Array<Array<Omit<EpisodeItem, 'id' | 'mediaId'>>> = new Array(regularSeasons.length);
  const failedSeasons: number[] = [];

  // Bounded 4-worker pool with 429/5xx retry so large shows do not trigger rate limits
  let nextSeasonIdx = 0;
  const workerCount = Math.min(4, regularSeasons.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (nextSeasonIdx < regularSeasons.length) {
      const idx = nextSeasonIdx++;
      const season = regularSeasons[idx];
      try {
        const sRes = await fetchWithRetry(
          `${TMDB_BASE_URL}/tv/${showId}/season/${season.season_number}?api_key=${encodeURIComponent(apiKey)}`
        );
        if (!sRes.ok) {
          failedSeasons.push(season.season_number);
          seasonEpisodesArrays[idx] = [];
          continue;
        }
        const sData: TMDBSeasonDetail = await sRes.json();
        seasonEpisodesArrays[idx] = (sData.episodes || []).map((ep): Omit<EpisodeItem, 'id' | 'mediaId'> => ({
          seasonNumber: ep.season_number,
          episodeNumber: ep.episode_number,
          title: ep.name || `Episode ${ep.episode_number}`,
          overview: ep.overview || '',
          airDate: ep.air_date || '',
          runtime: ep.runtime || null,
          stillUrl: ep.still_path ? `${TMDB_IMAGE_BASE}/w500${ep.still_path}` : null,
          isWatched: 0 as WatchedStatus
        }));
      } catch {
        failedSeasons.push(season.season_number);
        seasonEpisodesArrays[idx] = [];
      }
    }
  });

  await Promise.all(workers);
  const allEpisodes = seasonEpisodesArrays.flat();
  const seasonFetchError =
    failedSeasons.length > 0
      ? `Failed to fetch season(s) ${failedSeasons.sort((a, b) => a - b).join(', ')} from TMDB`
      : undefined;

  const communityRating = data.vote_average ? Number(data.vote_average.toFixed(1)) : (fallbackItem.communityRating ?? null);
  const communityRatingCount = data.vote_count || fallbackItem.communityRatingCount || null;

  const effectiveRegion = await getEffectiveStreamingRegion();
  const rawWatchProviders = (data as unknown as Record<string, unknown>)['watch/providers'] as Record<string, unknown> | undefined;
  const watchResults = (rawWatchProviders?.results || (data as unknown as Record<string, unknown>).watch_providers) as Record<string, unknown> | undefined;
  const tvStreamingProviders = parseTMDBWatchProviders(watchResults as Parameters<typeof parseTMDBWatchProviders>[0], effectiveRegion);

  const rawContentRatings = (data as unknown as Record<string, unknown>).content_ratings as { results?: Array<{ iso_3166_1: string; rating: string }> } | undefined;
  let tvCertification: string | null = null;
  if (rawContentRatings?.results && Array.isArray(rawContentRatings.results)) {
    const regionUpper = effectiveRegion.toUpperCase();
    const match =
      rawContentRatings.results.find(r => r.iso_3166_1?.toUpperCase() === regionUpper && r.rating) ||
      rawContentRatings.results.find(r => r.iso_3166_1?.toUpperCase() === 'US' && r.rating) ||
      rawContentRatings.results.find(r => Boolean(r.rating));
    if (match && match.rating) {
      tvCertification = match.rating.trim();
    }
  }

  const tvAvgEpisodeRuntime = (data.episode_run_time && data.episode_run_time.length > 0)
    ? data.episode_run_time[0]
    : (fallbackItem.runtime || null);

  const tvProductionCompanies = extractUniqueNames(data.production_companies);
  const tvNetworks = extractUniqueNames(data.networks);

  const media: Partial<MediaItem> = {
    ...fallbackItem,
    rating: fallbackItem.rating ?? null,
    communityRating,
    communityRatingCount,
    title: data.name || fallbackItem.title,
    year: data.first_air_date ? new Date(data.first_air_date).getFullYear() : fallbackItem.year,
    releaseDate: data.first_air_date || fallbackItem.releaseDate || '',
    overview: data.overview || fallbackItem.overview,
    posterUrl: data.poster_path ? `${TMDB_IMAGE_BASE}/w500${data.poster_path}` : fallbackItem.posterUrl,
    backdropUrl: data.backdrop_path ? `${TMDB_IMAGE_BASE}/original${data.backdrop_path}` : fallbackItem.backdropUrl,
    type: 'tv',
    source: 'tmdb',
    airStatus: data.status || fallbackItem.airStatus,
    externalId: showId,
    tmdbId: showId,
    imdbId: (data as { external_ids?: { imdb_id?: string } })?.external_ids?.imdb_id || fallbackItem.imdbId || null,
    thetvdbId: (data as { external_ids?: { tvdb_id?: number } })?.external_ids?.tvdb_id || fallbackItem.thetvdbId || null,
    totalSeasons: regularSeasons.length || data.number_of_seasons || 1,
    totalEpisodes: allEpisodes.length || data.number_of_episodes || 0,
    watchedEpisodesCount: 0,
    currentSeason: 1,
    currentEpisode: 0,
    runtime: tvAvgEpisodeRuntime,
    certification: tvCertification || fallbackItem.certification || null,
    streamingProviders: tvStreamingProviders.length > 0 ? tvStreamingProviders : (fallbackItem.streamingProviders || []),
    ...(tvProductionCompanies.length > 0
      ? { productionCompanies: tvProductionCompanies }
      : (fallbackItem.productionCompanies?.length ? { productionCompanies: fallbackItem.productionCompanies } : {})),
    ...(tvNetworks.length > 0
      ? { networks: tvNetworks }
      : (fallbackItem.networks?.length ? { networks: fallbackItem.networks } : {}))
  };

  return { media, episodes: allEpisodes, ...(seasonFetchError ? { seasonFetchError } : {}) };
}

/**
 * Fetch Movie details from TMDB
 */
async function fetchTMDBMovieDetails(
  movieId: string | number,
  apiKey: string,
  fallbackItem: Partial<MediaItem> = {},
  regionOverride?: string
): Promise<FullMediaDetailsResponse> {
  const res = await fetch(`${TMDB_BASE_URL}/movie/${movieId}?api_key=${encodeURIComponent(apiKey)}&append_to_response=external_ids,release_dates,watch/providers`);
  if (!res.ok) throw new Error('Failed to fetch TMDB movie details');
  const data: TMDBMovie = await res.json();

  const communityRating = data.vote_average ? Number(data.vote_average.toFixed(1)) : (fallbackItem.communityRating ?? null);
  const communityRatingCount = data.vote_count || fallbackItem.communityRatingCount || null;

  const belongsToCollection = (data as { belongs_to_collection?: { id: number; name: string } | null })?.belongs_to_collection;
  const collectionId = belongsToCollection?.id || fallbackItem.collectionId || null;
  const collectionName = belongsToCollection?.name || fallbackItem.collectionName || null;

  // Background cache collection info if movie belongs to a franchise
  if (belongsToCollection?.id) {
    fetchTMDBCollection(belongsToCollection.id).catch(() => {});
  }

  const effectiveRegion = regionOverride || (await getEffectiveStreamingRegion());
  const rawReleaseDates = (data as unknown as Record<string, unknown>).release_dates as { results?: Parameters<typeof parseTMDBReleaseDates>[0] } | undefined;
  const rawWatchProviders = (data as unknown as Record<string, unknown>)['watch/providers'] as Record<string, unknown> | undefined;
  const watchResults = (rawWatchProviders?.results || (data as unknown as Record<string, unknown>).watch_providers) as Parameters<typeof parseTMDBWatchProviders>[0] | undefined;

  const { theatricalReleaseDate, digitalReleaseDate, certification } = parseTMDBReleaseDates(rawReleaseDates?.results, effectiveRegion);
  const movieStreamingProviders = parseTMDBWatchProviders(watchResults, effectiveRegion);
  const movieProductionCompanies = extractUniqueNames(data.production_companies);

  const media: Partial<MediaItem> = {
    ...fallbackItem,
    rating: fallbackItem.rating ?? null,
    communityRating,
    communityRatingCount,
    title: data.title || fallbackItem.title,
    year: data.release_date ? new Date(data.release_date).getFullYear() : fallbackItem.year,
    releaseDate: data.release_date || fallbackItem.releaseDate || '',
    theatricalReleaseDate: theatricalReleaseDate || data.release_date || fallbackItem.theatricalReleaseDate || null,
    digitalReleaseDate: digitalReleaseDate || fallbackItem.digitalReleaseDate || null,
    streamingProviders: movieStreamingProviders.length > 0 ? movieStreamingProviders : (fallbackItem.streamingProviders || []),
    overview: data.overview || fallbackItem.overview,
    posterUrl: data.poster_path ? `${TMDB_IMAGE_BASE}/w500${data.poster_path}` : fallbackItem.posterUrl,
    backdropUrl: data.backdrop_path ? `${TMDB_IMAGE_BASE}/original${data.backdrop_path}` : fallbackItem.backdropUrl,
    type: 'movie',
    source: 'tmdb',
    externalId: movieId,
    tmdbId: movieId,
    collectionId,
    collectionName,
    ...(movieProductionCompanies.length > 0
      ? { productionCompanies: movieProductionCompanies }
      : (fallbackItem.productionCompanies?.length ? { productionCompanies: fallbackItem.productionCompanies } : {})),
    imdbId: (data as { external_ids?: { imdb_id?: string } })?.external_ids?.imdb_id || (data as { imdb_id?: string })?.imdb_id || fallbackItem.imdbId || null,
    totalSeasons: 0,
    totalEpisodes: 1,
    watchedEpisodesCount: 0,
    runtime: data.runtime || null,
    certification: certification || fallbackItem.certification || null
  };

  return { media, episodes: [] };
}

/**
 * Search TMDB for movie series / franchise collections (e.g. "Star Wars Collection", "Avengers").
 */
export async function searchTMDBCollections(query: string): Promise<TMDBCollectionSearchResult[]> {
  if (!query || !query.trim()) return [];
  const apiKey = await getTmdbApiKey();
  if (!apiKey) return [];

  try {
    const res = await fetch(
      `${TMDB_BASE_URL}/search/collection?query=${encodeURIComponent(query.trim())}&api_key=${encodeURIComponent(apiKey)}`
    );
    if (!res.ok) return [];
    const data = await res.json();
    return (data.results || []).map((col: { id: number; name: string; overview?: string; poster_path?: string | null; backdrop_path?: string | null }): TMDBCollectionSearchResult => ({
      id: col.id,
      name: col.name,
      overview: col.overview || '',
      poster_path: col.poster_path ? `${TMDB_IMAGE_BASE}/w500${col.poster_path}` : null,
      backdrop_path: col.backdrop_path ? `${TMDB_IMAGE_BASE}/original${col.backdrop_path}` : null
    }));
  } catch (err) {
    console.error('searchTMDBCollections error:', err);
    return [];
  }
}

export const COLLECTION_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const inFlightCollectionFetches = new Map<string, Promise<TMDBCollectionDetail | null>>();

function toCollectionDetail(cached: {
  id: number;
  name: string;
  overview?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  parts?: TMDBCollectionPart[];
}): TMDBCollectionDetail {
  return {
    id: cached.id,
    name: cached.name,
    overview: cached.overview || '',
    poster_path: cached.poster_path || null,
    backdrop_path: cached.backdrop_path || null,
    parts: cached.parts || []
  };
}

/**
 * Fetch complete movie series / collection details and all parts from TMDB (with IndexedDB offline cache).
 */
export async function fetchTMDBCollection(
  collectionId: number | string,
  options: { forceRefresh?: boolean } = {}
): Promise<TMDBCollectionDetail | null> {
  if (!collectionId) return null;
  const cached = await getFranchiseCollection(collectionId);
  const cacheKey = String(collectionId);

  if (!options.forceRefresh && cached?.updatedAt) {
    const cachedMs = new Date(cached.updatedAt).getTime();
    if (!Number.isNaN(cachedMs) && Date.now() - cachedMs < COLLECTION_CACHE_TTL_MS) {
      return toCollectionDetail(cached);
    }
  }

  const apiKey = await getTmdbApiKey();

  // If no apiKey configured, return cached if present
  if (!apiKey) {
    return cached ? toCollectionDetail(cached) : null;
  }

  if (!options.forceRefresh) {
    const inFlight = inFlightCollectionFetches.get(cacheKey);
    if (inFlight) {
      return await inFlight;
    }
  }

  const fetchPromise = (async (): Promise<TMDBCollectionDetail | null> => {
    try {
      const res = await fetch(`${TMDB_BASE_URL}/collection/${collectionId}?api_key=${encodeURIComponent(apiKey)}`);
      if (!res.ok) {
        return cached ? toCollectionDetail(cached) : null;
      }
      const data = await res.json();
      const parts: TMDBCollectionPart[] = (data.parts || []).map((part: {
        id: number;
        title: string;
        overview?: string;
        release_date?: string;
        poster_path?: string | null;
        backdrop_path?: string | null;
        vote_average?: number;
        vote_count?: number;
        popularity?: number;
        genre_ids?: number[];
      }): TMDBCollectionPart => ({
        id: part.id,
        title: part.title,
        overview: part.overview || '',
        release_date: part.release_date || '',
        poster_path: part.poster_path ? `${TMDB_IMAGE_BASE}/w500${part.poster_path}` : null,
        backdrop_path: part.backdrop_path ? `${TMDB_IMAGE_BASE}/original${part.backdrop_path}` : null,
        vote_average: part.vote_average,
        vote_count: part.vote_count,
        popularity: part.popularity,
        genre_ids: part.genre_ids,
        media_type: 'movie'
      }));

      // Sort parts chronologically by release_date
      parts.sort((a, b) => {
        if (!a.release_date) return 1;
        if (!b.release_date) return -1;
        return a.release_date.localeCompare(b.release_date);
      });

      const detail: TMDBCollectionDetail = {
        id: data.id,
        name: data.name,
        overview: data.overview || '',
        poster_path: data.poster_path ? `${TMDB_IMAGE_BASE}/w500${data.poster_path}` : null,
        backdrop_path: data.backdrop_path ? `${TMDB_IMAGE_BASE}/original${data.backdrop_path}` : null,
        parts
      };

      // Save to IndexedDB cache
      await saveFranchiseCollection(detail);

      return detail;
    } catch (err) {
      if (cached) {
        return toCollectionDetail(cached);
      }
      console.error('fetchTMDBCollection error:', err);
      return null;
    } finally {
      inFlightCollectionFetches.delete(cacheKey);
    }
  })();

  if (!options.forceRefresh) {
    inFlightCollectionFetches.set(cacheKey, fetchPromise);
  }

  return await fetchPromise;
}

/**
 * Convert a TMDB Collection into connected Canvas nodes and sequential edges.
 */
export function collectionToCanvasGraph(
  collection: TMDBCollectionDetail,
  existingLibrary: MediaItem[] = [],
  startPos: { x: number; y: number } = { x: 80, y: 120 }
): { nodes: CanvasNode[]; edges: CanvasEdge[] } {
  const nodes: CanvasNode[] = [];
  const edges: CanvasEdge[] = [];

  const parts = [...(collection.parts || [])].sort((a, b) => {
    if (!a.release_date) return 1;
    if (!b.release_date) return -1;
    return a.release_date.localeCompare(b.release_date);
  });

  const nodeWidth = 240;
  const nodeGapX = 100;
  const nodeGapY = 140;

  parts.forEach((part, index) => {
    const nodeId = `node_${part.id}_${Date.now()}_${index}`;
    // Check if this part matches an existing item in user library
    const matched = existingLibrary.find(
      m => (m.tmdbId && String(m.tmdbId) === String(part.id)) ||
           (m.title && part.title && m.title.trim().toLowerCase() === part.title.trim().toLowerCase())
    );

    const year = part.release_date ? new Date(part.release_date).getFullYear() : 'N/A';
    const posterUrl = part.poster_path || (matched?.posterUrl ? matched.posterUrl : null);
    const backdropUrl = part.backdrop_path || (matched?.backdropUrl ? matched.backdropUrl : null);

    const col = index % 4;
    const row = Math.floor(index / 4);
    const x = startPos.x + col * (nodeWidth + nodeGapX);
    const y = startPos.y + row * (300 + nodeGapY);

    nodes.push({
      id: nodeId,
      type: 'mediaNode',
      position: { x, y },
      data: {
        mediaId: matched?.id,
        title: part.title,
        year,
        releaseDate: part.release_date || '',
        type: 'movie',
        posterUrl,
        backdropUrl,
        status: matched?.status || 'plan_to_watch',
        rating: matched?.rating ?? null,
        communityRating: part.vote_average ? Number(part.vote_average.toFixed(1)) : (matched?.communityRating ?? null),
        source: 'tmdb',
        externalId: part.id,
        totalEpisodes: 1,
        watchedEpisodesCount: matched ? (matched.status === 'completed' ? 1 : 0) : 0,
        overview: part.overview || '',
        collectionId: collection.id,
        collectionName: collection.name
      }
    });

    // Create sequential sequel edge
    if (index > 0) {
      const prevNodeId = nodes[index - 1].id;
      edges.push({
        id: `edge_${prevNodeId}_to_${nodeId}`,
        source: prevNodeId,
        target: nodeId,
        relationType: 'sequel',
        label: 'Sequel',
        animated: false
      });
    }
  });

  return { nodes, edges };
}

/**
 * Convert an IGDB franchise or collection into positioned Franchise Canvas nodes and typed edges.
 * Uses `buildGameSeriesHierarchy` to emit a clean mainline sequel chain by default, and optionally
 * attaches remasters, remakes, editions, expansions, and DLCs as branched child nodes.
 */
export function igdbFranchiseToCanvasGraph(
  franchise: IGDBFranchiseDetail,
  existingLibrary: MediaItem[] = [],
  startPos: { x: number; y: number } = { x: 80, y: 120 },
  options?: { includeVariantsAndDlcs?: boolean }
): { nodes: CanvasNode[]; edges: CanvasEdge[] } {
  const nodes: CanvasNode[] = [];
  const edges: CanvasEdge[] = [];
  const includeVariantsAndDlcs = Boolean(options?.includeVariantsAndDlcs);

  const hierarchy = buildGameSeriesHierarchy(franchise.games || []);
  const mainlineSlots = hierarchy.mainline;

  const nodeWidth = 240;
  const nodeGapX = 100;
  const nodeGapY = 140;
  const childOffsetY = 340;
  const childGapX = 260;
  const stamp = Date.now();

  const buildNode = (game: MediaSearchResult, nodeId: string, x: number, y: number): CanvasNode => {
    const rawIgdbId = game.igdbId ?? game.externalId;
    const matched = existingLibrary.find(m => {
      if (m.type !== 'game') return false;
      const mIgdbId = m.igdbId ?? (m.source === 'igdb' ? m.externalId : null);
      if (mIgdbId != null && rawIgdbId != null && String(mIgdbId) === String(rawIgdbId)) {
        return true;
      }
      return Boolean(
        m.title &&
          game.title &&
          m.title.trim().toLowerCase() === game.title.trim().toLowerCase()
      );
    });

    const platforms = game.platforms?.length ? game.platforms : matched?.platforms;
    const selectedPlatform =
      matched?.selectedPlatform ?? (game.platforms?.length === 1 ? game.platforms[0] : null);

    return {
      id: nodeId,
      type: 'mediaNode',
      position: { x, y },
      data: {
        mediaId: matched?.id,
        title: game.title,
        year: game.year !== 'N/A' ? game.year : (matched?.year ?? 'N/A'),
        releaseDate: game.releaseDate || matched?.releaseDate || '',
        type: 'game',
        posterUrl: game.posterUrl || matched?.posterUrl || null,
        backdropUrl: game.backdropUrl || matched?.backdropUrl || null,
        status: matched?.status ?? 'plan_to_watch',
        rating: matched?.rating ?? null,
        communityRating: matched?.communityRating ?? game.communityRating ?? null,
        source: 'igdb',
        externalId: game.externalId,
        igdbId: rawIgdbId,
        totalEpisodes: 1,
        watchedEpisodesCount: matched ? (matched.status === 'completed' ? 1 : 0) : 0,
        overview: game.overview || matched?.overview || '',
        platforms,
        selectedPlatform,
        developer: matched?.developer || game.developer,
        developers: matched?.developers?.length ? matched.developers : game.developers,
        publishers: matched?.publishers?.length ? matched.publishers : game.publishers,
        hoursPlayed: matched?.hoursPlayed ?? 0,
        estimatedPlaytimeHours: matched?.estimatedPlaytimeHours ?? game.estimatedPlaytimeHours ?? null,
        completionPercent: matched?.completionPercent ?? 0,
        gameFranchiseId: franchise.kind === 'franchise' ? franchise.id : (game.gameFranchiseId ?? matched?.gameFranchiseId ?? null),
        gameFranchiseName: franchise.kind === 'franchise' ? franchise.name : (game.gameFranchiseName ?? matched?.gameFranchiseName ?? null),
        gameCollectionId: franchise.kind === 'collection' ? franchise.id : (game.gameCollectionId ?? matched?.gameCollectionId ?? null),
        gameCollectionName: franchise.kind === 'collection' ? franchise.name : (game.gameCollectionName ?? matched?.gameCollectionName ?? null),
        collectionName: franchise.name,
        universes: [franchise.name]
      }
    };
  };

  let prevMainNodeId: string | null = null;
  const rowStride = includeVariantsAndDlcs ? 300 + childOffsetY + nodeGapY : 300 + nodeGapY;

  mainlineSlots.forEach((slot, index) => {
    const rawIgdbId = slot.game.igdbId ?? slot.game.externalId;
    const nodeId = `node_game_${rawIgdbId}_${stamp}_${index}`;
    const col = index % 4;
    const row = Math.floor(index / 4);
    const x = startPos.x + col * (nodeWidth + nodeGapX);
    const y = startPos.y + row * rowStride;

    nodes.push(buildNode(slot.game, nodeId, x, y));

    if (prevMainNodeId) {
      edges.push({
        id: `edge_${prevMainNodeId}_to_${nodeId}`,
        source: prevMainNodeId,
        target: nodeId,
        relationType: 'sequel',
        label: 'Sequel',
        animated: false
      });
    }
    prevMainNodeId = nodeId;

    if (includeVariantsAndDlcs) {
      const children = [...slot.variants, ...slot.addons];
      children.forEach((child, cIdx) => {
        const cid = child.game.igdbId ?? child.game.externalId;
        const childNodeId = `node_game_child_${cid}_${stamp}_${index}_${cIdx}`;
        const cx = x + cIdx * childGapX;
        const cy = y + childOffsetY;
        nodes.push(buildNode(child.game, childNodeId, cx, cy));
        edges.push({
          id: `edge_${nodeId}_to_${childNodeId}`,
          source: nodeId,
          target: childNodeId,
          relationType: child.relation === 'expansion' || child.relation === 'standalone_expansion' || child.relation === 'dlc' ? 'spinoff' : 'custom',
          label: child.relationLabel,
          animated: false
        });
      });
    }
  });

  return { nodes, edges };
}

/**
 * Smart Sync: Check TVMaze/TMDB for newly dropped seasons or updated episode titles,
 * and merge them into IndexedDB while strictly preserving all existing watch progress and notes.
 */
export async function syncMediaEpisodes(mediaItem: MediaItem): Promise<SyncResult> {
  if (!mediaItem || mediaItem.type !== 'tv' || !mediaItem.externalId) {
    return { hasUpdates: false, newEpisodesCount: 0, updatedTitlesCount: 0 };
  }

  try {
    const freshData = await fetchFullMediaDetails(mediaItem);
    const existingEpisodes = await getEpisodesForMedia(mediaItem.id);

    // Safeguard: If provider returned 0 episodes but existing episodes exist, abort update to prevent wiping library
    if ((!freshData.episodes || freshData.episodes.length === 0) && existingEpisodes.length > 0) {
      return { hasUpdates: false, mediaTitle: mediaItem.title, error: 'Provider returned 0 episodes; preserved existing episodes' };
    }

    const existingMap = new Map<string, EpisodeItem>();
    for (const ep of existingEpisodes) {
      existingMap.set(`${ep.seasonNumber}_${ep.episodeNumber}`, ep);
    }

    let newEpisodesCount = 0;
    let updatedTitlesCount = 0;
    let updatedAirstampsCount = 0;

    const mergedEpisodes: EpisodeItem[] = (freshData.episodes || []).map(freshEp => {
      const key = `${freshEp.seasonNumber}_${freshEp.episodeNumber}`;
      const existing = existingMap.get(key);

      if (existing) {
        // Check if title was updated from a generic placeholder to an official title
        if (existing.title !== freshEp.title && freshEp.title && !existing.title?.startsWith('Custom')) {
          updatedTitlesCount++;
        }
        // Check if airstamp was newly populated or updated
        if (freshEp.airstamp && freshEp.airstamp !== existing.airstamp) {
          updatedAirstampsCount++;
        }
        return {
          ...freshEp,
          id: existing.id,
          mediaId: mediaItem.id,
          // Strictly retain watched state and timestamp!
          isWatched: existing.isWatched,
          watchedAt: existing.watchedAt,
          // Update title, synopsis, and airstamp if newly published
          title: freshEp.title || existing.title,
          overview: freshEp.overview || existing.overview,
          airDate: freshEp.airDate || existing.airDate,
          airstamp: freshEp.airstamp || existing.airstamp,
          runtime: (freshEp.runtime && freshEp.runtime > 0) ? freshEp.runtime : (existing.runtime || null)
        };
      } else {
        // Completely new episode or newly dropped season!
        newEpisodesCount++;
        return {
          ...freshEp,
          id: `${mediaItem.id}_S${freshEp.seasonNumber}E${freshEp.episodeNumber}`,
          mediaId: mediaItem.id,
          isWatched: 0 as WatchedStatus,
          watchedAt: null
        };
      }
    });

    // Safeguard: If provider returned fewer episodes than already exist, preserve all existing episodes
    // and only merge updates/additions (never delete existing episodes during background/modal sync)
    const freshKeySet = new Set<string>();
    for (const freshEp of (freshData.episodes || [])) {
      freshKeySet.add(`${freshEp.seasonNumber}_${freshEp.episodeNumber}`);
    }
    for (const existingEp of existingEpisodes) {
      const key = `${existingEp.seasonNumber}_${existingEp.episodeNumber}`;
      if (!freshKeySet.has(key)) {
        mergedEpisodes.push(existingEp);
      }
    }
    mergedEpisodes.sort((a, b) => (a.seasonNumber - b.seasonNumber) || (a.episodeNumber - b.episodeNumber));

    const certificationUpdated = Boolean(freshData.media.certification && freshData.media.certification !== mediaItem.certification);
    const runtimeUpdated = Boolean(freshData.media.runtime && freshData.media.runtime !== mediaItem.runtime);
    const episodesChanged = newEpisodesCount > 0 || updatedTitlesCount > 0 || updatedAirstampsCount > 0;
    const hasUpdates = episodesChanged || certificationUpdated || runtimeUpdated;

    if (hasUpdates) {
      const updatedMedia: Partial<MediaItem> = {
        ...mediaItem,
        source: freshData.media.source || mediaItem.source,
        externalId: freshData.media.externalId || mediaItem.externalId,
        totalSeasons: Math.max(Number(freshData.media.totalSeasons) || 1, Number(mediaItem.totalSeasons) || 1),
        totalEpisodes: mergedEpisodes.length,
        airStatus: freshData.media.airStatus || mediaItem.airStatus,
        networkTimezone: freshData.media.networkTimezone || mediaItem.networkTimezone,
        schedule: freshData.media.schedule || mediaItem.schedule,
        runtime: freshData.media.runtime || mediaItem.runtime || null,
        certification: freshData.media.certification || mediaItem.certification || null,
        streamingProviders: (freshData.media.streamingProviders && freshData.media.streamingProviders.length > 0)
          ? freshData.media.streamingProviders
          : (mediaItem.streamingProviders || []),
        communityRating: freshData.media.communityRating !== undefined ? freshData.media.communityRating : mediaItem.communityRating,
        communityRatingCount: freshData.media.communityRatingCount !== undefined ? freshData.media.communityRatingCount : mediaItem.communityRatingCount,
        lastSyncedAt: new Date().toISOString()
      };
      // Only rewrite episodes in IndexedDB when episode rows actually changed
      await saveMediaItem(updatedMedia, episodesChanged ? mergedEpisodes : []);
    } else {
      const freshProviders = freshData.media.streamingProviders || [];
      const oldProviders = mediaItem.streamingProviders || [];
      const providersChanged = freshProviders.length !== oldProviders.length || JSON.stringify(freshProviders) !== JSON.stringify(oldProviders);

      if (
        (freshData.media.airStatus && freshData.media.airStatus !== mediaItem.airStatus) ||
        (freshData.media.networkTimezone && freshData.media.networkTimezone !== mediaItem.networkTimezone) ||
        (freshData.media.communityRating && freshData.media.communityRating !== mediaItem.communityRating) ||
        (freshData.media.certification && freshData.media.certification !== mediaItem.certification) ||
        (freshData.media.runtime && freshData.media.runtime !== mediaItem.runtime) ||
        providersChanged
      ) {
        await saveMediaItem({
          ...mediaItem,
          airStatus: freshData.media.airStatus || mediaItem.airStatus,
          networkTimezone: freshData.media.networkTimezone || mediaItem.networkTimezone,
          streamingProviders: freshProviders.length > 0 ? freshProviders : oldProviders,
          communityRating: freshData.media.communityRating || mediaItem.communityRating,
          communityRatingCount: freshData.media.communityRatingCount || mediaItem.communityRatingCount,
          runtime: freshData.media.runtime || mediaItem.runtime || null,
          certification: freshData.media.certification || mediaItem.certification || null
        }, []);
      }
      await touchMediaSyncedAt(mediaItem.id);
    }

    return {
      hasUpdates,
      newEpisodesCount,
      updatedTitlesCount,
      totalEpisodes: mergedEpisodes.length,
      mediaTitle: mediaItem.title,
      isCompletedWithNewEpisodes: ((mediaItem.status === 'completed' || mediaItem.status === 'caught_up') && newEpisodesCount > 0),
      previousStatus: mediaItem.status,
      ...(freshData.seasonFetchError ? { error: freshData.seasonFetchError } : {})
    };
  } catch (err: unknown) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    console.warn(`Failed to sync episodes for ${mediaItem.title}:`, err);
    return { hasUpdates: false, error: errorMessage, mediaTitle: mediaItem.title };
  }
}

/**
 * Refreshes TMDB movie details to check for newly scheduled digital/streaming dates
 * and active watch providers, updating the item in IndexedDB.
 */
export async function syncMovieStreamingDetails(
  movieItem: MediaItem,
  regionOverride?: string,
  apiKeyOverride?: string
): Promise<{ hasUpdates: boolean; updatedItem: MediaItem }> {
  if (!movieItem || movieItem.type !== 'movie') {
    return { hasUpdates: false, updatedItem: movieItem };
  }

  const apiKey = apiKeyOverride || (await getTmdbApiKey());
  const effectiveRegion = regionOverride || (await getEffectiveStreamingRegion());

  // 1. Try TMDB if API key is present
  let tmdbMovieId = movieItem.tmdbId || (movieItem.source === 'tmdb' ? movieItem.externalId : null);

  if (!tmdbMovieId && apiKey && (movieItem.imdbId || movieItem.title)) {
    try {
      if (movieItem.imdbId) {
        const findRes = await fetch(`${TMDB_BASE_URL}/find/${encodeURIComponent(movieItem.imdbId)}?api_key=${encodeURIComponent(apiKey)}&external_source=imdb_id`);
        if (findRes.ok) {
          const findData = await findRes.json();
          if (findData.movie_results?.[0]?.id) {
            tmdbMovieId = findData.movie_results[0].id;
          }
        }
      }
      if (!tmdbMovieId && movieItem.title) {
        const sRes = await fetch(`${TMDB_BASE_URL}/search/movie?query=${encodeURIComponent(movieItem.title)}&api_key=${encodeURIComponent(apiKey)}`);
        if (sRes.ok) {
          const sData = await sRes.json();
          if (sData.results?.[0]?.id) {
            tmdbMovieId = sData.results[0].id;
          }
        }
      }
    } catch {
      // Graceful fallback
    }
  }

  if (tmdbMovieId && apiKey) {
    try {
      const freshData = await fetchTMDBMovieDetails(tmdbMovieId, apiKey, movieItem, effectiveRegion);
      const fresh = freshData.media;

      let hasUpdates = false;
      if (fresh.digitalReleaseDate && fresh.digitalReleaseDate !== movieItem.digitalReleaseDate) {
        hasUpdates = true;
      }
      if (fresh.theatricalReleaseDate && fresh.theatricalReleaseDate !== movieItem.theatricalReleaseDate) {
        hasUpdates = true;
      }
      if (fresh.certification && fresh.certification !== movieItem.certification) {
        hasUpdates = true;
      }
      if (fresh.runtime && fresh.runtime !== movieItem.runtime) {
        hasUpdates = true;
      }
      const freshProviders = fresh.streamingProviders || [];
      const oldProviders = movieItem.streamingProviders || [];
      if (freshProviders.length !== oldProviders.length || JSON.stringify(freshProviders) !== JSON.stringify(oldProviders)) {
        hasUpdates = true;
      }

      const mergedItem: MediaItem = {
        ...movieItem,
        tmdbId: movieItem.tmdbId || tmdbMovieId,
        runtime: fresh.runtime || movieItem.runtime || null,
        certification: fresh.certification || movieItem.certification || null,
        theatricalReleaseDate: fresh.theatricalReleaseDate || movieItem.theatricalReleaseDate || null,
        digitalReleaseDate: fresh.digitalReleaseDate || movieItem.digitalReleaseDate || null,
        streamingProviders: fresh.streamingProviders || movieItem.streamingProviders || [],
        communityRating: fresh.communityRating !== undefined ? fresh.communityRating : movieItem.communityRating,
        communityRatingCount: fresh.communityRatingCount !== undefined ? fresh.communityRatingCount : movieItem.communityRatingCount,
        collectionId: fresh.collectionId || movieItem.collectionId || null,
        collectionName: fresh.collectionName || movieItem.collectionName || null,
        lastSyncedAt: new Date().toISOString()
      };

      const shouldPersist =
        hasUpdates ||
        (tmdbMovieId != null && String(movieItem.tmdbId ?? '') !== String(tmdbMovieId)) ||
        (mergedItem.collectionId !== (movieItem.collectionId ?? null)) ||
        (mergedItem.collectionName !== (movieItem.collectionName ?? null)) ||
        (mergedItem.communityRating !== movieItem.communityRating) ||
        (mergedItem.communityRatingCount !== movieItem.communityRatingCount);

      if (shouldPersist) {
        await saveMediaItem(mergedItem);
        return { hasUpdates, updatedItem: mergedItem };
      }

      await touchMediaSyncedAt(movieItem.id);
      return { hasUpdates: false, updatedItem: movieItem };
    } catch (err) {
      console.warn(`Failed to sync movie streaming details for ${movieItem.title}:`, err);
    }
  }

  // 2. Fallback to iTunes if TMDB key is missing or certification/runtime is missing
  if ((!movieItem.certification || !movieItem.runtime) && movieItem.title) {
    try {
      const itunesResults = await searchITunesMovies(movieItem.title);
      const match = itunesResults.find(r => r.title.toLowerCase() === movieItem.title.toLowerCase()) || itunesResults[0];
      if (match && (match.certification || match.runtime)) {
        const mergedItem: MediaItem = {
          ...movieItem,
          runtime: movieItem.runtime || match.runtime || null,
          certification: movieItem.certification || match.certification || null,
          lastSyncedAt: new Date().toISOString()
        };
        await saveMediaItem(mergedItem);
        return { hasUpdates: true, updatedItem: mergedItem };
      }
    } catch (err) {
      console.warn(`Failed to sync iTunes details for movie ${movieItem.title}:`, err);
    }
  }

  return { hasUpdates: false, updatedItem: movieItem };
}

export interface EligibleSyncOptions {
  forceAll?: boolean;
  cooldownDays?: number;
}

/**
 * Filter library items to find TV shows eligible for background or manual sync.
 */
export function getShowsEligibleForSync(
  items: MediaItem[],
  { forceAll = false, cooldownDays = 5 }: EligibleSyncOptions = {}
): MediaItem[] {
  const tvShows = (items || []).filter(m => m.type === 'tv' && m.externalId);
  if (forceAll) return tvShows;

  const cooldownMs = cooldownDays * 24 * 60 * 60 * 1000;
  const now = Date.now();

  return tvShows.filter(show => {
    // Dropped shows are skipped in automatic sync
    if (show.status === 'dropped') return false;

    // Active watching and caught-up shows are always eligible
    if (show.status === 'watching' || show.status === 'caught_up') return true;

    // Completed, Plan to Watch, and On Hold shows: sync if never synced or past cooldown
    if (!show.lastSyncedAt) return true;
    const lastSyncTime = new Date(show.lastSyncedAt).getTime();
    return (now - lastSyncTime) > cooldownMs;
  });
}

/**
 * Run a concurrent worker pool to sync multiple TV shows safely with rate limiting,
 * live progress reporting, and cancellation support.
 */
export async function runSyncQueue(
  shows: MediaItem[],
  options: SyncQueueOptions = {}
): Promise<SyncQueueResult> {
  const {
    concurrency = 2,
    delayMs = 250,
    onProgress,
    abortSignal
  } = options;

  let index = 0;
  let completed = 0;
  const total = shows.length;
  if (total === 0) {
    return { total: 0, completed: 0, updatedShows: [], isCancelled: false };
  }

  const updatedShows: Array<{ show: MediaItem; result: SyncResult }> = [];
  const workerCount = Math.min(concurrency || 2, total);

  const workers = Array.from({ length: workerCount }, async () => {
    while (index < total) {
      if (abortSignal?.aborted) break;

      const i = index++;
      const show = shows[i];

      let result: SyncResult | null = null;
      try {
        if (show.type === 'movie') {
          const movieRes = await syncMovieStreamingDetails(show);
          result = {
            hasUpdates: movieRes.hasUpdates,
            mediaTitle: show.title,
            newEpisodesCount: 0,
            updatedTitlesCount: movieRes.hasUpdates ? 1 : 0
          };
        } else {
          result = await syncMediaEpisodes(show);
        }
        if (result?.hasUpdates && ((result.newEpisodesCount ?? 0) > 0 || (result.updatedTitlesCount ?? 0) > 0 || result.hasUpdates)) {
          updatedShows.push({ show, result });
        }
      } catch (err) {
        console.warn(`Sync queue error on ${show.title}:`, err);
      }

      completed++;
      if (onProgress) {
        onProgress(completed, total, show, result, abortSignal?.aborted || false);
      }

      if (delayMs > 0 && !abortSignal?.aborted) {
        await new Promise(r => setTimeout(r, delayMs));
      }
    }
  });

  await Promise.all(workers);

  return {
    total,
    completed,
    updatedShows,
    isCancelled: abortSignal?.aborted || false
  };
}

/**
 * Refreshes streaming availability and release dates for a single MediaItem (Movie or TV show).
 */
export async function syncSingleMediaStreaming(
  mediaItem: MediaItem,
  region?: string,
  apiKeyOverride?: string
): Promise<{ hasUpdates: boolean; updatedItem: MediaItem }> {
  if (!mediaItem || (mediaItem.type !== 'movie' && mediaItem.type !== 'tv')) {
    return { hasUpdates: false, updatedItem: mediaItem };
  }

  const apiKey = apiKeyOverride || (await getTmdbApiKey());
  const effectiveRegion = region || (await getEffectiveStreamingRegion());

  if (mediaItem.type === 'movie') {
    if (mediaItem.source === 'tmdb' && mediaItem.externalId && apiKey) {
      return await syncMovieStreamingDetails(mediaItem, effectiveRegion, apiKey);
    }
    return { hasUpdates: false, updatedItem: mediaItem };
  }

  // TV show streaming refresh
  if (mediaItem.type === 'tv') {
    let tmdbShowId = mediaItem.tmdbId || (mediaItem.source === 'tmdb' ? mediaItem.externalId : null);

    // If show doesn't have tmdbId yet, attempt lookup via title or imdbId if TMDB key is present
    if (!tmdbShowId && apiKey) {
      try {
        if (mediaItem.imdbId) {
          const findRes = await fetch(`${TMDB_BASE_URL}/find/${encodeURIComponent(mediaItem.imdbId)}?api_key=${encodeURIComponent(apiKey)}&external_source=imdb_id`);
          if (findRes.ok) {
            const findData = await findRes.json();
            if (findData.tv_results?.[0]?.id) {
              tmdbShowId = findData.tv_results[0].id;
            }
          }
        }
        if (!tmdbShowId && mediaItem.title) {
          const sRes = await fetch(`${TMDB_BASE_URL}/search/tv?query=${encodeURIComponent(mediaItem.title)}&api_key=${encodeURIComponent(apiKey)}`);
          if (sRes.ok) {
            const sData = await sRes.json();
            if (sData.results?.[0]?.id) {
              tmdbShowId = sData.results[0].id;
            }
          }
        }
      } catch {
        // Fallback gracefully
      }
    }

    if (tmdbShowId && apiKey) {
      try {
        const res = await fetch(`${TMDB_BASE_URL}/tv/${tmdbShowId}/watch/providers?api_key=${encodeURIComponent(apiKey)}`);
        if (res.ok) {
          const data = await res.json();
          const rawWatchProviders = data.results as Parameters<typeof parseTMDBWatchProviders>[0];
          const newProviders = parseTMDBWatchProviders(rawWatchProviders, effectiveRegion);

          const oldProviders = mediaItem.streamingProviders || [];
          const hasUpdates =
            newProviders.length !== oldProviders.length ||
            JSON.stringify(newProviders) !== JSON.stringify(oldProviders);

          const updatedItem: MediaItem = {
            ...mediaItem,
            tmdbId: mediaItem.tmdbId || tmdbShowId,
            streamingProviders: newProviders,
            lastSyncedAt: new Date().toISOString()
          };

          if (hasUpdates || !mediaItem.tmdbId) {
            await saveMediaItem(updatedItem);
          }
          return { hasUpdates, updatedItem };
        }
      } catch (err) {
        console.warn(`Failed to fetch streaming providers for TV show ${mediaItem.title}:`, err);
      }
    }

    return { hasUpdates: false, updatedItem: mediaItem };
  }

  return { hasUpdates: false, updatedItem: mediaItem };
}

/**
 * Filter library items to find Movies and TV Shows eligible for streaming availability sync.
 */
export function getMediaEligibleForStreamingSync(items: MediaItem[]): MediaItem[] {
  return (items || []).filter(item => {
    if (item.type !== 'movie' && item.type !== 'tv') return false;
    return Boolean(item.externalId || item.tmdbId || item.title);
  });
}

/**
 * Run a concurrent worker pool to sync streaming providers & release dates for all titles.
 */
export async function runStreamingSyncQueue(
  items: MediaItem[],
  options: SyncQueueOptions = {}
): Promise<SyncQueueResult> {
  const {
    concurrency = 2,
    delayMs = 200,
    onProgress,
    abortSignal
  } = options;

  let index = 0;
  let completed = 0;
  const total = items.length;
  if (total === 0) {
    return { total: 0, completed: 0, updatedShows: [], isCancelled: false };
  }

  const effectiveRegion = options.region || (await getEffectiveStreamingRegion());
  const apiKey = await getTmdbApiKey();
  const updatedShows: Array<{ show: MediaItem; result: SyncResult }> = [];
  const workerCount = Math.min(concurrency || 2, total);

  const workers = Array.from({ length: workerCount }, async () => {
    while (index < total) {
      if (abortSignal?.aborted) break;

      const i = index++;
      const item = items[i];

      let result: SyncResult | null = null;
      try {
        const { hasUpdates, updatedItem } = await syncSingleMediaStreaming(item, effectiveRegion, apiKey);
        result = {
          hasUpdates,
          mediaTitle: item.title
        };
        if (hasUpdates) {
          updatedShows.push({ show: updatedItem, result });
        }
      } catch (err) {
        console.warn(`Streaming sync error on ${item.title}:`, err);
      }

      completed++;
      if (onProgress) {
        onProgress(completed, total, item, result, abortSignal?.aborted || false);
      }

      if (delayMs > 0 && !abortSignal?.aborted) {
        await new Promise(r => setTimeout(r, delayMs));
      }
    }
  });

  await Promise.all(workers);

  return {
    total,
    completed,
    updatedShows,
    isCancelled: abortSignal?.aborted || false
  };
}
