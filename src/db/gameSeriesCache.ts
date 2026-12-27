/**
 * Offline cache for IGDB game series (collections/franchises) and helper
 * persistence for game-specific user extras (playtime target & DLC checklist).
 *
 * Stored separately via the existing Dexie `settings` and `media` tables so
 * no schema version bump in `src/db/index.ts` is required.
 */

import { db, getSetting } from './index';
import { notifyLocalMutation } from '../services/cloudSync/merger';
import type { GamePlaytimeTarget, IGDBFranchiseDetail, MediaItem } from '../types';

export const IGDB_SERIES_CACHE_KEY = 'igdb_series_cache_v1';
export const IGDB_SERIES_CACHE_MAX_ENTRIES = 40;
export const IGDB_SERIES_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

type SeriesCacheMap = Record<string, IGDBFranchiseDetail>;

function buildCacheKey(kind: 'collection' | 'franchise', id: number | string): string {
  return `${kind}_${String(id)}`;
}

async function readCacheMap(): Promise<SeriesCacheMap> {
  const raw = await getSetting<SeriesCacheMap>(IGDB_SERIES_CACHE_KEY);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  return { ...raw };
}

/**
 * Retrieve a cached IGDB collection or franchise series entry.
 * Returns both the cached record and whether it is still fresh within the 24h TTL.
 */
export async function getCachedGameSeries(
  kind: 'collection' | 'franchise',
  id: number | string
): Promise<{ data: IGDBFranchiseDetail; isFresh: boolean } | null> {
  if (id == null || String(id).trim() === '') return null;
  const map = await readCacheMap();
  const entry = map[buildCacheKey(kind, id)];
  if (!entry || !Array.isArray(entry.games)) return null;

  const updatedMs = entry.updatedAt ? Date.parse(entry.updatedAt) : 0;
  const isFresh = Number.isFinite(updatedMs) && updatedMs > 0 && Date.now() - updatedMs < IGDB_SERIES_CACHE_TTL_MS;
  return { data: entry, isFresh };
}

/**
 * Save or update an IGDB collection or franchise in the offline cache,
 * capping storage to the 40 most recently updated entries.
 */
export async function saveCachedGameSeries(detail: IGDBFranchiseDetail): Promise<IGDBFranchiseDetail> {
  const stamped: IGDBFranchiseDetail = {
    ...detail,
    updatedAt: new Date().toISOString()
  };

  const map = await readCacheMap();
  map[buildCacheKey(detail.kind, detail.id)] = stamped;

  const keys = Object.keys(map);
  if (keys.length > IGDB_SERIES_CACHE_MAX_ENTRIES) {
    const sorted = keys.sort((a, b) => {
      const aTime = map[a]?.updatedAt ? Date.parse(map[a].updatedAt!) : 0;
      const bTime = map[b]?.updatedAt ? Date.parse(map[b].updatedAt!) : 0;
      return bTime - aTime;
    });
    const trimmed: SeriesCacheMap = {};
    for (const k of sorted.slice(0, IGDB_SERIES_CACHE_MAX_ENTRIES)) {
      trimmed[k] = map[k];
    }
    await db.settings.put({ key: IGDB_SERIES_CACHE_KEY, value: trimmed });
  } else {
    await db.settings.put({ key: IGDB_SERIES_CACHE_KEY, value: map });
  }

  return stamped;
}

/**
 * Persist user-owned game extras (target playtime playstyle and completed DLC IDs)
 * without touching unrelated tracking or metadata fields.
 */
export async function updateGameExtras(
  mediaId: string,
  updates: {
    playtimeTarget?: GamePlaytimeTarget;
    completedDlcIds?: number[];
    estimatedPlaytimeHours?: number | null;
  }
): Promise<MediaItem | null> {
  const media = await db.media.get(mediaId);
  if (!media || media.type !== 'game') return null;

  const patch: Partial<MediaItem> = {
    updatedAt: new Date().toISOString()
  };

  if (updates.playtimeTarget !== undefined) {
    patch.playtimeTarget = updates.playtimeTarget;
  }
  if (updates.completedDlcIds !== undefined) {
    patch.completedDlcIds = Array.from(
      new Set(
        updates.completedDlcIds
          .map(id => Number(id))
          .filter(id => Number.isFinite(id) && id > 0)
      )
    );
  }
  if (updates.estimatedPlaytimeHours !== undefined) {
    patch.estimatedPlaytimeHours = updates.estimatedPlaytimeHours;
  }

  await db.media.update(mediaId, patch);
  notifyLocalMutation();
  return (await db.media.get(mediaId)) || null;
}
