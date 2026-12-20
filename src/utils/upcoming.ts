import type { MediaItem, UpcomingFilter } from '../types';
import { getEpisodeDropTimestamp } from './timezone';

/**
 * Extracts a comparable Date object from media release or premiere date.
 */
export function getItemReleaseDate(item: MediaItem): Date | null {
  if (item.type === 'movie' && item.digitalReleaseDate) {
    const digDate = new Date(item.digitalReleaseDate);
    if (!isNaN(digDate.getTime())) {
      const rawTheat = item.theatricalReleaseDate || item.releaseDate;
      const theatDate = rawTheat ? new Date(rawTheat) : null;
      if (theatDate && !isNaN(theatDate.getTime()) && theatDate.getTime() > Date.now()) {
        return theatDate;
      }
      return digDate;
    }
  }
  if (item.theatricalReleaseDate) {
    const d = new Date(item.theatricalReleaseDate);
    if (!isNaN(d.getTime())) return d;
  }
  if (item.releaseDate) {
    const d = new Date(item.releaseDate);
    if (!isNaN(d.getTime())) return d;
  }
  const y = parseInt(String(item.year), 10);
  if (!isNaN(y) && y > 1800) {
    return new Date(`${y}-01-01`);
  }
  return null;
}

/**
 * Determines whether a media item is an upcoming unreleased title.
 */
export function isItemUpcoming(item: MediaItem, now: Date = new Date()): { isUpcoming: boolean; releaseDate: Date | null } {
  // If user completed it, it's not upcoming
  if (item.status === 'completed') {
    return { isUpcoming: false, releaseDate: null };
  }

  // Actively playing games (e.g. Early Access titles with a future 1.0 release date)
  // should stay visible rather than being hidden by upcoming release filters.
  if (item.type === 'game' && item.status === 'watching') {
    return { isUpcoming: false, releaseDate: null };
  }

  // If TV show has already aired episodes in the past, the show itself is not an upcoming release
  if (item.type === 'tv' && item.watchedEpisodesCount && item.watchedEpisodesCount > 0) {
    return { isUpcoming: false, releaseDate: null };
  }

  if (item.type === 'tv' && item.lastAiredDate) {
    const lastAired = new Date(item.lastAiredDate);
    if (!isNaN(lastAired.getTime()) && lastAired.getTime() <= now.getTime()) {
      return { isUpcoming: false, releaseDate: lastAired };
    }
  }

  // If movie has a scheduled future digital release date
  if (item.type === 'movie' && item.digitalReleaseDate) {
    const digDate = new Date(item.digitalReleaseDate);
    if (!isNaN(digDate.getTime()) && digDate.getTime() > now.getTime()) {
      return { isUpcoming: true, releaseDate: digDate };
    }
  }

  const relDate = getItemReleaseDate(item);
  if (relDate && relDate.getTime() > now.getTime()) {
    return { isUpcoming: true, releaseDate: relDate };
  }

  return { isUpcoming: false, releaseDate: relDate };
}

/**
 * Checks whether an item should be included based on active upcoming filter tier.
 */
export function shouldShowItemForUpcomingFilter(
  item: MediaItem,
  filter: UpcomingFilter = 'show_all',
  windowDays: number = 7,
  now: Date = new Date()
): boolean {
  if (filter === 'show_all') return true;

  const { isUpcoming, releaseDate } = isItemUpcoming(item, now);
  if (!isUpcoming) {
    // Caught-up TV shows have no unwatched aired episodes and are waiting on future releases,
    // so they should respect schedule filters whether or not the next drop date is announced yet.
    if (item.type === 'tv' && item.status === 'caught_up') {
      if (item.nextAirDate || item.nextAirstamp) {
        const nextDropMs = getEpisodeDropTimestamp(
          item.nextAirDate || undefined,
          item.nextAirstamp,
          item.networkTimezone
        );
        if (nextDropMs !== null) {
          if (nextDropMs <= now.getTime()) {
            // Scheduled episode has already dropped (pending background sync) — keep visible
            return true;
          }
          if (filter === 'hide_all') {
            return false;
          }
          if (filter === 'next_n_days') {
            const windowEnd = now.getTime() + windowDays * 24 * 60 * 60 * 1000;
            return nextDropMs <= windowEnd;
          }
        }
      }
      // Unscheduled / TBA next episode or season (no valid nextAirDate/nextAirstamp)
      if (filter === 'hide_all' || filter === 'next_n_days') {
        return false;
      }
    }
    return true;
  }

  // It is upcoming
  if (filter === 'hide_all') {
    return false;
  }

  if (filter === 'next_n_days') {
    if (!releaseDate) return false;
    const windowEnd = new Date(now.getTime() + windowDays * 24 * 60 * 60 * 1000);
    return releaseDate.getTime() <= windowEnd.getTime();
  }

  return true;
}
