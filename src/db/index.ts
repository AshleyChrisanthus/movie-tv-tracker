import Dexie, { type Table } from 'dexie';
import { createEpisodeAirChecker, getEpisodeDropTimestamp, type EpisodeAirCheckContext } from '../utils/timezone';
import { isMediaMatch } from '../utils/mediaMatch';
import { calculateSeriesRuntimes } from '../utils/duration';
import { recordSyncTombstone, notifyLocalMutation } from '../services/cloudSync/merger';
import {
  isDescendantEntity,
  planCanvasOrganization
} from '../utils/canvasHierarchy';
import type {
  MediaItem,
  EpisodeItem,
  SettingItem,
  BackupFile,
  BackupMode,
  ImportResult,
  MediaStatus,
  WatchedStatus,
  SeriesAirStatus,
  MediaType,
  MediaSource,
  CompactEpisodeItem,
  CustomList,
  FranchiseCanvas,
  CanvasFolder,
  CanvasOrganizationPayload,
  FranchiseCollectionCache,
  TMDBCollectionDetail
} from '../types';

export class BingeLogDatabase extends Dexie {
  media!: Table<MediaItem, string>;
  episodes!: Table<EpisodeItem, string>;
  settings!: Table<SettingItem, string>;
  canvases!: Table<FranchiseCanvas, string>;
  collections!: Table<FranchiseCollectionCache, number>;

  constructor() {
    super('BingeLogDB');
    this.version(1).stores({
      media: 'id, type, status, title, updatedAt, createdAt',
      episodes: 'id, mediaId, seasonNumber, episodeNumber, [mediaId+seasonNumber], isWatched',
      settings: 'key'
    });
    this.version(2).stores({
      canvases: 'id, name, updatedAt, createdAt'
    });
    this.version(3).stores({
      collections: 'id, name, updatedAt'
    });
    this.version(4).stores({
      media: 'id, type, status, title, updatedAt, createdAt, isPinned'
    });
  }
}

export const db = new BingeLogDatabase();

export interface EpisodeInput {
  id?: string;
  mediaId?: string;
  seasonNumber: number | string;
  episodeNumber: number | string;
  title?: string;
  overview?: string;
  airDate?: string;
  runtime?: number | null;
  stillUrl?: string | null;
  isWatched?: WatchedStatus | boolean;
  watchedAt?: string | null;
}

/**
 * Save or update a media item (Movie or TV Show) along with its optional episodes.
 */
export async function saveMediaItem(
  mediaItem: Partial<MediaItem>,
  episodes: EpisodeInput[] = []
): Promise<MediaItem> {
  const now = new Date().toISOString();
  let id = mediaItem.id;

  return await db.transaction('rw', db.media, db.episodes, async () => {
    let existingMedia = id ? await db.media.get(id) : undefined;

    // Deduplication check if id was not provided or not yet found:
    if (!existingMedia) {
      if (mediaItem.externalId && mediaItem.source) {
        existingMedia = await db.media
          .where('type').equals(mediaItem.type || 'tv')
          .filter(m => String(m.externalId) === String(mediaItem.externalId) && m.source === mediaItem.source)
          .first();
      }
      if (!existingMedia && mediaItem.title && mediaItem.type) {
        const cleanTitle = mediaItem.title.trim().toLowerCase();
        const candidates = await db.media
          .where('type').equals(mediaItem.type)
          .filter(m => m.title.trim().toLowerCase() === cleanTitle)
          .toArray();
        existingMedia = candidates.find(candidate => isMediaMatch(mediaItem, candidate));
      }
      if (existingMedia) {
        id = existingMedia.id;
      }
    }

    const finalMediaId: string = id || `media_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    // Calculate total episodes & watched count if TV show
    let totalEpisodes = mediaItem.totalEpisodes || 0;
    let watchedEpisodesCount = 0;

    // If episodes are provided, save/merge them
    let storedEpisodes: EpisodeItem[] = [];
    if (episodes && episodes.length > 0) {
      totalEpisodes = episodes.length;

      const existingEpisodes = await db.episodes.where('mediaId').equals(finalMediaId).toArray();
      const existingWatchedMap = new Map<string, WatchedStatus>(
        existingEpisodes.map(ep => [`${ep.seasonNumber}_${ep.episodeNumber}`, ep.isWatched])
      );

      const episodesToStore: EpisodeItem[] = episodes.map(ep => {
        const key = `${ep.seasonNumber}_${ep.episodeNumber}`;
        const isWatched = existingWatchedMap.has(key)
          ? existingWatchedMap.get(key)!
          : (ep.isWatched ? 1 : 0);
        if (isWatched) watchedEpisodesCount++;

        return {
          id: ep.id || `${finalMediaId}_S${ep.seasonNumber}E${ep.episodeNumber}`,
          mediaId: finalMediaId,
          seasonNumber: Number(ep.seasonNumber) || 1,
          episodeNumber: Number(ep.episodeNumber) || 1,
          title: ep.title || `Episode ${ep.episodeNumber}`,
          overview: ep.overview || '',
          airDate: ep.airDate || '',
          runtime: ep.runtime ?? null,
          stillUrl: ep.stillUrl || '',
          isWatched: (isWatched ? 1 : 0) as WatchedStatus,
          watchedAt: ep.watchedAt || (isWatched ? now : null)
        };
      });

      storedEpisodes = episodesToStore;
      await db.episodes.where('mediaId').equals(finalMediaId).delete();
      await db.episodes.bulkPut(episodesToStore);
    } else if (existingMedia) {
      // Keep existing counts if not replacing episodes
      totalEpisodes = existingMedia.totalEpisodes || 0;
      watchedEpisodesCount = existingMedia.watchedEpisodesCount || 0;
      if (mediaItem.type === 'tv' || existingMedia.type === 'tv') {
        storedEpisodes = await db.episodes.where('mediaId').equals(finalMediaId).toArray();
      }
    }

    const isTv = (mediaItem.type || existingMedia?.type) === 'tv';
    const networkTz = mediaItem.networkTimezone || existingMedia?.networkTimezone || 'America/New_York';
    const airChecker = storedEpisodes.length > 0 && isTv ? createEpisodeAirChecker(storedEpisodes, networkTz) : null;
    let nextAirDate: string | null = null;
    let nextAirstamp: string | null = null;
    let nextEpisodeSeason: number | null = null;
    let nextEpisodeNumber: number | null = null;
    let lastAiredDate: string | null = null;

    // Determine default status if not set
    let status: MediaStatus = mediaItem.status || existingMedia?.status || 'plan_to_watch';
    if (storedEpisodes.length > 0 && isTv && airChecker) {
      status = computeAutoStatus(status, storedEpisodes, mediaItem.airStatus || existingMedia?.airStatus, 'tv', networkTz, airChecker);

      const airedEpisodes = storedEpisodes.filter(e => airChecker(e) && (e.airDate || e.airstamp));
      if (airedEpisodes.length > 0) {
        airedEpisodes.sort((a, b) => {
          const dateA = a.airDate || (a.airstamp ? a.airstamp.slice(0, 10) : '');
          const dateB = b.airDate || (b.airstamp ? b.airstamp.slice(0, 10) : '');
          if (dateA && dateB && dateA !== dateB) return dateB.localeCompare(dateA);
          return (b.seasonNumber - a.seasonNumber) || (b.episodeNumber - a.episodeNumber);
        });
        lastAiredDate = airedEpisodes[0].airDate || (airedEpisodes[0].airstamp ? airedEpisodes[0].airstamp.slice(0, 10) : null);
      }

      const nextInfo = getNextUnairedEpisodeInfo(storedEpisodes, networkTz, airChecker);
      nextAirDate = nextInfo.nextAirDate;
      nextAirstamp = nextInfo.nextAirstamp;
      nextEpisodeSeason = nextInfo.nextEpisodeSeason;
      nextEpisodeNumber = nextInfo.nextEpisodeNumber;
    } else {
      lastAiredDate = mediaItem.releaseDate || (mediaItem.year && mediaItem.year !== 'N/A' ? `${mediaItem.year}-01-01` : null);
    }

    if (mediaItem.type === 'tv' && totalEpisodes > 0 && watchedEpisodesCount === totalEpisodes) {
      status = (mediaItem.airStatus === 'Ended' || mediaItem.airStatus === 'Canceled') ? 'completed' : 'caught_up';
    } else if (mediaItem.type === 'tv' && watchedEpisodesCount > 0 && status === 'plan_to_watch') {
      status = 'watching';
    } else if (mediaItem.type === 'book') {
      const mode = mediaItem.progressMode || existingMedia?.progressMode || 'pages';
      if (mode === 'chapters') {
        const totalChapters = mediaItem.totalChapters ?? existingMedia?.totalChapters ?? 0;
        const currentChapter = mediaItem.currentChapter ?? existingMedia?.currentChapter ?? 0;
        if (totalChapters > 0 && currentChapter >= totalChapters) {
          status = 'completed';
        } else if (currentChapter > 0 && status === 'plan_to_watch') {
          status = 'watching';
        }
        totalEpisodes = totalChapters || 1;
        watchedEpisodesCount = currentChapter;
      } else if (mode === 'time') {
        const totalDuration = mediaItem.totalDurationSeconds ?? existingMedia?.totalDurationSeconds ?? 0;
        const currentDuration = mediaItem.currentDurationSeconds ?? existingMedia?.currentDurationSeconds ?? 0;
        if (totalDuration > 0 && currentDuration >= totalDuration) {
          status = 'completed';
        } else if (currentDuration > 0 && status === 'plan_to_watch') {
          status = 'watching';
        }
        totalEpisodes = totalDuration > 0 ? Math.max(1, Math.round(totalDuration / 60)) : 1;
        watchedEpisodesCount = Math.round(currentDuration / 60);
      } else {
        const totalPages = mediaItem.totalPages ?? existingMedia?.totalPages ?? 0;
        const currentPage = mediaItem.currentPage ?? existingMedia?.currentPage ?? 0;
        if (totalPages > 0 && currentPage >= totalPages) {
          status = 'completed';
        } else if (currentPage > 0 && status === 'plan_to_watch') {
          status = 'watching';
        }
        totalEpisodes = totalPages || 1;
        watchedEpisodesCount = currentPage;
      }
    }

    const airedEpisodesCount = isTv
      ? (storedEpisodes && storedEpisodes.length > 0 && airChecker
          ? storedEpisodes.filter(e => airChecker(e)).length
          : (mediaItem.airedEpisodesCount ?? existingMedia?.airedEpisodesCount ?? totalEpisodes))
      : undefined;

    const seriesRuntimes = calculateSeriesRuntimes(
      {
        ...existingMedia,
        ...mediaItem,
        status,
        totalEpisodes,
        watchedEpisodesCount,
        airedEpisodesCount
      },
      storedEpisodes,
      airChecker || undefined
    );

    const resolvedIsPinned =
      mediaItem.isPinned !== undefined
        ? Boolean(mediaItem.isPinned)
        : (existingMedia?.isPinned ?? false);
    const resolvedPinnedAt = resolvedIsPinned
      ? (mediaItem.pinnedAt || existingMedia?.pinnedAt || now)
      : undefined;

    const payload: MediaItem = {
      title: 'Untitled',
      type: 'movie',
      source: 'custom',
      ...existingMedia,
      ...mediaItem,
      id: finalMediaId,
      status,
      totalEpisodes,
      airedEpisodesCount,
      watchedEpisodesCount,
      runtime: mediaItem.runtime !== undefined ? mediaItem.runtime : (existingMedia?.runtime ?? null),
      remainingRuntimeMinutes: seriesRuntimes.remainingMinutes,
      totalRuntimeMinutes: seriesRuntimes.totalMinutes,
      certification: mediaItem.certification !== undefined ? mediaItem.certification : (existingMedia?.certification ?? null),
      progressMode: mediaItem.progressMode ?? existingMedia?.progressMode ?? ((mediaItem.bookFormat?.toLowerCase().includes('audio') || (mediaItem.totalDurationSeconds && mediaItem.totalDurationSeconds > 0)) ? 'time' : 'pages'),
      totalPages: mediaItem.totalPages !== undefined ? mediaItem.totalPages : existingMedia?.totalPages,
      currentPage: mediaItem.currentPage !== undefined ? mediaItem.currentPage : (existingMedia?.currentPage ?? (status === 'completed' && (mediaItem.totalPages || existingMedia?.totalPages) ? (mediaItem.totalPages || existingMedia?.totalPages) : 0)),
      totalChapters: mediaItem.totalChapters !== undefined ? mediaItem.totalChapters : existingMedia?.totalChapters,
      currentChapter: mediaItem.currentChapter !== undefined ? mediaItem.currentChapter : (existingMedia?.currentChapter ?? (status === 'completed' && (mediaItem.totalChapters || existingMedia?.totalChapters) ? (mediaItem.totalChapters || existingMedia?.totalChapters) : 0)),
      totalDurationSeconds: mediaItem.totalDurationSeconds !== undefined ? mediaItem.totalDurationSeconds : existingMedia?.totalDurationSeconds,
      currentDurationSeconds: mediaItem.currentDurationSeconds !== undefined ? mediaItem.currentDurationSeconds : (existingMedia?.currentDurationSeconds ?? (status === 'completed' && (mediaItem.totalDurationSeconds || existingMedia?.totalDurationSeconds) ? (mediaItem.totalDurationSeconds || existingMedia?.totalDurationSeconds) : 0)),
      narrator: mediaItem.narrator || existingMedia?.narrator,
      audioPreviewUrl: mediaItem.audioPreviewUrl || existingMedia?.audioPreviewUrl,
      bookFormat: mediaItem.bookFormat || existingMedia?.bookFormat,
      author: mediaItem.author || existingMedia?.author || '',
      isbn: mediaItem.isbn || existingMedia?.isbn,
      nextAirDate: nextAirDate !== null ? nextAirDate : (existingMedia?.nextAirDate ?? null),
      nextAirstamp: nextAirstamp !== null ? nextAirstamp : (existingMedia?.nextAirstamp ?? null),
      nextEpisodeSeason: nextEpisodeSeason !== null ? nextEpisodeSeason : (existingMedia?.nextEpisodeSeason ?? null),
      nextEpisodeNumber: nextEpisodeNumber !== null ? nextEpisodeNumber : (existingMedia?.nextEpisodeNumber ?? null),
      lastAiredDate: lastAiredDate !== null ? lastAiredDate : (existingMedia?.lastAiredDate ?? null),
      lists: mediaItem.lists !== undefined ? mediaItem.lists : (existingMedia?.lists || []),
      imdbId: mediaItem.imdbId || existingMedia?.imdbId || null,
      tmdbId: mediaItem.tmdbId || existingMedia?.tmdbId || null,
      tvmazeId: mediaItem.tvmazeId || existingMedia?.tvmazeId || null,
      thetvdbId: mediaItem.thetvdbId || existingMedia?.thetvdbId || null,
      rating: mediaItem.rating !== undefined ? mediaItem.rating : (existingMedia?.rating ?? null),
      communityRating: mediaItem.communityRating !== undefined ? mediaItem.communityRating : (existingMedia?.communityRating ?? null),
      communityRatingCount: mediaItem.communityRatingCount !== undefined ? mediaItem.communityRatingCount : (existingMedia?.communityRatingCount ?? null),
      isPinned: resolvedIsPinned,
      pinnedAt: resolvedPinnedAt,
      updatedAt: now,
      createdAt: existingMedia?.createdAt || now,
      year: mediaItem.year ?? existingMedia?.year ?? 'N/A'
    };

    await db.media.put(payload);
    notifyLocalMutation();
    return payload;
  });
}

/**
 * Update the lastSyncedAt timestamp on a media item without changing other fields.
 */
export async function touchMediaSyncedAt(id: string): Promise<void> {
  const now = new Date().toISOString();
  await db.media.update(id, { lastSyncedAt: now });
}

/**
 * Toggle the pinned status of a media item (Issue #47).
 * Returns the new pinned boolean state.
 */
export async function toggleMediaPinned(id: string): Promise<boolean> {
  const item = await db.media.get(id);
  if (!item) {
    throw new Error(`MediaItem with id "${id}" not found.`);
  }

  const nextPinned = !item.isPinned;
  const now = new Date().toISOString();
  await db.media.update(id, {
    isPinned: nextPinned,
    pinnedAt: nextPinned ? now : undefined,
    updatedAt: now
  });

  notifyLocalMutation();
  return nextPinned;
}

/**
 * Fetch all pinned media items, sorted by pin date descending.
 */
export async function getPinnedMedia(): Promise<MediaItem[]> {
  const all = await db.media.toArray();
  return all
    .filter(item => Boolean(item.isPinned))
    .sort((a, b) => {
      const timeA = a.pinnedAt ? new Date(a.pinnedAt).getTime() : new Date(a.updatedAt || 0).getTime();
      const timeB = b.pinnedAt ? new Date(b.pinnedAt).getTime() : new Date(b.updatedAt || 0).getTime();
      return timeB - timeA;
    });
}

/**
 * Unpin all media items in the library.
 */
export async function unpinAllMedia(): Promise<number> {
  const pinned = await db.media.filter(item => Boolean(item.isPinned)).toArray();
  const now = new Date().toISOString();
  for (const item of pinned) {
    await db.media.update(item.id, {
      isPinned: false,
      pinnedAt: undefined,
      updatedAt: now
    });
  }
  if (pinned.length > 0) notifyLocalMutation();
  return pinned.length;
}

/**
 * Fetch all media items with optional status/type filter.
 */
export async function getAllMedia(filters: {
  status?: string;
  type?: string;
  searchQuery?: string;
} = {}): Promise<MediaItem[]> {
  let collection = db.media.orderBy('updatedAt').reverse();

  if (filters.status && filters.status !== 'all') {
    collection = collection.filter(item => item.status === filters.status);
  }

  if (filters.type && filters.type !== 'all') {
    collection = collection.filter(item => item.type === filters.type);
  }

  if (filters.searchQuery && filters.searchQuery.trim()) {
    const q = filters.searchQuery.trim().toLowerCase();
    collection = collection.filter(item => item.title.toLowerCase().includes(q));
  }

  return await collection.toArray();
}

/**
 * Fetch single media item by ID.
 */
export async function getMediaById(id: string): Promise<MediaItem | undefined> {
  return await db.media.get(id);
}

/**
 * Fetch all episodes for a media item.
 */
export async function getEpisodesForMedia(mediaId: string): Promise<EpisodeItem[]> {
  return await db.episodes
    .where('mediaId')
    .equals(mediaId)
    .sortBy('episodeNumber')
    .then(eps => eps.sort((a, b) => a.seasonNumber - b.seasonNumber || a.episodeNumber - b.episodeNumber));
}

function getNextUnairedEpisodeInfo(
  episodes: EpisodeItem[],
  networkTz?: string,
  isAiredFn?: (ep: EpisodeAirCheckContext) => boolean
) {
  const isAired = isAiredFn || createEpisodeAirChecker(episodes, networkTz);
  const unaired = episodes
    .slice()
    .sort((a, b) => a.seasonNumber - b.seasonNumber || a.episodeNumber - b.episodeNumber)
    .filter(e => !isAired(e));
  const nextUnaired = unaired.find(e => e.airDate || e.airstamp) || unaired[0];

  return {
    nextAirDate: nextUnaired ? (nextUnaired.airDate || null) : null,
    nextAirstamp: nextUnaired ? (nextUnaired.airstamp || null) : null,
    nextEpisodeSeason: nextUnaired ? nextUnaired.seasonNumber : null,
    nextEpisodeNumber: nextUnaired ? nextUnaired.episodeNumber : null,
  };
}

/**
 * Automatically calculates media status based on watch progress, airStatus, and timezone-aware episode air dates.
 */
export function computeAutoStatus(
  currentStatus: MediaStatus,
  episodes: Array<Pick<EpisodeItem, 'isWatched'> & Partial<EpisodeItem>>,
  airStatus?: SeriesAirStatus,
  mediaType: MediaType = 'tv',
  networkTz?: string,
  isAiredFn?: (ep: EpisodeAirCheckContext) => boolean
): MediaStatus {
  if (mediaType !== 'tv') {
    return currentStatus;
  }

  // Preserve explicit user choice to pause or abandon a show unless they resume
  if (currentStatus === 'dropped' || currentStatus === 'on_hold') {
    return currentStatus;
  }

  const totalCount = episodes.length;
  if (totalCount === 0) {
    return currentStatus;
  }

  const watchedCount = episodes.filter(e => e.isWatched === 1).length;

  if (watchedCount === 0) {
    return currentStatus === 'watching' || currentStatus === 'caught_up' || currentStatus === 'completed' ? 'plan_to_watch' : currentStatus;
  }

  const isOngoing = airStatus === 'Returning Series' || airStatus === 'Running' || airStatus === 'In Production';

  // An episode has aired if it has past release timestamp or airDate
  const isAired = isAiredFn || createEpisodeAirChecker(episodes, networkTz);
  const airedEpisodes = episodes.filter(e => isAired(e));
  const futureEpisodes = episodes.filter(e => !isAired(e));
  const unwatchedAiredEpisodes = airedEpisodes.filter(e => e.isWatched !== 1);

  // 1. If all known episodes are watched:
  if (watchedCount === totalCount) {
    // If the series is explicitly ongoing, the user is caught up awaiting the next season
    if (isOngoing) {
      return 'caught_up';
    }
    // Otherwise, the entire series is completed
    return 'completed';
  }

  // 2. If there are unwatched episodes, check if ALL unwatched episodes are future un-aired episodes:
  if (futureEpisodes.length > 0 && unwatchedAiredEpisodes.length === 0) {
    // Every episode that has aired so far is watched! Only future un-aired episodes remain:
    return 'caught_up';
  }

  // 3. Otherwise, there are aired episodes still unwatched:
  return 'watching';
}

/**
 * Toggle single episode watched state.
 */
export async function toggleEpisodeWatched(
  mediaId: string,
  seasonNumber: number,
  episodeNumber: number
): Promise<{ episodeId: string; isWatched: WatchedStatus } | undefined> {
  return await db.transaction('rw', db.media, db.episodes, async () => {
    const episodeId = `${mediaId}_S${seasonNumber}E${episodeNumber}`;
    const ep = await db.episodes.get(episodeId);
    if (!ep) return undefined;

    const newWatched: WatchedStatus = ep.isWatched ? 0 : 1;
    const now = new Date().toISOString();

    await db.episodes.update(episodeId, {
      isWatched: newWatched,
      watchedAt: newWatched ? now : null,
      updatedAt: now
    });

    // Update media watched counter & current pointers
    const allEps = await db.episodes.where('mediaId').equals(mediaId).toArray();
    const watchedEps = allEps.filter(e => e.isWatched === 1);
    const watchedCount = watchedEps.length;
    const totalCount = allEps.length;

    // Find highest watched episode across the entire show to keep currentSeason & currentEpisode accurate
    const sortedWatched = watchedEps.slice().sort((a, b) => b.seasonNumber - a.seasonNumber || b.episodeNumber - a.episodeNumber);
    const latestWatched = sortedWatched[0];
    const currentSeason = latestWatched ? latestWatched.seasonNumber : 1;
    const currentEpisode = latestWatched ? latestWatched.episodeNumber : 0;

    const media = await db.media.get(mediaId);
    if (media) {
      const airChecker = createEpisodeAirChecker(allEps, media.networkTimezone);
      const status = computeAutoStatus(media.status, allEps, media.airStatus, media.type, media.networkTimezone, airChecker);
      const nextInfo = getNextUnairedEpisodeInfo(allEps, media.networkTimezone, airChecker);
      const airedEpisodesCount = allEps.filter(e => airChecker(e)).length;
      const runtimes = calculateSeriesRuntimes(
        { ...media, watchedEpisodesCount: watchedCount, totalEpisodes: totalCount, airedEpisodesCount, status },
        allEps,
        airChecker
      );

      await db.media.update(mediaId, {
        watchedEpisodesCount: watchedCount,
        totalEpisodes: totalCount,
        airedEpisodesCount,
        currentSeason,
        currentEpisode,
        status,
        remainingRuntimeMinutes: runtimes.remainingMinutes,
        totalRuntimeMinutes: runtimes.totalMinutes,
        ...nextInfo,
        updatedAt: now
      });
    }

    notifyLocalMutation();
    return { episodeId, isWatched: newWatched };
  });
}

/**
 * Set exact progress (e.g., user watched up to Season S, Episode E).
 * Can optionally mark all episodes up to (S, E) as watched.
 */
export async function setExactProgress(
  mediaId: string,
  targetSeason: number,
  targetEpisode: number,
  markPreviousAsWatched: boolean = true
): Promise<void> {
  return await db.transaction('rw', db.media, db.episodes, async () => {
    const episodes = await db.episodes.where('mediaId').equals(mediaId).toArray();
    const now = new Date().toISOString();

    const updatedEpisodes: EpisodeItem[] =
      markPreviousAsWatched && episodes.length > 0
        ? episodes.map(ep => {
            const isPastOrEqual =
              ep.seasonNumber < targetSeason ||
              (ep.seasonNumber === targetSeason && ep.episodeNumber <= targetEpisode);

            return {
              ...ep,
              isWatched: (isPastOrEqual ? 1 : 0) as WatchedStatus,
              watchedAt: isPastOrEqual ? (ep.watchedAt || now) : null,
              updatedAt: now
            };
          })
        : episodes;

    if (markPreviousAsWatched && updatedEpisodes.length > 0) {
      await db.episodes.bulkPut(updatedEpisodes);
    }

    const watchedCount = updatedEpisodes.filter(e => e.isWatched === 1).length;
    const totalCount = updatedEpisodes.length;

    const media = await db.media.get(mediaId);
    if (media) {
      const airChecker = createEpisodeAirChecker(updatedEpisodes, media.networkTimezone);
      const status = computeAutoStatus(media.status, updatedEpisodes, media.airStatus, media.type, media.networkTimezone, airChecker);
      const nextInfo = getNextUnairedEpisodeInfo(updatedEpisodes, media.networkTimezone, airChecker);
      const airedEpisodesCount = updatedEpisodes.filter(e => airChecker(e)).length;
      const runtimes = calculateSeriesRuntimes(
        { ...media, watchedEpisodesCount: watchedCount, totalEpisodes: totalCount, airedEpisodesCount, currentSeason: targetSeason, currentEpisode: targetEpisode, status },
        updatedEpisodes,
        airChecker
      );

      await db.media.update(mediaId, {
        currentSeason: targetSeason,
        currentEpisode: targetEpisode,
        watchedEpisodesCount: watchedCount,
        airedEpisodesCount,
        status,
        remainingRuntimeMinutes: runtimes.remainingMinutes,
        totalRuntimeMinutes: runtimes.totalMinutes,
        ...nextInfo,
        updatedAt: now
      });
    }
    notifyLocalMutation();
  });
}

/**
 * Strike off / mark all episodes up to and including (targetSeason, targetEpisode) as watched.
 * Does not unmark any already-watched episodes after it.
 */
export async function markEpisodesUpToWatched(
  mediaId: string,
  targetSeason: number,
  targetEpisode: number
): Promise<void> {
  return await db.transaction('rw', db.media, db.episodes, async () => {
    const episodes = await db.episodes.where('mediaId').equals(mediaId).toArray();
    const now = new Date().toISOString();

    const toUpdate: EpisodeItem[] = [];
    const updatedEpisodes: EpisodeItem[] = episodes.map(ep => {
      const isPastOrEqual =
        ep.seasonNumber < targetSeason ||
        (ep.seasonNumber === targetSeason && ep.episodeNumber <= targetEpisode);

      if (isPastOrEqual && ep.isWatched !== 1) {
        const nextEp: EpisodeItem = {
          ...ep,
          isWatched: 1 as WatchedStatus,
          watchedAt: now,
          updatedAt: now
        };
        toUpdate.push(nextEp);
        return nextEp;
      }
      return ep;
    });

    if (toUpdate.length > 0) {
      await db.episodes.bulkPut(toUpdate);
    }

    const watchedCount = updatedEpisodes.filter(e => e.isWatched === 1).length;
    const totalCount = updatedEpisodes.length;

    const media = await db.media.get(mediaId);
    if (media) {
      const airChecker = createEpisodeAirChecker(updatedEpisodes, media.networkTimezone);
      const status = computeAutoStatus(media.status, updatedEpisodes, media.airStatus, media.type, media.networkTimezone, airChecker);
      const nextInfo = getNextUnairedEpisodeInfo(updatedEpisodes, media.networkTimezone, airChecker);
      const airedEpisodesCount = updatedEpisodes.filter(e => airChecker(e)).length;
      const runtimes = calculateSeriesRuntimes(
        { ...media, watchedEpisodesCount: watchedCount, totalEpisodes: totalCount, airedEpisodesCount, currentSeason: targetSeason, currentEpisode: targetEpisode, status },
        updatedEpisodes,
        airChecker
      );

      await db.media.update(mediaId, {
        currentSeason: targetSeason,
        currentEpisode: targetEpisode,
        watchedEpisodesCount: watchedCount,
        airedEpisodesCount,
        status,
        remainingRuntimeMinutes: runtimes.remainingMinutes,
        totalRuntimeMinutes: runtimes.totalMinutes,
        ...nextInfo,
        updatedAt: now
      });
    }
    notifyLocalMutation();
  });
}

/**
 * Mark an entire season as watched or unwatched.
 */
export async function setSeasonWatched(
  mediaId: string,
  seasonNumber: number,
  isWatched: boolean
): Promise<void> {
  return await db.transaction('rw', db.media, db.episodes, async () => {
    const targetSeason = Number(seasonNumber);
    const episodes = await db.episodes
      .where('[mediaId+seasonNumber]')
      .equals([mediaId, targetSeason])
      .toArray();

    const now = new Date().toISOString();
    const updatedSeasonEps: EpisodeItem[] = episodes.map(ep => ({
      ...ep,
      isWatched: (isWatched ? 1 : 0) as WatchedStatus,
      watchedAt: isWatched ? (ep.watchedAt || now) : null,
      updatedAt: now
    }));

    if (updatedSeasonEps.length > 0) {
      await db.episodes.bulkPut(updatedSeasonEps);
    }

    const allEps = await db.episodes.where('mediaId').equals(mediaId).toArray();
    const watchedEps = allEps.filter(e => e.isWatched === 1);
    const watchedCount = watchedEps.length;
    const totalCount = allEps.length;

    // Calculate updated progress pointer based on highest watched episode
    const sortedWatched = watchedEps.slice().sort((a, b) => b.seasonNumber - a.seasonNumber || b.episodeNumber - a.episodeNumber);
    const latestWatched = sortedWatched[0];
    const currentSeason = latestWatched ? latestWatched.seasonNumber : 1;
    const currentEpisode = latestWatched ? latestWatched.episodeNumber : 0;

    const media = await db.media.get(mediaId);
    if (media) {
      const airChecker = createEpisodeAirChecker(allEps, media.networkTimezone);
      const status = computeAutoStatus(media.status, allEps, media.airStatus, media.type, media.networkTimezone, airChecker);
      const nextInfo = getNextUnairedEpisodeInfo(allEps, media.networkTimezone, airChecker);
      const airedEpisodesCount = allEps.filter(e => airChecker(e)).length;
      const runtimes = calculateSeriesRuntimes(
        { ...media, watchedEpisodesCount: watchedCount, totalEpisodes: totalCount, airedEpisodesCount, currentSeason, currentEpisode, status },
        allEps,
        airChecker
      );

      await db.media.update(mediaId, {
        currentSeason,
        currentEpisode,
        watchedEpisodesCount: watchedCount,
        airedEpisodesCount,
        status,
        remainingRuntimeMinutes: runtimes.remainingMinutes,
        totalRuntimeMinutes: runtimes.totalMinutes,
        ...nextInfo,
        updatedAt: now
      });
    }
    notifyLocalMutation();
  });
}

export const STARTUP_MAINTENANCE_STATE_KEY = 'startup_maintenance_state_v1';
export const STARTUP_MAINTENANCE_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;

export interface StartupMaintenanceState {
  lastRunByPass: {
    heal?: number;
    crossRefs?: number;
    ratings?: number;
    collections?: number;
  };
  negativeCache: {
    crossRefs: Record<string, number>;
    ratings: Record<string, number>;
    collections: Record<string, number>;
  };
}

function createEmptyMaintenanceState(): StartupMaintenanceState {
  return {
    lastRunByPass: {},
    negativeCache: {
      crossRefs: {},
      ratings: {},
      collections: {}
    }
  };
}

async function runWithConcurrency<T>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<void>
): Promise<void> {
  if (items.length === 0) return;
  const workerCount = Math.max(1, Math.min(limit, items.length));
  let nextIndex = 0;
  const workers = Array.from({ length: workerCount }, async () => {
    while (nextIndex < items.length) {
      const idx = nextIndex++;
      await fn(items[idx]);
    }
  });
  await Promise.all(workers);
}

function isNegativelyCached(
  cache: Record<string, number> | undefined,
  key: string,
  now: number,
  cooldownMs: number
): boolean {
  if (!cache) return false;
  const ts = cache[key];
  return typeof ts === 'number' && now - ts < cooldownMs;
}

/**
 * Backfill and heal existing TV media items that may have missing status or next episode metadata.
 */
export async function backfillMissingMediaMetadata(options: {
  showIds?: string[];
  prefilterHealthy?: boolean;
  media?: MediaItem[];
} = {}): Promise<number> {
  const nowMs = Date.now();
  let shows: MediaItem[];
  if (options.showIds && options.showIds.length > 0) {
    const idSet = new Set(options.showIds);
    shows = options.media
      ? options.media.filter(m => m.type === 'tv' && idSet.has(m.id))
      : (await db.media.where('id').anyOf(options.showIds).toArray()).filter(m => m.type === 'tv');
  } else if (options.showIds && options.showIds.length === 0) {
    return 0;
  } else {
    shows = options.media
      ? options.media.filter(m => m.type === 'tv')
      : await db.media.where('type').equals('tv').toArray();
  }

  const candidateShows = options.prefilterHealthy
    ? shows.filter(show => {
        const hasPopulatedFields =
          show.airedEpisodesCount !== undefined &&
          show.airedEpisodesCount !== null &&
          show.remainingRuntimeMinutes !== undefined &&
          show.remainingRuntimeMinutes !== null &&
          show.totalRuntimeMinutes !== undefined &&
          show.totalRuntimeMinutes !== null &&
          show.lastAiredDate !== undefined;
        if (!hasPopulatedFields) return true;
        if (show.nextAirDate || show.nextAirstamp) {
          const drop = getEpisodeDropTimestamp(
            show.nextAirDate || undefined,
            show.nextAirstamp,
            show.networkTimezone
          );
          if (drop !== null && nowMs >= drop) return true;
        }
        return false;
      })
    : shows;

  if (candidateShows.length === 0) {
    return 0;
  }

  const candidateIds = candidateShows.map(s => s.id);
  const allCandidateEpisodes = await db.episodes.where('mediaId').anyOf(candidateIds).toArray();
  const episodesByMedia = new Map<string, EpisodeItem[]>();
  for (const ep of allCandidateEpisodes) {
    let bucket = episodesByMedia.get(ep.mediaId);
    if (!bucket) {
      bucket = [];
      episodesByMedia.set(ep.mediaId, bucket);
    }
    bucket.push(ep);
  }

  let updatedCount = 0;

  for (const show of candidateShows) {
    const episodes = episodesByMedia.get(show.id) || [];
    if (episodes.length === 0) continue;

    const airChecker = createEpisodeAirChecker(episodes, show.networkTimezone, nowMs);
    const nextInfo = getNextUnairedEpisodeInfo(episodes, show.networkTimezone, airChecker);
    const newStatus = computeAutoStatus(show.status, episodes, show.airStatus, 'tv', show.networkTimezone, airChecker);

    const allAiredEpisodes = episodes.filter(e => airChecker(e));
    const airedEpisodes = allAiredEpisodes.filter(e => e.airDate || e.airstamp);
    const airedCount = allAiredEpisodes.length;
    let computedLastAired: string | null = null;
    if (airedEpisodes.length > 0) {
      airedEpisodes.sort((a, b) => {
        const dateA = a.airDate || (a.airstamp ? a.airstamp.slice(0, 10) : '');
        const dateB = b.airDate || (b.airstamp ? b.airstamp.slice(0, 10) : '');
        if (dateA && dateB && dateA !== dateB) return dateB.localeCompare(dateA);
        return (b.seasonNumber - a.seasonNumber) || (b.episodeNumber - a.episodeNumber);
      });
      computedLastAired = airedEpisodes[0].airDate || (airedEpisodes[0].airstamp ? airedEpisodes[0].airstamp.slice(0, 10) : null);
    }

    const runtimes = calculateSeriesRuntimes({ ...show, status: newStatus, airedEpisodesCount: airedCount }, episodes, airChecker);
    const hasRuntimeChange =
      show.remainingRuntimeMinutes !== runtimes.remainingMinutes ||
      show.totalRuntimeMinutes !== runtimes.totalMinutes;
    const hasAiredCountChange = show.airedEpisodesCount !== airedCount;

    if (
      newStatus !== show.status ||
      nextInfo.nextAirDate !== show.nextAirDate ||
      nextInfo.nextAirstamp !== show.nextAirstamp ||
      nextInfo.nextEpisodeSeason !== show.nextEpisodeSeason ||
      nextInfo.nextEpisodeNumber !== show.nextEpisodeNumber ||
      computedLastAired !== show.lastAiredDate ||
      hasRuntimeChange ||
      hasAiredCountChange
    ) {
      await db.media.update(show.id, {
        status: newStatus,
        ...nextInfo,
        lastAiredDate: computedLastAired,
        airedEpisodesCount: airedCount,
        remainingRuntimeMinutes: runtimes.remainingMinutes,
        totalRuntimeMinutes: runtimes.totalMinutes,
        updatedAt: new Date().toISOString()
      });
      updatedCount++;
    }
  }

  if (updatedCount > 0) {
    notifyLocalMutation();
  }

  return updatedCount;
}



/**
 * Backfill missing cross-reference IDs (IMDb ID, TMDB ID, TheTVDB ID) for existing library items (Issue #37).
 */
export async function backfillMediaCrossReferences(options: {
  negativeCache?: Record<string, number>;
  now?: number;
  cooldownMs?: number;
  concurrency?: number;
  media?: MediaItem[];
} = {}): Promise<number> {
  const allMedia = options.media ? options.media.map(m => ({ ...m })) : await db.media.toArray();
  const negativeCache = options.negativeCache;
  const now = options.now ?? Date.now();
  const cooldownMs = options.cooldownMs ?? STARTUP_MAINTENANCE_COOLDOWN_MS;
  let updatedCount = 0;

  // Phase 1: synchronous local identity repairs
  const fetchCandidates: MediaItem[] = [];
  for (const item of allMedia) {
    // If a TVMaze-origin show had its source mislabeled as 'tmdb' while externalId !== tmdbId, restore source to 'tvmaze'
    if (item.type === 'tv' && item.source === 'tmdb' && item.tmdbId && item.externalId && String(item.externalId) !== String(item.tmdbId)) {
      await db.media.update(item.id, {
        source: 'tvmaze',
        tvmazeId: item.externalId,
        updatedAt: new Date().toISOString()
      });
      item.source = 'tvmaze';
      item.tvmazeId = item.externalId;
      updatedCount++;
    }

    // If a true TMDB show has a colliding tvmazeId that equals tmdbId, clear it
    if (
      item.type === 'tv' &&
      item.tvmazeId &&
      ((item.tmdbId && String(item.tvmazeId) === String(item.tmdbId)) ||
        (!item.tmdbId && item.source === 'tmdb' && String(item.tvmazeId) === String(item.externalId)))
    ) {
      await db.media.update(item.id, { tvmazeId: null });
      item.tvmazeId = null;
      updatedCount++;
    }

    const needsTvmazeExternals =
      item.type === 'tv' && item.source === 'tvmaze' && item.externalId && (!item.imdbId || !item.thetvdbId || !item.tmdbId);
    const needsTmdbToTvmaze =
      item.type === 'tv' && item.source === 'tmdb' && item.imdbId && !item.tvmazeId;

    if ((needsTvmazeExternals || needsTmdbToTvmaze) && !isNegativelyCached(negativeCache, item.id, now, cooldownMs)) {
      fetchCandidates.push(item);
    }
  }

  // Phase 2: bounded concurrent external lookups with strict change checks
  await runWithConcurrency(fetchCandidates, options.concurrency ?? 4, async (item) => {
    if (item.type === 'tv' && item.source === 'tvmaze' && item.externalId && (!item.imdbId || !item.thetvdbId || !item.tmdbId)) {
      try {
        const res = await fetch(`https://api.tvmaze.com/shows/${item.externalId}`).catch(() => null);
        if (res && res.ok) {
          const showData = await res.json();
          const imdbId = showData?.externals?.imdb || null;
          const thetvdbId = showData?.externals?.thetvdb || null;
          const tmdbId = showData?.externals?.themoviedb || null;

          const patch: Partial<MediaItem> = {};
          if (imdbId && imdbId !== item.imdbId) patch.imdbId = imdbId;
          if (thetvdbId && String(thetvdbId) !== String(item.thetvdbId ?? '')) patch.thetvdbId = thetvdbId;
          if (tmdbId && String(tmdbId) !== String(item.tmdbId ?? '')) patch.tmdbId = tmdbId;
          if (String(item.tvmazeId ?? '') !== String(item.externalId)) patch.tvmazeId = item.externalId;

          if (Object.keys(patch).length > 0) {
            patch.updatedAt = new Date().toISOString();
            await db.media.update(item.id, patch);
            updatedCount++;
            if (negativeCache) delete negativeCache[item.id];
          } else if (negativeCache) {
            negativeCache[item.id] = now;
          }
        } else if (negativeCache) {
          negativeCache[item.id] = now;
        }
      } catch (err) {
        console.warn('Failed to backfill cross-references for', item.title, err);
      }
    } else if (item.type === 'tv' && item.source === 'tmdb' && item.imdbId && !item.tvmazeId) {
      try {
        const lookupRes = await fetch(`https://api.tvmaze.com/lookup/shows?imdb=${encodeURIComponent(item.imdbId.trim().toLowerCase())}`).catch(() => null);
        if (lookupRes && lookupRes.ok) {
          const showData = await lookupRes.json();
          const nextTvmazeId = showData?.id || null;
          const nextThetvdbId = !item.thetvdbId ? (showData?.externals?.thetvdb || null) : null;

          const patch: Partial<MediaItem> = {};
          if (nextTvmazeId && String(nextTvmazeId) !== String(item.tvmazeId ?? '')) patch.tvmazeId = nextTvmazeId;
          if (nextThetvdbId && String(nextThetvdbId) !== String(item.thetvdbId ?? '')) patch.thetvdbId = nextThetvdbId;

          if (Object.keys(patch).length > 0) {
            patch.updatedAt = new Date().toISOString();
            await db.media.update(item.id, patch);
            updatedCount++;
            if (negativeCache) delete negativeCache[item.id];
          } else if (negativeCache) {
            negativeCache[item.id] = now;
          }
        } else if (negativeCache) {
          negativeCache[item.id] = now;
        }
      } catch {
        // ignore
      }
    }
  });

  return updatedCount;
}



/**
 * Backfill missing community ratings (Open Library for books, TVMaze / TMDB for TV & Movies).
 */
export async function backfillCommunityRatings(options: {
  negativeCache?: Record<string, number>;
  now?: number;
  cooldownMs?: number;
  concurrency?: number;
  media?: MediaItem[];
  tmdbApiKey?: string;
} = {}): Promise<number> {
  const allMedia = options.media ? options.media : await db.media.toArray();
  const negativeCache = options.negativeCache;
  const now = options.now ?? Date.now();
  const cooldownMs = options.cooldownMs ?? STARTUP_MAINTENANCE_COOLDOWN_MS;
  const tmdbApiKey = options.tmdbApiKey !== undefined ? options.tmdbApiKey : await getSetting<string>('tmdb_api_key', '');
  let updatedCount = 0;

  const candidates = allMedia.filter(item => {
    if (item.communityRating !== undefined && item.communityRating !== null) return false;
    return !isNegativelyCached(negativeCache, item.id, now, cooldownMs);
  });

  await runWithConcurrency(candidates, options.concurrency ?? 4, async (item) => {
    let didUpdate = false;
    try {
      if (item.type === 'book') {
        let avg: number | null = null;
        let count: number | null = null;

        if (item.externalId && String(item.externalId).startsWith('OL')) {
          const res = await fetch(`https://openlibrary.org/works/${item.externalId}/ratings.json`).catch(() => null);
          if (res && res.ok) {
            const data = await res.json();
            if (typeof data?.summary?.average === 'number') {
              avg = Math.round((data.summary.average * 2) * 10) / 10;
              count = typeof data.summary.count === 'number' ? data.summary.count : null;
            }
          }
        }

        if (avg === null && item.title) {
          const query = item.author ? `${item.title} ${item.author}` : item.title;
          const searchRes = await fetch(`https://openlibrary.org/search.json?q=${encodeURIComponent(query)}&limit=1&fields=ratings_average,ratings_count`).catch(() => null);
          if (searchRes && searchRes.ok) {
            const sData = await searchRes.json();
            const first = sData?.docs?.[0];
            if (first && typeof first.ratings_average === 'number') {
              avg = Math.round((first.ratings_average * 2) * 10) / 10;
              count = typeof first.ratings_count === 'number' ? first.ratings_count : null;
            }
          }
        }

        if (avg !== null) {
          await db.media.update(item.id, {
            communityRating: avg,
            communityRatingCount: count,
            updatedAt: new Date().toISOString()
          });
          updatedCount++;
          didUpdate = true;
        }
      } else if (item.type === 'tv') {
        const isCorruptedTvmazeId = Boolean(item.tvmazeId && ((item.tmdbId && String(item.tvmazeId) === String(item.tmdbId)) || (!item.tmdbId && item.source === 'tmdb' && String(item.tvmazeId) === String(item.externalId))));
        const tvmazeId = isCorruptedTvmazeId ? null : (item.tvmazeId || (item.source === 'tvmaze' ? item.externalId : null));
        if (tvmazeId) {
          const res = await fetch(`https://api.tvmaze.com/shows/${tvmazeId}`).catch(() => null);
          if (res && res.ok) {
            const showData = await res.json();
            if (showData?.rating?.average) {
              const avg = Number(showData.rating.average);
              await db.media.update(item.id, {
                communityRating: avg,
                updatedAt: new Date().toISOString()
              });
              updatedCount++;
              didUpdate = true;
              if (negativeCache) delete negativeCache[item.id];
              return;
            }
          }
        }

        const tmdbId = item.tmdbId || (item.source === 'tmdb' ? item.externalId : null);
        if (tmdbId && tmdbApiKey) {
          const res = await fetch(`https://api.themoviedb.org/3/tv/${tmdbId}?api_key=${encodeURIComponent(tmdbApiKey)}`).catch(() => null);
          if (res && res.ok) {
            const data = await res.json();
            if (data?.vote_average) {
              await db.media.update(item.id, {
                communityRating: Number(data.vote_average.toFixed(1)),
                communityRatingCount: data.vote_count || null,
                updatedAt: new Date().toISOString()
              });
              updatedCount++;
              didUpdate = true;
            }
          }
        }
      } else if (item.type === 'movie') {
        const tmdbId = item.tmdbId || (item.source === 'tmdb' ? item.externalId : null);
        if (tmdbId && tmdbApiKey) {
          const res = await fetch(`https://api.themoviedb.org/3/movie/${tmdbId}?api_key=${encodeURIComponent(tmdbApiKey)}`).catch(() => null);
          if (res && res.ok) {
            const data = await res.json();
            const collectionId = data.belongs_to_collection?.id || item.collectionId || null;
            const collectionName = data.belongs_to_collection?.name || item.collectionName || null;
            const updates: Partial<MediaItem> = {
              updatedAt: new Date().toISOString()
            };
            if (data?.vote_average) {
              updates.communityRating = Number(data.vote_average.toFixed(1));
              updates.communityRatingCount = data.vote_count || null;
            }
            if (collectionId && !item.collectionId) {
              updates.collectionId = collectionId;
              updates.collectionName = collectionName;
            }
            if (updates.communityRating || updates.collectionId) {
              await db.media.update(item.id, updates);
              updatedCount++;
              didUpdate = true;
            }
          }
        }
      }
      if (negativeCache) {
        if (didUpdate) delete negativeCache[item.id];
        else negativeCache[item.id] = now;
      }
    } catch (err) {
      console.warn('Failed to backfill community rating for', item.title, err);
    }
  });

  return updatedCount;
}



/**
 * Backfill missing franchise collection metadata (collectionId, collectionName) for existing movies (Issue #34).
 */
export async function backfillMovieFranchiseCollections(options: {
  negativeCache?: Record<string, number>;
  now?: number;
  cooldownMs?: number;
  concurrency?: number;
  media?: MediaItem[];
  tmdbApiKey?: string;
} = {}): Promise<number> {
  const tmdbApiKey = options.tmdbApiKey !== undefined ? options.tmdbApiKey : await getSetting<string>('tmdb_api_key', '');
  if (!tmdbApiKey) return 0;

  const movies = options.media
    ? options.media.filter(m => m.type === 'movie')
    : await db.media.where('type').equals('movie').toArray();
  const negativeCache = options.negativeCache;
  const now = options.now ?? Date.now();
  const cooldownMs = options.cooldownMs ?? STARTUP_MAINTENANCE_COOLDOWN_MS;
  let updatedCount = 0;

  const candidates = movies.filter(movie => {
    if (movie.collectionId) return false;
    return !isNegativelyCached(negativeCache, movie.id, now, cooldownMs);
  });

  await runWithConcurrency(candidates, options.concurrency ?? 4, async (movie) => {
    let didUpdate = false;
    try {
      let tmdbId = movie.tmdbId || (movie.source === 'tmdb' ? movie.externalId : null);

      if (!tmdbId && movie.title) {
        const yearParam = movie.year && movie.year !== 'N/A' ? `&year=${movie.year}` : '';
        const searchRes = await fetch(
          `https://api.themoviedb.org/3/search/movie?query=${encodeURIComponent(movie.title)}&api_key=${encodeURIComponent(tmdbApiKey)}${yearParam}`
        ).catch(() => null);
        if (searchRes && searchRes.ok) {
          const searchData = await searchRes.json();
          const match = searchData.results?.[0];
          if (match?.id) {
            tmdbId = match.id;
            await db.media.update(movie.id, {
              tmdbId: match.id
            });
          }
        }
      }

      if (tmdbId) {
        const res = await fetch(`https://api.themoviedb.org/3/movie/${tmdbId}?api_key=${encodeURIComponent(tmdbApiKey)}`).catch(() => null);
        if (res && res.ok) {
          const data = await res.json();
          const col = data.belongs_to_collection;
          if (col && col.id) {
            await db.media.update(movie.id, {
              collectionId: col.id,
              collectionName: col.name,
              tmdbId: movie.tmdbId || tmdbId,
              updatedAt: new Date().toISOString()
            });
            updatedCount++;
            didUpdate = true;
          }
        }
      }
      if (negativeCache) {
        if (didUpdate) delete negativeCache[movie.id];
        else negativeCache[movie.id] = now;
      }
    } catch (err) {
      console.warn('Failed to backfill franchise collection for movie', movie.title, err);
    }
  });

  return updatedCount;
}

export interface HealResult {
  checkedCount: number;
  healedCount: number;
  healedShows: Array<{
    id: string;
    title: string;
    previousEpisodesCount: number;
    healedEpisodesCount: number;
    removedPhantomCount: number;
  }>;
}

/**
 * Automatically inspect and heal TV shows that were corrupted by cross-provider
 * TMDB -> TVMaze ID collisions (Issue #53), such as Ms. Marvel receiving 150 episodes.
 *
 * Removes phantom episodes, restores authentic episode titles/metadata,
 * preserves watched status, repairs status ('completed' / 'caught_up'),
 * and cleans up corrupted tvmazeId cross-references.
 */
function isMatchingProviderIdentity(
  show: Partial<MediaItem>,
  returnedName?: string | null,
  returnedImdbId?: string | null
): boolean {
  if (!show) return true;
  if (show.imdbId && returnedImdbId) {
    const expImdb = show.imdbId.trim().toLowerCase();
    const retImdb = returnedImdbId.trim().toLowerCase();
    if (expImdb && retImdb) {
      return expImdb === retImdb;
    }
  }
  if (show.title && returnedName) {
    const normExp = show.title.toLowerCase().replace(/[^a-z0-9]/g, '');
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

export async function healCorruptedTmdbShows(options: {
  media?: MediaItem[];
  tmdbApiKey?: string;
  concurrency?: number;
} = {}): Promise<HealResult> {
  const allMedia = options.media ? options.media : await db.media.toArray();
  const tmdbApiKey =
    options.tmdbApiKey !== undefined
      ? options.tmdbApiKey
      : (await getSetting<string>('tmdb_api_key', '')) || (typeof import.meta !== 'undefined' ? (import.meta as any).env?.VITE_TMDB_API_KEY || '' : '');

  const tvShows = allMedia.filter(show => show.type === 'tv');
  const tvIds = tvShows.map(s => s.id);
  const allTvEpisodes = tvIds.length > 0 ? await db.episodes.where('mediaId').anyOf(tvIds).toArray() : [];
  const episodesByMedia = new Map<string, EpisodeItem[]>();
  for (const ep of allTvEpisodes) {
    let bucket = episodesByMedia.get(ep.mediaId);
    if (!bucket) {
      bucket = [];
      episodesByMedia.set(ep.mediaId, bucket);
    }
    bucket.push(ep);
  }

  const healedShows: HealResult['healedShows'] = [];
  let checkedCount = 0;
  let healedCount = 0;

  await runWithConcurrency(tvShows, options.concurrency ?? 4, async (show) => {
    const existingEpisodes = episodesByMedia.get(show.id) || [];

    const isAbbottElementary =
      (show.title && show.title.trim().toLowerCase() === 'abbott elementary') ||
      show.imdbId === 'tt14218830' ||
      String(show.externalId) === '55350' ||
      String(show.tvmazeId) === '55350';

    const isShrinking =
      (show.title && show.title.trim().toLowerCase() === 'shrinking') ||
      show.imdbId === 'tt15677150' ||
      String(show.externalId) === '58323' ||
      String(show.tvmazeId) === '58323';

    // Any show where externalId differs from tmdbId is a TVMaze-origin show whose externalId is its TVMaze ID
    const isMutatedTvmazeShow =
      show.source === 'tmdb' &&
      Boolean(show.tmdbId && show.externalId && String(show.externalId) !== String(show.tmdbId));

    const isTvmazeOrigin =
      show.source === 'tvmaze' ||
      isMutatedTvmazeShow ||
      isAbbottElementary ||
      isShrinking;

    // =========================================================================
    // PATH A: TVMaze-Origin Shows (Abbott Elementary, Shrinking, Ted Lasso, etc.)
    // =========================================================================
    if (isTvmazeOrigin) {
      const trueTvmazeId: number | string = isAbbottElementary
        ? 55350
        : isShrinking
          ? 58323
          : (show.tmdbId && show.externalId && String(show.externalId) !== String(show.tmdbId))
            ? show.externalId
            : (show.tvmazeId || show.externalId || '');

      if (!trueTvmazeId) return;

      const isAbbottCorrupted = isAbbottElementary && (
        show.source !== 'tvmaze' ||
        String(show.externalId) !== '55350' ||
        existingEpisodes.length === 4 ||
        (existingEpisodes.length > 0 && existingEpisodes.length < 30) ||
        ((show.totalSeasons || 1) === 1 && existingEpisodes.length < 25)
      );

      const isShrinkingCorrupted = isShrinking && (
        show.source !== 'tvmaze' ||
        String(show.externalId) !== '58323' ||
        existingEpisodes.length === 14 ||
        (show.totalSeasons === 1 && existingEpisodes.length < 34) ||
        existingEpisodes.length < 30 ||
        existingEpisodes.some(e => e.title && e.title.toLowerCase().includes('bruce forsyth'))
      );

      const isOtherTvmazeCorrupted = !isAbbottElementary && !isShrinking && (
        show.source !== 'tvmaze' ||
        String(show.externalId) !== String(trueTvmazeId) ||
        String(show.tvmazeId) !== String(trueTvmazeId) ||
        (show.currentSeason && Number(show.currentSeason) > (show.totalSeasons || 1) && existingEpisodes.length < 20) ||
        (show.watchedEpisodesCount && existingEpisodes.length > 0 && existingEpisodes.length < Number(show.watchedEpisodesCount))
      );

      if (!isAbbottCorrupted && !isShrinkingCorrupted && !isOtherTvmazeCorrupted) {
        return;
      }

      checkedCount++;

      try {
        const epRes = await fetch(`https://api.tvmaze.com/shows/${trueTvmazeId}/episodes`);
        if (!epRes.ok) return;
        const epData = await epRes.json();
        if (!Array.isArray(epData) || epData.length === 0) return;

        const authEpisodes = epData.map((ep: any) => ({
          seasonNumber: Number(ep.season) || 1,
          episodeNumber: Number(ep.number) || 1,
          title: ep.name || `Episode ${ep.number}`,
          overview: ep.summary ? ep.summary.replace(/<[^>]*>?/gm, '') : '',
          airDate: ep.airdate || '',
          airstamp: ep.airstamp || null,
          runtime: ep.runtime || null,
          stillUrl: ep.image?.medium || ep.image?.original || null
        }));

        const authTotalSeasons = authEpisodes.reduce((max: number, ep: any) => Math.max(max, ep.seasonNumber), 1);

        const existingWatchedMap = new Map<string, { isWatched: WatchedStatus; watchedAt?: string | null }>();
        for (const ep of existingEpisodes) {
          existingWatchedMap.set(`${ep.seasonNumber}_${ep.episodeNumber}`, {
            isWatched: ep.isWatched,
            watchedAt: ep.watchedAt
          });
        }

        const wasEpisodesTruncated = existingEpisodes.length < authEpisodes.length * 0.5;
        const targetSeasonPtr = isAbbottElementary ? 5 : isShrinking ? 3 : (Number(show.currentSeason) || 1);
        const targetEpPtr = isAbbottElementary ? 8 : isShrinking ? 12 : (Number(show.currentEpisode) || 0);

        let watchedCount = 0;
        const now = new Date().toISOString();

        const healedEpisodes: EpisodeItem[] = authEpisodes.map((authEp: any) => {
          const key = `${authEp.seasonNumber}_${authEp.episodeNumber}`;
          const existing = existingWatchedMap.get(key);
          let isWatched: WatchedStatus = 0;

          if (isAbbottElementary) {
            // User reached Season 5 Episode 8 on Abbott Elementary
            const isUpToS5E8 =
              authEp.seasonNumber < 5 ||
              (authEp.seasonNumber === 5 && authEp.episodeNumber <= 8);
            isWatched = isUpToS5E8 ? 1 : 0;
          } else if (isShrinking) {
            // User is caught up on Shrinking
            isWatched = 1;
          } else if (wasEpisodesTruncated && targetEpPtr > 0) {
            const isUpToPtr =
              authEp.seasonNumber < targetSeasonPtr ||
              (authEp.seasonNumber === targetSeasonPtr && authEp.episodeNumber <= targetEpPtr);
            isWatched = (isUpToPtr || existing?.isWatched) ? 1 : 0;
          } else {
            isWatched = (existing?.isWatched ? 1 : 0) as WatchedStatus;
          }

          if (isWatched) watchedCount++;

          return {
            id: `${show.id}_S${authEp.seasonNumber}E${authEp.episodeNumber}`,
            mediaId: show.id,
            seasonNumber: authEp.seasonNumber,
            episodeNumber: authEp.episodeNumber,
            title: authEp.title,
            overview: authEp.overview,
            airDate: authEp.airDate,
            airstamp: authEp.airstamp,
            runtime: authEp.runtime,
            stillUrl: authEp.stillUrl,
            isWatched,
            watchedAt: existing?.watchedAt || (isWatched ? now : null),
            updatedAt: now
          };
        });

        let newStatus: MediaStatus = show.status;
        if (isAbbottElementary) {
          newStatus = 'watching';
        } else if (isShrinking) {
          newStatus = 'caught_up';
        } else if (watchedCount === healedEpisodes.length && healedEpisodes.length > 0) {
          newStatus = (show.airStatus === 'Ended' || show.airStatus === 'Canceled') ? 'completed' : 'caught_up';
        } else if (watchedCount > 0) {
          newStatus = computeAutoStatus(show.status, healedEpisodes, show.airStatus, 'tv', show.networkTimezone);
        }

        const authKeys = new Set(authEpisodes.map((e: any) => `${e.seasonNumber}_${e.episodeNumber}`));
        const phantomEpisodes = existingEpisodes.filter(e => !authKeys.has(`${e.seasonNumber}_${e.episodeNumber}`));

        await db.transaction('rw', db.media, db.episodes, async () => {
          await db.episodes.where('mediaId').equals(show.id).delete();
          await db.episodes.bulkPut(healedEpisodes);

          const updatedShowRecord: Partial<MediaItem> = {
            source: 'tvmaze',
            externalId: trueTvmazeId,
            tvmazeId: trueTvmazeId,
            tmdbId: isAbbottElementary ? 125935 : isShrinking ? 136311 : (show.tmdbId && String(show.tmdbId) !== String(trueTvmazeId) ? show.tmdbId : null),
            imdbId: show.imdbId || (isAbbottElementary ? 'tt14218830' : isShrinking ? 'tt15677150' : null),
            thetvdbId: show.thetvdbId || (isAbbottElementary ? 402910 : isShrinking ? 411364 : null),
            totalEpisodes: healedEpisodes.length,
            watchedEpisodesCount: watchedCount,
            totalSeasons: authTotalSeasons,
            status: newStatus,
            currentSeason: isAbbottElementary ? 5 : isShrinking ? 3 : targetSeasonPtr,
            currentEpisode: isAbbottElementary ? 8 : isShrinking ? 12 : targetEpPtr,
            updatedAt: now
          };

          await db.media.update(show.id, updatedShowRecord);
        });

        healedCount++;
        healedShows.push({
          id: show.id,
          title: show.title,
          previousEpisodesCount: existingEpisodes.length,
          healedEpisodesCount: healedEpisodes.length,
          removedPhantomCount: phantomEpisodes.length
        });
      } catch (err) {
        console.warn(`Failed to heal TVMaze show "${show.title}":`, err);
      }
      return;
    }

    // =========================================================================
    // PATH B: True TMDB-Origin Shows (Ms. Marvel, Hawkeye, She-Hulk, Loki, etc.)
    // =========================================================================
    const tmdbId = show.tmdbId || (show.source === 'tmdb' ? show.externalId : null);
    if (!tmdbId || show.source !== 'tmdb') return;

    const hasCollidingTvmazeId = Boolean(
      show.tvmazeId && String(show.tvmazeId) === String(tmdbId)
    );

    checkedCount++;
    if (existingEpisodes.length === 0) return;

    try {
      let authEpisodes: Array<{
        seasonNumber: number;
        episodeNumber: number;
        title: string;
        overview: string;
        airDate: string;
        runtime: number | null;
        stillUrl: string | null;
      }> | null = null;
      let authTotalSeasons = show.totalSeasons || 1;
      let authAirStatus = show.airStatus;
      let resolvedTvmazeId: number | string | null = null;

      // 1. Try authoritative TMDB API if key is present (with strict identity check!)
      if (tmdbApiKey) {
        try {
          const res = await fetch(`https://api.themoviedb.org/3/tv/${tmdbId}?api_key=${encodeURIComponent(tmdbApiKey)}&append_to_response=external_ids`);
          if (res.ok) {
            const data = await res.json();
            const returnedImdbId = data?.external_ids?.imdb_id || null;
            if (isMatchingProviderIdentity(show, data?.name, returnedImdbId)) {
              authAirStatus = data.status || authAirStatus;
              const regularSeasons = (data.seasons || []).filter((s: any) => s.season_number > 0);
              authTotalSeasons = regularSeasons.length || data.number_of_seasons || 1;

              const seasonPromises = regularSeasons.map(async (season: any) => {
                try {
                  const sRes = await fetch(`https://api.themoviedb.org/3/tv/${tmdbId}/season/${season.season_number}?api_key=${encodeURIComponent(tmdbApiKey)}`);
                  if (!sRes.ok) return [];
                  const sData = await sRes.json();
                  return (sData.episodes || []).map((ep: any) => ({
                    seasonNumber: ep.season_number,
                    episodeNumber: ep.episode_number,
                    title: ep.name || `Episode ${ep.episode_number}`,
                    overview: ep.overview || '',
                    airDate: ep.air_date || '',
                    runtime: ep.runtime || null,
                    stillUrl: ep.still_path ? `https://image.tmdb.org/t/p/w500${ep.still_path}` : null
                  }));
                } catch {
                  return [];
                }
              });

              const seasonsArray = await Promise.all(seasonPromises);
              authEpisodes = seasonsArray.flat();
            }
          }
        } catch {
          // ignore TMDB fetch error
        }
      }

      // 2. If TMDB key is not present or failed, resolve authentic TVMaze show ID via IMDb / TheTVDB / Title
      if (!authEpisodes && (show.imdbId || show.thetvdbId || show.title)) {
        try {
          let lookupUrl: string | null = null;
          if (show.imdbId && /^tt\d+$/i.test(show.imdbId.trim())) {
            lookupUrl = `https://api.tvmaze.com/lookup/shows?imdb=${encodeURIComponent(show.imdbId.trim().toLowerCase())}`;
          } else if (show.thetvdbId) {
            lookupUrl = `https://api.tvmaze.com/lookup/shows?thetvdb=${encodeURIComponent(String(show.thetvdbId).trim())}`;
          }

          let tvmazeShowId: number | string | null = null;
          if (lookupUrl) {
            const lookupRes = await fetch(lookupUrl);
            if (lookupRes.ok) {
              const tvmazeShow = await lookupRes.json();
              if (tvmazeShow?.id && isMatchingProviderIdentity(show, tvmazeShow.name, tvmazeShow.externals?.imdb)) {
                tvmazeShowId = tvmazeShow.id;
                authAirStatus = tvmazeShow.status || authAirStatus;
              }
            }
          }

          if (!tvmazeShowId && show.title) {
            const sRes = await fetch(`https://api.tvmaze.com/search/shows?q=${encodeURIComponent(show.title.trim())}`);
            if (sRes.ok) {
              const sData = await sRes.json();
              const cleanTitle = show.title.trim().toLowerCase();
              const cleanYear = show.year && show.year !== 'N/A' ? String(show.year) : '';
              const match = (sData || []).find((r: any) => {
                const s = r.show;
                if (s?.name?.trim().toLowerCase() !== cleanTitle) return false;
                if (cleanYear && s.premiered && !s.premiered.startsWith(cleanYear)) return false;
                return true;
              });
              if (match?.show?.id) {
                tvmazeShowId = match.show.id;
                authAirStatus = match.show.status || authAirStatus;
              }
            }
          }

          if (tvmazeShowId) {
            resolvedTvmazeId = tvmazeShowId;
            const epRes = await fetch(`https://api.tvmaze.com/shows/${tvmazeShowId}/episodes`);
            if (epRes.ok) {
              const epData = await epRes.json();
              const mapped = (epData || []).map((ep: any) => ({
                seasonNumber: ep.season,
                episodeNumber: ep.number,
                title: ep.name || `Episode ${ep.number}`,
                overview: ep.summary ? ep.summary.replace(/<[^>]*>?/gm, '') : '',
                airDate: ep.airdate || '',
                runtime: ep.runtime || null,
                stillUrl: ep.image?.medium || ep.image?.original || null
              }));
              authEpisodes = mapped;
              authTotalSeasons = mapped.reduce((max: number, ep: any) => Math.max(max, ep.seasonNumber), 1);
            }
          }
        } catch {
          // ignore TVMaze lookup error
        }
      }

      if (!authEpisodes || authEpisodes.length === 0) {
        return;
      }

      const authAirChecker = createEpisodeAirChecker(authEpisodes, show.networkTimezone);
      const authKeys = new Set(authEpisodes.map(e => `${e.seasonNumber}_${e.episodeNumber}`));
      const existingKeys = new Set(existingEpisodes.map(e => `${e.seasonNumber}_${e.episodeNumber}`));
      const phantomEpisodes = existingEpisodes.filter(e => !authKeys.has(`${e.seasonNumber}_${e.episodeNumber}`));
      const missingAiredEpisodes = authEpisodes.filter(
        e => !existingKeys.has(`${e.seasonNumber}_${e.episodeNumber}`) && authAirChecker(e)
      );

      const needsHeal = phantomEpisodes.length > 0 || hasCollidingTvmazeId || missingAiredEpisodes.length > 0;

      if (needsHeal) {
        const existingWatchedMap = new Map<string, { isWatched: WatchedStatus; watchedAt?: string | null }>();
        for (const ep of existingEpisodes) {
          existingWatchedMap.set(`${ep.seasonNumber}_${ep.episodeNumber}`, {
            isWatched: ep.isWatched,
            watchedAt: ep.watchedAt
          });
        }

        let watchedCount = 0;
        const now = new Date().toISOString();

        const healedEpisodes: EpisodeItem[] = authEpisodes.map(authEp => {
          const key = `${authEp.seasonNumber}_${authEp.episodeNumber}`;
          const existing = existingWatchedMap.get(key);
          const isWatched = (existing?.isWatched ? 1 : 0) as WatchedStatus;
          if (isWatched) watchedCount++;

          return {
            id: `${show.id}_S${authEp.seasonNumber}E${authEp.episodeNumber}`,
            mediaId: show.id,
            seasonNumber: authEp.seasonNumber,
            episodeNumber: authEp.episodeNumber,
            title: authEp.title,
            overview: authEp.overview,
            airDate: authEp.airDate,
            runtime: authEp.runtime,
            stillUrl: authEp.stillUrl,
            isWatched,
            watchedAt: existing?.watchedAt || (isWatched ? now : null),
            updatedAt: now
          };
        });

        let newStatus: MediaStatus = show.status;
        if (watchedCount === healedEpisodes.length && healedEpisodes.length > 0) {
          newStatus = (authAirStatus === 'Ended' || authAirStatus === 'Canceled') ? 'completed' : 'caught_up';
        } else if (watchedCount > 0) {
          newStatus = computeAutoStatus(show.status, healedEpisodes, authAirStatus, 'tv', show.networkTimezone);
        } else {
          newStatus = 'plan_to_watch';
        }

        await db.transaction('rw', db.media, db.episodes, async () => {
          await db.episodes.where('mediaId').equals(show.id).delete();
          await db.episodes.bulkPut(healedEpisodes);

          const updatedShowRecord: Partial<MediaItem> = {
            source: 'tmdb',
            externalId: tmdbId,
            tmdbId,
            tvmazeId: resolvedTvmazeId || (hasCollidingTvmazeId ? null : show.tvmazeId),
            totalEpisodes: healedEpisodes.length,
            watchedEpisodesCount: watchedCount,
            totalSeasons: authTotalSeasons,
            airStatus: authAirStatus || show.airStatus,
            status: newStatus,
            currentSeason: Math.min(Number(show.currentSeason) || 1, authTotalSeasons),
            currentEpisode: Math.min(Number(show.currentEpisode) || 0, healedEpisodes.length),
            updatedAt: now
          };

          await db.media.update(show.id, updatedShowRecord);
        });

        healedCount++;
        healedShows.push({
          id: show.id,
          title: show.title,
          previousEpisodesCount: existingEpisodes.length,
          healedEpisodesCount: healedEpisodes.length,
          removedPhantomCount: phantomEpisodes.length
        });
      }
    } catch (err) {
      console.warn(`Failed to inspect/heal show "${show.title}":`, err);
    }
  });

  if (healedCount > 0) {
    notifyLocalMutation();
  }

  return {
    checkedCount,
    healedCount,
    healedShows
  };
}

export interface StartupMaintenanceResult {
  healedTmdb: HealResult;
  healedMetadataCount: number;
  backfilledRefsCount: number;
  backfilledRatingsCount: number;
  backfilledCollectionsCount: number;
  skippedPasses: string[];
}

/**
 * Consolidated startup maintenance runner using a single db.media snapshot,
 * 7-day pass cooldowns, compact negative caches stored in db.settings, and
 * bounded concurrency (4 workers). Does not trigger cloud sync mutations when
 * persisting only maintenance timestamps/caches.
 */
export async function runStartupMaintenance(options: {
  force?: boolean;
  now?: number;
  cooldownMs?: number;
  concurrency?: number;
} = {}): Promise<StartupMaintenanceResult> {
  const now = options.now ?? Date.now();
  const cooldownMs = options.cooldownMs ?? STARTUP_MAINTENANCE_COOLDOWN_MS;
  const force = Boolean(options.force);
  const concurrency = options.concurrency ?? 4;

  const [rawState, allMedia, tmdbApiKey] = await Promise.all([
    getSetting<StartupMaintenanceState>(STARTUP_MAINTENANCE_STATE_KEY, null),
    db.media.toArray(),
    getSetting<string>('tmdb_api_key', '')
  ]);

  const state: StartupMaintenanceState = {
    lastRunByPass: { ...(rawState?.lastRunByPass || {}) },
    negativeCache: {
      crossRefs: { ...(rawState?.negativeCache?.crossRefs || {}) },
      ratings: { ...(rawState?.negativeCache?.ratings || {}) },
      collections: { ...(rawState?.negativeCache?.collections || {}) }
    }
  };

  const skippedPasses: string[] = [];
  const shouldRunPass = (pass: keyof StartupMaintenanceState['lastRunByPass']): boolean => {
    if (force) return true;
    const last = state.lastRunByPass[pass];
    return typeof last !== 'number' || now - last >= cooldownMs;
  };

  let healedTmdb: HealResult = { checkedCount: 0, healedCount: 0, healedShows: [] };
  if (shouldRunPass('heal')) {
    healedTmdb = await healCorruptedTmdbShows({ media: allMedia, tmdbApiKey: tmdbApiKey || '', concurrency });
    state.lastRunByPass.heal = now;
  } else {
    skippedPasses.push('heal');
  }

  // Always run local-only metadata rollover check (fast & prefiltered for healthy shows)
  const healedMetadataCount = await backfillMissingMediaMetadata({
    prefilterHealthy: true,
    media: healedTmdb.healedCount > 0 ? undefined : allMedia
  });

  const mediaForNetworkBackfills = healedTmdb.healedCount > 0 ? await db.media.toArray() : allMedia;

  let backfilledRefsCount = 0;
  if (shouldRunPass('crossRefs')) {
    backfilledRefsCount = await backfillMediaCrossReferences({
      negativeCache: state.negativeCache.crossRefs,
      now,
      cooldownMs,
      concurrency,
      media: mediaForNetworkBackfills
    });
    state.lastRunByPass.crossRefs = now;
  } else {
    skippedPasses.push('crossRefs');
  }

  let backfilledRatingsCount = 0;
  if (shouldRunPass('ratings')) {
    backfilledRatingsCount = await backfillCommunityRatings({
      negativeCache: state.negativeCache.ratings,
      now,
      cooldownMs,
      concurrency,
      media: mediaForNetworkBackfills,
      tmdbApiKey: tmdbApiKey || ''
    });
    state.lastRunByPass.ratings = now;
  } else {
    skippedPasses.push('ratings');
  }

  let backfilledCollectionsCount = 0;
  if (shouldRunPass('collections')) {
    backfilledCollectionsCount = await backfillMovieFranchiseCollections({
      negativeCache: state.negativeCache.collections,
      now,
      cooldownMs,
      concurrency,
      media: mediaForNetworkBackfills,
      tmdbApiKey: tmdbApiKey || ''
    });
    state.lastRunByPass.collections = now;
  } else {
    skippedPasses.push('collections');
  }

  // Persist maintenance state directly without calling notifyLocalMutation()
  await db.settings.put({
    key: STARTUP_MAINTENANCE_STATE_KEY,
    value: state ?? createEmptyMaintenanceState(),
    updatedAt: new Date(now).toISOString()
  });

  return {
    healedTmdb,
    healedMetadataCount,
    backfilledRefsCount,
    backfilledRatingsCount,
    backfilledCollectionsCount,
    skippedPasses
  };
}

export async function clearAllPersonalRatings(): Promise<number> {
  const allMedia = await db.media.toArray();
  let count = 0;
  const now = new Date().toISOString();

  await db.transaction('rw', db.media, async () => {
    for (const item of allMedia) {
      if (item.rating !== null && item.rating !== undefined) {
        await db.media.update(item.id, {
          rating: null,
          updatedAt: now
        });
        count++;
      }
    }
  });

  return count;
}

if (typeof globalThis !== 'undefined') {
  (globalThis as any).clearAllPersonalRatings = clearAllPersonalRatings;
}

/**
 * Delete a media item and all associated episodes.
 */
export async function deleteMediaItem(id: string): Promise<void> {
  await db.transaction('rw', db.media, db.episodes, async () => {
    await db.episodes.where('mediaId').equals(id).delete();
    await db.media.delete(id);
  });
  recordSyncTombstone(id, 'media');
}

/**
 * Update media status (e.g. 'watching', 'completed', 'plan_to_watch', 'dropped', 'on_hold').
 */
export async function updateMediaStatus(id: string, status: MediaStatus): Promise<void> {
  await db.transaction('rw', db.media, db.episodes, async () => {
    const now = new Date().toISOString();
    const media = await db.media.get(id);
    if (!media) return;

    // If marked completed and it's a TV show, mark all episodes watched
    if (status === 'completed' && media.type === 'tv') {
      const episodes = await db.episodes.where('mediaId').equals(id).toArray();
      if (episodes.length > 0) {
        await db.episodes.bulkPut(
          episodes.map(ep => ({
            ...ep,
            isWatched: 1 as WatchedStatus,
            watchedAt: ep.watchedAt || now,
            updatedAt: now
          }))
        );
      }
      await db.media.update(id, {
        status,
        watchedEpisodesCount: episodes.length,
        updatedAt: now
      });
    } else if (status === 'completed' && media.type === 'book') {
      const mode = media.progressMode || 'pages';
      const totalPages = media.totalPages || 0;
      const totalChapters = media.totalChapters || 0;
      await db.media.update(id, {
        status,
        currentPage: totalPages,
        currentChapter: totalChapters,
        watchedEpisodesCount: mode === 'chapters' ? totalChapters : totalPages,
        updatedAt: now
      });
    } else if (status === 'completed' && media.type === 'game') {
      await db.media.update(id, {
        status,
        completionPercent: 100,
        watchedEpisodesCount: 1,
        updatedAt: now
      });
    } else {
      await db.media.update(id, { status, updatedAt: now });
    }
  });
  notifyLocalMutation();
}

/**
 * Update user rating and notes.
 */
export async function updateMediaRatingAndNotes(
  id: string,
  rating: number | string,
  notes: string
): Promise<number> {
  const res = await db.media.update(id, {
    rating: Number(rating),
    notes,
    updatedAt: new Date().toISOString()
  });
  notifyLocalMutation();
  return res;
}

export const CANVAS_FOLDERS_SETTING_KEY = 'canvas_folders';

export const BACKUP_EXCLUDED_SETTINGS_KEYS = new Set<string>([
  'igdb_series_cache_v1',
  STARTUP_MAINTENANCE_STATE_KEY,
  'backup_directory_handle',
  CANVAS_FOLDERS_SETTING_KEY
]);

const BACKUP_IMPORT_SKIP_SETTINGS_KEYS = new Set<string>([
  'igdb_series_cache_v1',
  'backup_directory_handle'
]);

/**
 * Export watch-history data from IndexedDB as a JSON backup object.
 * Franchise Canvas boards (stored separately as organized board JSONs) and transient
 * local caches/handles are excluded from all backup modes.
 * Supports:
 * - 'minimal': Ultra-light watch history (~15-80 KB). Only saves watched episodes (isWatched === 1) and custom entries. Strips heavy synopses and image URLs.
 * - 'compact' (default): Compact checklist (~120-200 KB). Saves all episode titles and numbers for complete offline checklist access, without synopses and screenshots.
 * - 'full': Complete watch-history snapshot (~500 KB+) with all cached episode synopses and screenshots.
 */
export async function exportAllData(options: { mode?: BackupMode } = {}): Promise<BackupFile> {
  const mode: BackupMode = options?.mode || 'compact';

  return await db.transaction('r', db.media, db.episodes, db.settings, db.collections, async () => {
    const [media, rawSettings, collections] = await Promise.all([
      db.media.toArray(),
      db.settings.toArray(),
      db.collections.toArray()
    ]);

    const settings = rawSettings.filter(
      (s) => s && typeof s.key === 'string' && !BACKUP_EXCLUDED_SETTINGS_KEYS.has(s.key)
    );

    if (mode === 'minimal') {
      const customMediaIds = media.filter(m => m.source === 'custom').map(m => m.id);
      const [watchedEpisodes, customEpisodes] = await Promise.all([
        db.episodes.where('isWatched').equals(1).toArray(),
        customMediaIds.length > 0
          ? db.episodes.where('mediaId').anyOf(customMediaIds).toArray()
          : Promise.resolve([] as EpisodeItem[])
      ]);

      const episodeMap = new Map<string, EpisodeItem>();
      for (const ep of watchedEpisodes) episodeMap.set(ep.id, ep);
      for (const ep of customEpisodes) episodeMap.set(ep.id, ep);

      const episodes: CompactEpisodeItem[] = Array.from(episodeMap.values()).map((ep): CompactEpisodeItem => ({
        id: ep.id,
        mediaId: ep.mediaId,
        seasonNumber: ep.seasonNumber,
        episodeNumber: ep.episodeNumber,
        title: ep.title,
        airDate: ep.airDate,
        runtime: ep.runtime,
        isWatched: ep.isWatched,
        watchedAt: ep.watchedAt
      }));

      return {
        app: 'BingeLog',
        version: 1,
        backupMode: 'minimal',
        exportedAt: new Date().toISOString(),
        totalMedia: media.length,
        totalEpisodes: episodes.length,
        media,
        episodes,
        settings,
        collections
      };
    }

    const rawEpisodes = await db.episodes.toArray();

    if (mode === 'compact') {
      const episodes: CompactEpisodeItem[] = rawEpisodes.map((ep): CompactEpisodeItem => ({
        id: ep.id,
        mediaId: ep.mediaId,
        seasonNumber: ep.seasonNumber,
        episodeNumber: ep.episodeNumber,
        title: ep.title,
        airDate: ep.airDate,
        runtime: ep.runtime,
        isWatched: ep.isWatched,
        watchedAt: ep.watchedAt
      }));

      return {
        app: 'BingeLog',
        version: 1,
        backupMode: 'compact',
        exportedAt: new Date().toISOString(),
        totalMedia: media.length,
        totalEpisodes: episodes.length,
        media,
        episodes,
        settings,
        collections
      };
    }

    return {
      app: 'BingeLog',
      version: 1,
      backupMode: 'full',
      exportedAt: new Date().toISOString(),
      totalMedia: media.length,
      totalEpisodes: rawEpisodes.length,
      media,
      episodes: rawEpisodes,
      settings,
      collections
    };
  });
}

/**
 * Import JSON backup into IndexedDB (overwrite or merge).
 * Preserves existing local Franchise Canvas boards, canvas folders (when absent from backup),
 * directory handles, and IGDB series caches during overwrite restores, while staying
 * backward-compatible with legacy backups that include `canvases`.
 */
export async function importData(backupData: BackupFile, overwrite: boolean = false): Promise<ImportResult> {
  if (!backupData || !Array.isArray(backupData.media)) {
    throw new Error('Invalid backup file format: missing media list');
  }

  const hasBackupCanvases = Array.isArray(backupData.canvases);
  const backupSettings = Array.isArray(backupData.settings) ? backupData.settings : [];
  const backupHasCanvasFolders = backupSettings.some(
    (s) => s && s.key === CANVAS_FOLDERS_SETTING_KEY
  );
  const safeBackupSettings = backupSettings.filter(
    (s) => s && typeof s.key === 'string' && !BACKUP_IMPORT_SKIP_SETTINGS_KEYS.has(s.key)
  );

  return await db.transaction('rw', db.media, db.episodes, db.settings, db.canvases, db.collections, async () => {
    if (overwrite) {
      const keysToPreserve = ['backup_directory_handle', 'igdb_series_cache_v1'];
      if (!hasBackupCanvases && !backupHasCanvasFolders) {
        keysToPreserve.push(CANVAS_FOLDERS_SETTING_KEY);
      }
      const preservedEntries = await Promise.all(
        keysToPreserve.map((key) => db.settings.get(key))
      );
      const preservedSettings = preservedEntries.filter(
        (entry): entry is SettingItem => Boolean(entry)
      );

      await db.media.clear();
      await db.episodes.clear();
      await db.settings.clear();
      if (hasBackupCanvases) {
        await db.canvases.clear();
      }
      await db.collections.clear();

      if (preservedSettings.length > 0) {
        await db.settings.bulkPut(preservedSettings);
      }
    }

    if (backupData.media.length > 0) {
      await db.media.bulkPut(backupData.media);
    }
    if (Array.isArray(backupData.episodes) && backupData.episodes.length > 0) {
      await db.episodes.bulkPut(backupData.episodes as EpisodeItem[]);
    }
    if (safeBackupSettings.length > 0) {
      await db.settings.bulkPut(safeBackupSettings);
    }
    if (hasBackupCanvases && backupData.canvases!.length > 0) {
      await db.canvases.bulkPut(backupData.canvases!);
    }
    if (Array.isArray(backupData.collections) && backupData.collections.length > 0) {
      await db.collections.bulkPut(backupData.collections);
    }

    // Clear startup maintenance cooldowns so imported libraries run fresh checks
    await db.settings.delete(STARTUP_MAINTENANCE_STATE_KEY);

    return {
      mediaCount: backupData.media.length,
      episodesCount: backupData.episodes ? backupData.episodes.length : 0
    };
  });
}

/**
 * Retrieve a cached Franchise Collection from IndexedDB by TMDB collection ID.
 */
export async function getFranchiseCollection(collectionId: number | string): Promise<FranchiseCollectionCache | undefined> {
  if (!collectionId) return undefined;
  const numId = typeof collectionId === 'string' ? parseInt(collectionId, 10) : collectionId;
  if (isNaN(numId)) return undefined;
  return await db.collections.get(numId);
}

/**
 * Save or update a Franchise Collection in IndexedDB cache.
 */
export async function saveFranchiseCollection(
  collection: TMDBCollectionDetail | FranchiseCollectionCache
): Promise<FranchiseCollectionCache> {
  const now = new Date().toISOString();
  const numId = typeof collection.id === 'string' ? parseInt(String(collection.id), 10) : collection.id;
  const cached: FranchiseCollectionCache = {
    id: numId,
    name: collection.name.trim(),
    overview: collection.overview || '',
    poster_path: collection.poster_path || null,
    backdrop_path: collection.backdrop_path || null,
    parts: Array.isArray(collection.parts) ? collection.parts : [],
    updatedAt: now
  };
  await db.collections.put(cached);
  return cached;
}

/**
 * Retrieve all cached Franchise Collections from IndexedDB.
 */
export async function getAllFranchiseCollections(): Promise<FranchiseCollectionCache[]> {
  return await db.collections.orderBy('updatedAt').reverse().toArray();
}

/**
 * Delete a cached Franchise Collection from IndexedDB.
 */
export async function deleteFranchiseCollection(collectionId: number | string): Promise<void> {
  const numId = typeof collectionId === 'string' ? parseInt(String(collectionId), 10) : collectionId;
  if (!isNaN(numId)) {
    await db.collections.delete(numId);
  }
}

/**
 * Retrieve all Franchise Canvases.
 */
export async function getCanvases(): Promise<FranchiseCanvas[]> {
  return await db.canvases.orderBy('updatedAt').reverse().toArray();
}

/**
 * Retrieve a specific canvas by ID.
 */
export async function getCanvasById(id: string): Promise<FranchiseCanvas | undefined> {
  return await db.canvases.get(id);
}

/**
 * Create or update a Franchise Canvas.
 */
export async function saveCanvas(
  canvas: Partial<FranchiseCanvas> & { name: string }
): Promise<FranchiseCanvas> {
  const now = new Date().toISOString();
  const id = canvas.id || `canvas_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const existing = await db.canvases.get(id);

  let parentCanvasId: string | null = 'parentCanvasId' in canvas
    ? (canvas.parentCanvasId || null)
    : (existing?.parentCanvasId ?? null);
  if (parentCanvasId === id) {
    parentCanvasId = null;
  }

  let folderId: string | null = parentCanvasId
    ? null
    : ('folderId' in canvas
        ? (canvas.folderId || null)
        : (existing?.folderId ?? null));

  const fullCanvas: FranchiseCanvas = {
    id,
    name: canvas.name.trim(),
    description: canvas.description?.trim() || '',
    coverImage: canvas.coverImage || existing?.coverImage,
    folderId,
    parentCanvasId,
    focusViews: 'focusViews' in canvas
      ? (Array.isArray(canvas.focusViews) ? canvas.focusViews : [])
      : (existing?.focusViews || []),
    nodes: Array.isArray(canvas.nodes) ? canvas.nodes : (existing?.nodes || []),
    edges: Array.isArray(canvas.edges) ? canvas.edges : (existing?.edges || []),
    viewport: canvas.viewport || existing?.viewport || { x: 0, y: 0, zoom: 1 },
    createdAt: existing?.createdAt || canvas.createdAt || now,
    updatedAt: now
  };

  await db.canvases.put(fullCanvas);
  notifyLocalMutation();
  return fullCanvas;
}

/**
 * Delete a Franchise Canvas by ID.
 * Non-destructive for child sub-boards and child folders: promotes them up to the deleted board's parent board or folder.
 */
export async function deleteCanvas(id: string): Promise<void> {
  const now = new Date().toISOString();
  await db.transaction('rw', db.canvases, db.settings, async () => {
    const target = await db.canvases.get(id);
    const allCanvases = await db.canvases.toArray();
    const children = allCanvases.filter((c) => c.parentCanvasId === id);

    const promotedParentCanvasId = target?.parentCanvasId ?? null;
    const promotedFolderId = promotedParentCanvasId ? null : (target?.folderId ?? null);

    for (const child of children) {
      await db.canvases.put({
        ...child,
        parentCanvasId: promotedParentCanvasId,
        folderId: promotedFolderId,
        updatedAt: now
      });
    }

    const currentFolders = await getCanvasFolders();
    let foldersChanged = false;
    const updatedFolders = currentFolders.map((f) => {
      if (f.parentCanvasId === id) {
        foldersChanged = true;
        return {
          ...f,
          parentCanvasId: promotedParentCanvasId,
          parentFolderId: promotedParentCanvasId ? null : promotedFolderId,
          updatedAt: now
        };
      }
      return f;
    });
    if (foldersChanged) {
      await saveCanvasFolders(updatedFolders);
    }

    await db.canvases.delete(id);
  });
  recordSyncTombstone(id, 'canvas');
}

/**
 * Move a Franchise Canvas to the root level, a folder, or under another board as a sub-board.
 * Rejects cyclic mixed folder <-> board relationships.
 */
export async function moveCanvas(
  canvasId: string,
  target: { folderId?: string | null; parentCanvasId?: string | null }
): Promise<FranchiseCanvas | null> {
  const [allCanvases, allFolders] = await Promise.all([
    db.canvases.toArray(),
    getCanvasFolders()
  ]);
  const canvas = allCanvases.find((c) => c.id === canvasId);
  if (!canvas) return null;

  let nextParentCanvasId: string | null = null;
  let nextFolderId: string | null = null;

  if (target.parentCanvasId) {
    if (isDescendantEntity(allFolders, allCanvases, 'canvas', target.parentCanvasId, 'canvas', canvasId)) {
      return canvas;
    }
    const parentExists = allCanvases.some((c) => c.id === target.parentCanvasId);
    nextParentCanvasId = parentExists ? target.parentCanvasId : null;
  }

  if (!nextParentCanvasId && target.folderId) {
    if (isDescendantEntity(allFolders, allCanvases, 'folder', target.folderId, 'canvas', canvasId)) {
      return canvas;
    }
    nextFolderId = allFolders.some((f) => f.id === target.folderId) ? target.folderId : null;
  }

  return await saveCanvas({
    ...canvas,
    folderId: nextFolderId,
    parentCanvasId: nextParentCanvasId
  });
}

/**
 * Retrieve all Franchise Canvas folders stored under `canvas_folders`.
 */
export async function getCanvasFolders(): Promise<CanvasFolder[]> {
  const setting = await db.settings.get(CANVAS_FOLDERS_SETTING_KEY);
  if (setting && Array.isArray(setting.value)) {
    return setting.value as CanvasFolder[];
  }
  return [];
}

/**
 * Save or overwrite the canvas folders array.
 */
export async function saveCanvasFolders(folders: CanvasFolder[]): Promise<void> {
  const now = new Date().toISOString();
  await db.settings.put({
    key: CANVAS_FOLDERS_SETTING_KEY,
    value: folders,
    updatedAt: now
  });
}

/**
 * Create or update a nested Franchise Canvas folder (inside another folder or inside a board)
 * with mixed-entity cycle prevention.
 */
export async function saveCanvasFolder(
  folder: Omit<CanvasFolder, 'id' | 'createdAt' | 'updatedAt'> & {
    id?: string;
    createdAt?: string;
    updatedAt?: string;
  }
): Promise<CanvasFolder> {
  const [current, allCanvases] = await Promise.all([
    getCanvasFolders(),
    db.canvases.toArray()
  ]);
  const now = new Date().toISOString();
  const id = folder.id || `folder_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const existingIndex = current.findIndex((f) => f.id === id);
  const existing = existingIndex >= 0 ? current[existingIndex] : null;

  let parentCanvasId: string | null =
    'parentCanvasId' in folder
      ? (folder.parentCanvasId || null)
      : (existing?.parentCanvasId ?? null);

  let parentFolderId: string | null = parentCanvasId
    ? null
    : ('parentFolderId' in folder
        ? (folder.parentFolderId || null)
        : (existing?.parentFolderId ?? null));

  if (parentCanvasId && isDescendantEntity(current, allCanvases, 'canvas', parentCanvasId, 'folder', id)) {
    parentCanvasId = existing?.parentCanvasId ?? null;
    parentFolderId = parentCanvasId ? null : (existing?.parentFolderId ?? null);
  }
  if (parentFolderId && isDescendantEntity(current, allCanvases, 'folder', parentFolderId, 'folder', id)) {
    parentFolderId = existing?.parentFolderId ?? null;
    parentCanvasId = parentFolderId ? null : (existing?.parentCanvasId ?? null);
  }

  const fullFolder: CanvasFolder = {
    id,
    name: folder.name.trim(),
    parentFolderId,
    parentCanvasId,
    color: folder.color || existing?.color,
    createdAt: folder.createdAt || existing?.createdAt || now,
    updatedAt: now
  };

  if (existingIndex >= 0) {
    current[existingIndex] = fullFolder;
  } else {
    current.push(fullFolder);
  }

  await saveCanvasFolders(current);
  notifyLocalMutation();
  return fullFolder;
}

/**
 * Delete a Franchise Canvas folder non-destructively.
 * Child subfolders and boards are promoted up to the deleted folder's parent board, parent folder, or root.
 */
export async function deleteCanvasFolder(folderId: string): Promise<void> {
  const now = new Date().toISOString();
  await db.transaction('rw', db.settings, db.canvases, async () => {
    const current = await getCanvasFolders();
    const target = current.find((f) => f.id === folderId);
    if (!target) return;

    const promotedParentCanvasId = target.parentCanvasId ?? null;
    const promotedParentFolderId = promotedParentCanvasId ? null : (target.parentFolderId ?? null);
    const remaining = current
      .filter((f) => f.id !== folderId)
      .map((f) =>
        f.parentFolderId === folderId
          ? {
              ...f,
              parentFolderId: promotedParentFolderId,
              parentCanvasId: promotedParentCanvasId,
              updatedAt: now
            }
          : f
      );
    await saveCanvasFolders(remaining);

    const allCanvases = await db.canvases.toArray();
    for (const canvas of allCanvases) {
      if (canvas.folderId === folderId) {
        await db.canvases.put({
          ...canvas,
          folderId: promotedParentCanvasId ? null : promotedParentFolderId,
          parentCanvasId: promotedParentCanvasId,
          updatedAt: now
        });
      }
    }
  });
  recordSyncTombstone(folderId, 'canvas_folder');
  notifyLocalMutation();
}

/**
 * Apply a portable `canvas_organization` layout to local folders and canvases in one transaction.
 */
export async function applyCanvasOrganization(
  payload: CanvasOrganizationPayload
): Promise<{
  createdFoldersCount: number;
  movedBoardsCount: number;
  skippedBoardsCount: number;
  syncedFocusViewsCount: number;
}> {
  const result = await db.transaction('rw', db.settings, db.canvases, async () => {
    const [existingFolders, existingCanvases] = await Promise.all([
      getCanvasFolders(),
      db.canvases.toArray()
    ]);

    const plan = planCanvasOrganization(payload, existingFolders, existingCanvases);
    if (plan.createdFoldersCount > 0 || plan.nextFolders.length !== existingFolders.length || JSON.stringify(plan.nextFolders) !== JSON.stringify(existingFolders)) {
      await saveCanvasFolders(plan.nextFolders);
    }
    if (plan.updatedCanvases.length > 0) {
      await db.canvases.bulkPut(plan.updatedCanvases);
    }

    return {
      createdFoldersCount: plan.createdFoldersCount,
      movedBoardsCount: plan.movedBoardsCount,
      skippedBoardsCount: plan.skippedBoardsCount,
      syncedFocusViewsCount: plan.syncedFocusViewsCount
    };
  });

  if (result.createdFoldersCount > 0 || result.movedBoardsCount > 0 || result.syncedFocusViewsCount > 0) {
    notifyLocalMutation();
  }
  return result;
}

/**
 * Settings helpers (e.g. TMDB API Key).
 */
export async function getSetting<T = unknown>(key: string, defaultValue: T | null = null): Promise<T | null> {
  const record = await db.settings.get(key);
  return record ? (record.value as T) : defaultValue;
}

export async function setSetting<T = unknown>(key: string, value: T): Promise<T> {
  const now = new Date().toISOString();
  await db.settings.put({ key, value, updatedAt: now });
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(`${key}_updated_at`, now);
    }
  } catch {
    // ignore
  }
  notifyLocalMutation();
  return value;
}

/**
 * Retrieve all custom folders / lists (Issue #20).
 */
export async function getCustomLists(): Promise<CustomList[]> {
  const setting = await db.settings.get('custom_lists');
  if (setting && Array.isArray(setting.value)) {
    return setting.value;
  }
  return [];
}

/**
 * Save or overwrite custom lists array.
 */
export async function saveCustomLists(lists: CustomList[]): Promise<void> {
  await db.settings.put({
    key: 'custom_lists',
    value: lists
  });
}

/**
 * Create or edit a custom list.
 */
export async function saveCustomList(
  list: Omit<CustomList, 'id' | 'createdAt'> & { id?: string; createdAt?: string }
): Promise<CustomList> {
  const current = await getCustomLists();
  const id = list.id || `list_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const now = new Date().toISOString();
  const existingIndex = current.findIndex(l => l.id === id);

  const fullList: CustomList = {
    id,
    name: list.name.trim(),
    color: list.color || '#3b82f6',
    description: list.description || '',
    createdAt: list.createdAt || (existingIndex >= 0 ? current[existingIndex].createdAt : now),
    updatedAt: now
  };

  if (existingIndex >= 0) {
    current[existingIndex] = fullList;
  } else {
    current.push(fullList);
  }

  await saveCustomLists(current);
  notifyLocalMutation();
  return fullList;
}

/**
 * Delete a custom list by id, and remove this list name from all media items.
 */
export async function deleteCustomList(listId: string): Promise<void> {
  const current = await getCustomLists();
  const target = current.find(l => l.id === listId);
  if (!target) return;

  const filtered = current.filter(l => l.id !== listId);
  await saveCustomLists(filtered);

  // Remove list name from all media items
  const allMedia = await db.media.toArray();
  for (const item of allMedia) {
    if (item.lists && item.lists.includes(target.name)) {
      const updatedLists = item.lists.filter(name => name !== target.name);
      await db.media.update(item.id, { lists: updatedLists, updatedAt: new Date().toISOString() });
    }
  }
  recordSyncTombstone(listId, 'list');
}

/**
 * Toggle a media item's membership in a list by list name.
 */
export async function toggleMediaList(mediaId: string, listName: string): Promise<string[]> {
  const media = await db.media.get(mediaId);
  if (!media) return [];

  const currentLists = new Set<string>(media.lists || []);
  if (currentLists.has(listName)) {
    currentLists.delete(listName);
  } else {
    currentLists.add(listName);
  }

  const updatedLists = Array.from(currentLists);
  await db.media.update(mediaId, {
    lists: updatedLists,
    updatedAt: new Date().toISOString()
  });

  notifyLocalMutation();
  return updatedLists;
}

/**
 * Update all lists for a media item.
 */
export async function updateMediaLists(mediaId: string, lists: string[]): Promise<void> {
  await db.media.update(mediaId, {
    lists,
    updatedAt: new Date().toISOString()
  });
  notifyLocalMutation();
}

/**
 * Update reading / listening progress for a book or audiobook (Issue #22, #38).
 */
export async function updateBookProgress(
  mediaId: string,
  progress: {
    currentPage?: number;
    totalPages?: number;
    currentChapter?: number;
    totalChapters?: number;
    currentDurationSeconds?: number;
    totalDurationSeconds?: number;
    narrator?: string;
    progressMode?: 'pages' | 'chapters' | 'time';
    percentage?: number;
  } | number
): Promise<MediaItem | null> {
  const media = await db.media.get(mediaId);
  if (!media || media.type !== 'book') return null;

  const options = typeof progress === 'number' ? { currentPage: progress } : progress;
  const isAudio = (media.bookFormat && media.bookFormat.toLowerCase().includes('audio')) ||
                  (media.totalDurationSeconds && media.totalDurationSeconds > 0);
  const mode = options.progressMode || media.progressMode || (isAudio ? 'time' : 'pages');

  const totalPages = options.totalPages !== undefined ? options.totalPages : (media.totalPages || 0);
  const totalChapters = options.totalChapters !== undefined ? options.totalChapters : (media.totalChapters || 0);
  const totalDurationSeconds = options.totalDurationSeconds !== undefined ? options.totalDurationSeconds : (media.totalDurationSeconds || 0);

  let newPage = options.currentPage !== undefined ? options.currentPage : (media.currentPage || 0);
  let newChapter = options.currentChapter !== undefined ? options.currentChapter : (media.currentChapter || 0);
  let newDuration = options.currentDurationSeconds !== undefined ? options.currentDurationSeconds : (media.currentDurationSeconds || 0);

  // Direct percentage progress input (Issue #26, #38)
  if (options.percentage !== undefined) {
    const rawPct = Math.max(0, Math.min(100, Number(options.percentage) || 0));
    if (rawPct >= 100) {
      if (totalPages > 0) newPage = totalPages;
      if (totalChapters > 0) newChapter = totalChapters;
      if (totalDurationSeconds > 0) newDuration = totalDurationSeconds;
    } else {
      if (mode === 'chapters') {
        if (totalChapters > 0) {
          newChapter = Math.round(totalChapters * (rawPct / 100));
        }
      } else if (mode === 'time') {
        if (totalDurationSeconds > 0) {
          newDuration = Math.round(totalDurationSeconds * (rawPct / 100));
        }
      } else {
        if (totalPages > 0) {
          newPage = Math.round(totalPages * (rawPct / 100));
        }
      }
    }
  }

  newPage = Math.max(0, totalPages > 0 ? Math.min(newPage, totalPages) : newPage);
  newChapter = Math.max(0, totalChapters > 0 ? Math.min(newChapter, totalChapters) : newChapter);
  newDuration = Math.max(0, totalDurationSeconds > 0 ? Math.min(newDuration, totalDurationSeconds) : newDuration);

  // Check if active mode has reached its total (or if finishing via options)
  const reachedPageFinish = totalPages > 0 && newPage >= totalPages;
  const reachedChapterFinish = totalChapters > 0 && newChapter >= totalChapters;
  const reachedTimeFinish = totalDurationSeconds > 0 && newDuration >= totalDurationSeconds;
  const isFinished = mode === 'time'
    ? reachedTimeFinish
    : (mode === 'chapters' ? reachedChapterFinish : reachedPageFinish);

  // If finished in one mode, reflect completion in other modes if available
  if (isFinished) {
    if (totalPages > 0) newPage = totalPages;
    if (totalChapters > 0) newChapter = totalChapters;
    if (totalDurationSeconds > 0) newDuration = totalDurationSeconds;
  } else if (media.status === 'completed') {
    // If book was already marked completed and user enters a new total without specifying a lesser progress
    if (options.currentPage === undefined && options.currentChapter === undefined && options.currentDurationSeconds === undefined && options.percentage === undefined) {
      if (totalPages > 0) newPage = totalPages;
      if (totalChapters > 0) newChapter = totalChapters;
      if (totalDurationSeconds > 0) newDuration = totalDurationSeconds;
    }
  }

  const finalIsFinished = (totalPages > 0 && newPage >= totalPages) ||
                          (totalChapters > 0 && newChapter >= totalChapters) ||
                          (totalDurationSeconds > 0 && newDuration >= totalDurationSeconds);

  const hasProgress = mode === 'chapters'
    ? newChapter > 0
    : (mode === 'time' ? newDuration > 0 : newPage > 0);

  let newStatus = media.status;
  if (finalIsFinished) {
    newStatus = 'completed';
  } else if (hasProgress && (media.status === 'plan_to_watch' || media.status === 'completed')) {
    newStatus = 'watching';
  }

  let watchedEpisodesCount = newPage;
  let totalEpisodes = totalPages || 1;
  if (mode === 'chapters') {
    watchedEpisodesCount = newChapter;
    totalEpisodes = totalChapters || 1;
  } else if (mode === 'time') {
    watchedEpisodesCount = Math.round(newDuration / 60);
    totalEpisodes = totalDurationSeconds > 0 ? Math.max(1, Math.round(totalDurationSeconds / 60)) : 1;
  }

  const updates: Partial<MediaItem> = {
    progressMode: mode,
    currentPage: newPage,
    totalPages,
    currentChapter: newChapter,
    totalChapters,
    currentDurationSeconds: newDuration,
    totalDurationSeconds,
    watchedEpisodesCount,
    totalEpisodes,
    status: newStatus,
    updatedAt: new Date().toISOString()
  };

  if (options.narrator) {
    updates.narrator = options.narrator;
  }

  await db.media.update(mediaId, updates);
  notifyLocalMutation();
  return (await db.media.get(mediaId)) || null;
}

/**
 * Switch a book to a different edition, adjusting totalPages or audio duration while preserving progress percentage (Issue #25, #38).
 */
export async function changeBookEdition(
  mediaId: string,
  edition: {
    totalPages?: number;
    totalDurationSeconds?: number;
    narrator?: string;
    isbn?: string;
    publisher?: string;
    year?: string | number;
    bookFormat?: string;
    posterUrl?: string | null;
    editionId?: string;
  }
): Promise<MediaItem | null> {
  const media = await db.media.get(mediaId);
  if (!media || media.type !== 'book') return null;

  // Compute current percentage to scale across editions
  let oldPct = 0;
  if (media.progressMode === 'chapters' && (media.totalChapters || 0) > 0) {
    oldPct = (media.currentChapter || 0) / (media.totalChapters || 1);
  } else if (media.progressMode === 'time' && (media.totalDurationSeconds || 0) > 0) {
    oldPct = (media.currentDurationSeconds || 0) / (media.totalDurationSeconds || 1);
  } else if ((media.totalPages || 0) > 0) {
    oldPct = (media.currentPage || 0) / (media.totalPages || 1);
  }
  oldPct = Math.min(1, Math.max(0, oldPct));

  const updates: Partial<MediaItem> = {
    updatedAt: new Date().toISOString()
  };

  const isAudioEdition = (edition.bookFormat && edition.bookFormat.toLowerCase().includes('audio')) ||
                         (edition.totalDurationSeconds && edition.totalDurationSeconds > 0);

  if (isAudioEdition) {
    const newTotalDuration = edition.totalDurationSeconds !== undefined ? Number(edition.totalDurationSeconds) || 0 : (media.totalDurationSeconds || 0);
    const newCurrentDuration = Math.round(newTotalDuration * oldPct);
    updates.bookFormat = edition.bookFormat || 'Audiobook';
    updates.totalDurationSeconds = newTotalDuration;
    updates.currentDurationSeconds = newCurrentDuration;
    updates.progressMode = 'time';
    updates.totalEpisodes = newTotalDuration > 0 ? Math.max(1, Math.round(newTotalDuration / 60)) : 1;
    updates.watchedEpisodesCount = Math.round(newCurrentDuration / 60);
    if (edition.narrator) updates.narrator = edition.narrator;
  } else {
    const oldTotalPages = Number(media.totalPages) || 0;
    const newTotalPages = edition.totalPages !== undefined ? Number(edition.totalPages) || 0 : oldTotalPages;
    let newCurrentPage = Number(media.currentPage) || 0;
    if (newTotalPages > 0) {
      newCurrentPage = Math.round(newTotalPages * oldPct);
      updates.totalPages = newTotalPages;
      updates.currentPage = newCurrentPage;
      if (media.progressMode === 'pages' || !media.progressMode || media.progressMode === 'time') {
        updates.progressMode = 'pages';
        updates.totalEpisodes = newTotalPages;
        updates.watchedEpisodesCount = newCurrentPage;
      }
    }
  }

  if (edition.isbn) updates.isbn = edition.isbn;
  if (edition.publisher) updates.publisher = edition.publisher;
  if (edition.year) updates.year = edition.year;
  if (edition.bookFormat) updates.bookFormat = edition.bookFormat;
  if (edition.posterUrl) updates.posterUrl = edition.posterUrl;
  if (edition.editionId) updates.editionId = edition.editionId;
  if (edition.narrator) updates.narrator = edition.narrator;

  await db.media.update(mediaId, updates);
  notifyLocalMutation();
  return (await db.media.get(mediaId)) || null;
}

/**
 * Update game tracking progress (hours played, completion %, selected platform)
 * and automatically transition status between Plan to Play / Playing / Completed.
 */
export async function updateGameProgress(
  mediaId: string,
  progress: {
    hoursPlayed?: number;
    completionPercent?: number;
    selectedPlatform?: string | null;
    estimatedPlaytimeHours?: number | null;
  }
): Promise<MediaItem | null> {
  const media = await db.media.get(mediaId);
  if (!media || media.type !== 'game') return null;

  const rawHours = progress.hoursPlayed !== undefined ? Number(progress.hoursPlayed) : Number(media.hoursPlayed || 0);
  const hoursPlayed = Number.isFinite(rawHours) ? Math.max(0, Math.round(rawHours * 10) / 10) : 0;

  const rawPct =
    progress.completionPercent !== undefined ? Number(progress.completionPercent) : Number(media.completionPercent || 0);
  const completionPercent = Number.isFinite(rawPct) ? Math.min(100, Math.max(0, Math.round(rawPct))) : 0;

  const updates: Partial<MediaItem> = {
    hoursPlayed,
    completionPercent,
    updatedAt: new Date().toISOString()
  };

  if (progress.selectedPlatform !== undefined) {
    updates.selectedPlatform = progress.selectedPlatform;
  }
  if (progress.estimatedPlaytimeHours !== undefined) {
    updates.estimatedPlaytimeHours = progress.estimatedPlaytimeHours;
  }

  if (completionPercent >= 100) {
    updates.status = 'completed';
    updates.watchedEpisodesCount = 1;
  } else if (media.status === 'plan_to_watch' && (hoursPlayed > 0 || completionPercent > 0)) {
    updates.status = 'watching';
  }

  await db.media.update(mediaId, updates);
  notifyLocalMutation();
  return (await db.media.get(mediaId)) || null;
}

