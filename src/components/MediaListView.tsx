import React from 'react';
import { Film, Tv, Star, Plus, Check, Clock, BookOpen, Globe, Headphones, Pin, Gamepad2 } from 'lucide-react';
import type { MediaItem, MediaStatus, RatingScale, RuntimeDisplayFormat } from '../types';
import { getEpisodeCountdown } from '../utils/timezone';
import { formatRating } from '../utils/rating';
import { isAudiobookItem, formatAudioDuration } from '../utils/audioDuration';
import { formatRuntime, isSeasonActivelyAiring } from '../utils/duration';
import { MediaItemSurface, MediaPrimaryTrigger, MediaActionSlot } from './MediaItemSurface';

interface StatusStyle {
  label: string;
  bg: string;
}

const STATUS_CONFIG: Record<MediaStatus, StatusStyle> = {
  watching: { label: 'Watching', bg: 'bg-[var(--badge-amber-bg)] text-[var(--badge-amber-text)] border-[var(--badge-amber-border)]' },
  caught_up: { label: 'Caught Up', bg: 'bg-[var(--badge-sky-bg)] text-[var(--badge-sky-text)] border-[var(--badge-sky-border)]' },
  completed: { label: 'Completed', bg: 'bg-[var(--badge-emerald-bg)] text-[var(--badge-emerald-text)] border-[var(--badge-emerald-border)]' },
  plan_to_watch: { label: 'Plan to Watch', bg: 'bg-[var(--accent-bg)] text-[var(--accent-text)] border-[var(--accent)]/30' },
  on_hold: { label: 'On Hold', bg: 'bg-[var(--badge-orange-bg)] text-[var(--badge-orange-text)] border-[var(--badge-orange-border)]' },
  dropped: { label: 'Dropped', bg: 'bg-[var(--badge-red-bg)] text-[var(--badge-red-text)] border-[var(--badge-red-border)]' },
};

const BOOK_STATUS_CONFIG: Record<MediaStatus, StatusStyle> = {
  watching: { label: 'Reading', bg: 'bg-[var(--badge-amber-bg)] text-[var(--badge-amber-text)] border-[var(--badge-amber-border)]' },
  caught_up: { label: 'Caught Up', bg: 'bg-[var(--badge-sky-bg)] text-[var(--badge-sky-text)] border-[var(--badge-sky-border)]' },
  completed: { label: 'Read', bg: 'bg-[var(--badge-emerald-bg)] text-[var(--badge-emerald-text)] border-[var(--badge-emerald-border)]' },
  plan_to_watch: { label: 'Plan to Read', bg: 'bg-[var(--accent-bg)] text-[var(--accent-text)] border-[var(--accent)]/30' },
  on_hold: { label: 'On Hold', bg: 'bg-[var(--badge-orange-bg)] text-[var(--badge-orange-text)] border-[var(--badge-orange-border)]' },
  dropped: { label: 'Did Not Finish', bg: 'bg-[var(--badge-red-bg)] text-[var(--badge-red-text)] border-[var(--badge-red-border)]' },
};

const AUDIOBOOK_STATUS_CONFIG: Record<MediaStatus, StatusStyle> = {
  watching: { label: 'Listening', bg: 'bg-[var(--badge-amber-bg)] text-[var(--badge-amber-text)] border-[var(--badge-amber-border)]' },
  caught_up: { label: 'Caught Up', bg: 'bg-[var(--badge-sky-bg)] text-[var(--badge-sky-text)] border-[var(--badge-sky-border)]' },
  completed: { label: 'Finished', bg: 'bg-[var(--badge-emerald-bg)] text-[var(--badge-emerald-text)] border-[var(--badge-emerald-border)]' },
  plan_to_watch: { label: 'Plan to Listen', bg: 'bg-[var(--accent-bg)] text-[var(--accent-text)] border-[var(--accent)]/30' },
  on_hold: { label: 'On Hold', bg: 'bg-[var(--badge-orange-bg)] text-[var(--badge-orange-text)] border-[var(--badge-orange-border)]' },
  dropped: { label: 'Did Not Finish', bg: 'bg-[var(--badge-red-bg)] text-[var(--badge-red-text)] border-[var(--badge-red-border)]' },
};

const GAME_STATUS_CONFIG: Record<MediaStatus, StatusStyle> = {
  watching: { label: 'Playing', bg: 'bg-[var(--badge-amber-bg)] text-[var(--badge-amber-text)] border-[var(--badge-amber-border)]' },
  caught_up: { label: 'Caught Up', bg: 'bg-[var(--badge-sky-bg)] text-[var(--badge-sky-text)] border-[var(--badge-sky-border)]' },
  completed: { label: 'Completed', bg: 'bg-[var(--badge-emerald-bg)] text-[var(--badge-emerald-text)] border-[var(--badge-emerald-border)]' },
  plan_to_watch: { label: 'Plan to Play', bg: 'bg-[var(--accent-bg)] text-[var(--accent-text)] border-[var(--accent)]/30' },
  on_hold: { label: 'On Hold', bg: 'bg-[var(--badge-orange-bg)] text-[var(--badge-orange-text)] border-[var(--badge-orange-border)]' },
  dropped: { label: 'Dropped', bg: 'bg-[var(--badge-red-bg)] text-[var(--badge-red-text)] border-[var(--badge-red-border)]' },
};

export interface MediaListViewProps {
  items: MediaItem[];
  onClick: (item: MediaItem) => void;
  onQuickIncrement?: (item: MediaItem) => void;
  onQuickToggleMovie?: (item: MediaItem) => void;
  onTogglePin?: (item: MediaItem) => void;
  ratingScale?: RatingScale;
  runtimeDisplayFormat?: RuntimeDisplayFormat;
}

export default function MediaListView({
  items,
  onClick,
  onQuickIncrement,
  onQuickToggleMovie,
  onTogglePin,
  ratingScale = '10',
  runtimeDisplayFormat = 'hours_minutes'
}: MediaListViewProps): React.JSX.Element {
  return (
    <div className="flex flex-col gap-2">
      {items.map(item => {
        const isTv = item.type === 'tv';
        const isBook = item.type === 'book';
        const isGame = item.type === 'game';
        const isAudio = isAudiobookItem(item);
        const statusCfg = isGame
          ? (GAME_STATUS_CONFIG[item.status] || GAME_STATUS_CONFIG.plan_to_watch)
          : isAudio
            ? (AUDIOBOOK_STATUS_CONFIG[item.status] || AUDIOBOOK_STATUS_CONFIG.plan_to_watch)
            : (isBook ? BOOK_STATUS_CONFIG[item.status] : STATUS_CONFIG[item.status]) || (isBook ? BOOK_STATUS_CONFIG.plan_to_watch : STATUS_CONFIG.plan_to_watch);

        const isChapters = isBook && item.progressMode === 'chapters';
        const isTimeMode = isBook && (item.progressMode === 'time' || isAudio);
        const totalEps = item.totalEpisodes || 0;
        const airedEps = (item.airedEpisodesCount !== undefined && item.airedEpisodesCount !== null)
          ? item.airedEpisodesCount
          : totalEps;
        const isActivelyAiring = isTv && isSeasonActivelyAiring(item);
        const hasFutureUnaired = airedEps < totalEps && airedEps > 0;
        const effectiveTvTarget = (hasFutureUnaired && !isActivelyAiring) ? airedEps : totalEps;
        const watchedEps = item.watchedEpisodesCount || 0;
        const totalPages = item.totalPages || 0;
        const currentPage = item.currentPage || 0;
        const totalChapters = item.totalChapters || 0;
        const currentChapter = item.currentChapter || 0;
        const totalDuration = item.totalDurationSeconds || 0;
        const currentDuration = item.currentDurationSeconds || 0;
        const hoursPlayed = Number(item.hoursPlayed) || 0;
        const estimatedHours = Number(item.estimatedPlaytimeHours) || 0;
        const explicitCompletionPct = Number(item.completionPercent) || 0;
        const gamePlatformLabel = item.selectedPlatform || item.platforms?.[0] || item.developer || '';

        const progressPercent = isTv
          ? (effectiveTvTarget > 0 ? Math.min(100, Math.round((watchedEps / effectiveTvTarget) * 100)) : 0)
          : isBook
          ? isTimeMode
            ? (totalDuration > 0 ? Math.min(100, Math.round((currentDuration / totalDuration) * 100)) : 0)
            : isChapters
            ? (totalChapters > 0 ? Math.min(100, Math.round((currentChapter / totalChapters) * 100)) : 0)
            : (totalPages > 0 ? Math.min(100, Math.round((currentPage / totalPages) * 100)) : 0)
          : isGame
          ? explicitCompletionPct > 0
            ? Math.min(100, Math.round(explicitCompletionPct))
            : item.status === 'completed'
            ? 100
            : estimatedHours > 0 && hoursPlayed > 0
            ? Math.min(100, Math.round((hoursPlayed / estimatedHours) * 100))
            : 0
          : 0;

        const isCompleted = isTv
          ? (totalEps > 0 && watchedEps >= totalEps)
          : isBook
          ? isTimeMode
            ? (totalDuration > 0 && currentDuration >= totalDuration) || item.status === 'completed'
            : isChapters
            ? (totalChapters > 0 && currentChapter >= totalChapters) || item.status === 'completed'
            : (totalPages > 0 && currentPage >= totalPages) || item.status === 'completed'
          : isGame
          ? item.status === 'completed' || explicitCompletionPct >= 100
          : item.status === 'completed';

        const countdown = isTv && (item.nextAirDate || item.nextAirstamp)
          ? getEpisodeCountdown(item.nextAirDate || undefined, item.nextAirstamp, item.networkTimezone)
          : null;

        const handleQuickAction = (e: React.MouseEvent<HTMLButtonElement>) => {
          e.stopPropagation();
          if (isTv || isBook || isGame) {
            if (onQuickIncrement) onQuickIncrement(item);
          } else {
            if (onQuickToggleMovie) onQuickToggleMovie(item);
          }
        };

        const userRatingFormatted = formatRating(item.rating, ratingScale);
        const communityRatingFormatted = formatRating(item.communityRating, ratingScale);

        return (
          <MediaItemSurface
            key={item.id}
            className="group flex items-center gap-3 sm:gap-4 p-2.5 sm:p-3 rounded-xl bg-[var(--card-bg)] border border-[var(--border-light)] hover:border-[var(--accent)] hover:shadow-md transition-all cursor-pointer select-none"
          >
            {/* Poster Thumbnail */}
            <div className="w-10 sm:w-12 aspect-[2/3] rounded-lg overflow-hidden bg-[var(--bg-primary)] shrink-0 border border-[var(--border-light)]">
              {item.posterUrl ? (
                <img
                  src={item.posterUrl}
                  alt={item.title}
                  className="w-full h-full object-cover transition-transform group-hover:scale-105"
                  loading="lazy"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-[var(--text-secondary)]">
                  {isGame ? <Gamepad2 className="w-4 h-4 opacity-50 text-violet-400" /> : isTv ? <Tv className="w-4 h-4 opacity-50" /> : isBook ? <BookOpen className="w-4 h-4 opacity-50" /> : <Film className="w-4 h-4 opacity-50" />}
                </div>
              )}
            </div>

            {/* Title & Metadata */}
            <div className="flex-1 min-w-0 flex flex-col justify-center">
              <div className="flex items-center gap-2 mb-0.5 flex-wrap">
                <MediaPrimaryTrigger
                  onClick={() => onClick(item)}
                  title={item.title}
                  headingClassName="min-w-0 max-w-full"
                  buttonClassName="block max-w-full"
                  textClassName="block font-semibold text-sm text-[var(--text-primary)] group-hover:text-[var(--accent-text)] transition-colors truncate"
                >
                  {item.title}
                </MediaPrimaryTrigger>
                <span className="text-[10px] px-1.5 py-0.5 rounded font-semibold bg-[var(--bg-tertiary)] text-[var(--text-secondary)] shrink-0 flex items-center gap-1">
                  {isGame ? <Gamepad2 className="w-2.5 h-2.5 text-violet-400" /> : isAudio ? <Headphones className="w-2.5 h-2.5 text-[var(--accent-text)]" /> : null}
                  <span>{isGame ? 'Game' : isAudio ? 'Audiobook' : isTv ? 'TV' : isBook ? 'Book' : 'Movie'}</span>
                </span>
                <span className="text-xs text-[var(--text-secondary)] font-mono shrink-0">
                  ({isGame ? (gamePlatformLabel ? `${gamePlatformLabel}${item.year && item.year !== 'N/A' ? ` • ${item.year}` : ''}` : item.year || 'N/A') : isAudio && item.narrator ? `🎙️ ${item.narrator}` : (isBook && item.author ? item.author : item.year || 'N/A')})
                </span>
                {item.certification && (
                  <span className="text-[9px] px-1 py-0 rounded font-bold border border-[var(--border-light)] text-[var(--text-secondary)] uppercase tracking-wider shrink-0">
                    {item.certification}
                  </span>
                )}
                {!isTv && !isBook && !isGame && item.runtime && item.runtime > 0 && (
                  <span className="text-xs text-[var(--text-secondary)] font-mono shrink-0 flex items-center gap-0.5">
                    <Clock className="w-2.5 h-2.5 text-zinc-400" />
                    <span>{formatRuntime(item.runtime, runtimeDisplayFormat)}</span>
                  </span>
                )}
              </div>

              {/* Status pill & countdown */}
              <div className="flex items-center gap-2 flex-wrap">
                <span className={`px-2 py-0.5 rounded text-[10px] font-medium border ${statusCfg.bg}`}>
                  {statusCfg.label}
                </span>

                {countdown && !countdown.isAired && (
                  <span className="flex items-center gap-1 text-[10px] text-[var(--badge-sky-text)] font-medium truncate">
                    <Clock className="w-2.5 h-2.5" />
                    <span>Next: {countdown.label}</span>
                  </span>
                )}

                {item.lists && item.lists.length > 0 && (
                  <span className="text-[10px] text-[var(--accent-text)] font-medium truncate hidden md:inline">
                    📁 {item.lists[0]}{item.lists.length > 1 ? ` +${item.lists.length - 1}` : ''}
                  </span>
                )}

                {item.collectionName && (
                  <span className="text-[10px] text-[var(--badge-purple-text)] font-medium truncate hidden lg:inline" title={`Part of ${item.collectionName}`}>
                    ✨ {item.nextFranchiseMovieTitle ? `Next: ${item.nextFranchiseMovieTitle}` : item.collectionName}
                  </span>
                )}
              </div>
            </div>

            {/* Progress Section */}
            <div className="w-32 sm:w-44 shrink-0 hidden xs:flex flex-col justify-center gap-1">
              <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] font-medium">
                <span className="truncate">
                  {isTv ? (
                    item.currentSeason ? `S${item.currentSeason}E${item.currentEpisode || 0}` : 'Not started'
                  ) : isBook ? (
                    isTimeMode ? (
                      totalDuration > 0
                        ? `${formatAudioDuration(currentDuration)}/${formatAudioDuration(totalDuration)}`
                        : `${formatAudioDuration(currentDuration)}`
                    ) : isChapters ? (
                      `Ch ${currentChapter}`
                    ) : (
                      `${currentPage} p`
                    )
                  ) : isGame ? (
                    estimatedHours > 0
                      ? `${hoursPlayed}h / ~${estimatedHours}h`
                      : hoursPlayed > 0
                        ? `${hoursPlayed}h played`
                        : item.status === 'completed'
                          ? 'Completed'
                          : 'Plan to Play'
                  ) : (
                    item.status === 'completed' ? 'Watched' : 'Watchlist'
                  )}
                </span>
                {(isTv || isBook || isGame) && (
                  <span className="font-mono text-[var(--text-primary)] text-[10px]">
                    {progressPercent}%
                  </span>
                )}
              </div>

              {(isTv || isBook || isGame) && (
                <div className="w-full h-1.5 bg-[var(--bg-tertiary)] rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all duration-300 rounded-full ${
                      isCompleted
                        ? 'bg-emerald-500'
                        : item.status === 'caught_up'
                        ? 'bg-sky-500'
                        : isGame
                        ? 'bg-gradient-to-r from-violet-500 to-[var(--accent)]'
                        : 'bg-gradient-to-r from-[var(--accent)] to-[#30d158]'
                    }`}
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
              )}

              {isTv && Boolean(item.remainingRuntimeMinutes && item.remainingRuntimeMinutes > 0 && !isCompleted && item.status !== 'caught_up') && (
                <div className="flex items-center justify-between text-[9px] text-[var(--text-secondary)]">
                  <span className="flex items-center gap-0.5">
                    <Clock className="w-2.5 h-2.5 text-sky-400" />
                    <span>Left:</span>
                  </span>
                  <span className="font-mono text-[var(--text-primary)] font-medium">
                    {formatRuntime(item.remainingRuntimeMinutes, runtimeDisplayFormat)}
                  </span>
                </div>
              )}
            </div>

            {/* Rating Column */}
            <div className="w-16 sm:w-20 shrink-0 flex items-center justify-end gap-1.5">
              {userRatingFormatted ? (
                <span className="flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[var(--accent)]/15 border border-[var(--accent)]/30 text-xs font-bold text-[#ffd60a]" title={`My Rating: ${userRatingFormatted} / ${ratingScale}`}>
                  <Star className="w-3 h-3 fill-[#ffd60a] text-[#ffd60a]" />
                  <span>{userRatingFormatted}</span>
                </span>
              ) : communityRatingFormatted ? (
                <span className="flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[var(--bg-tertiary)] border border-[var(--border-light)] text-xs font-medium text-[var(--text-secondary)]" title={`Public / Community Rating: ${communityRatingFormatted} / ${ratingScale}${item.communityRatingCount ? ` (${item.communityRatingCount.toLocaleString()} votes)` : ''}`}>
                  <Globe className="w-3 h-3 text-sky-400" />
                  <span className="font-bold text-[var(--text-primary)]">{communityRatingFormatted}</span>
                </span>
              ) : null}
            </div>

            {/* Actions: Pin & Quick Action */}
            <MediaActionSlot className="shrink-0 flex items-center gap-1.5">
              {onTogglePin && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onTogglePin(item);
                  }}
                  aria-label={item.isPinned ? `Unpin ${item.title} from top` : `Pin ${item.title} to top`}
                  aria-pressed={Boolean(item.isPinned)}
                  className={`flex items-center justify-center min-w-6 min-h-6 p-1.5 rounded-lg text-xs transition-all active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--card-bg)] ${
                    item.isPinned
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-xs'
                      : 'bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-light)]'
                  }`}
                  title={item.isPinned ? 'Unpin from top' : 'Pin to top of library'}
                >
                  <Pin aria-hidden="true" className={`w-3.5 h-3.5 ${item.isPinned ? 'fill-current' : ''}`} />
                </button>
              )}

              {isTv && !isCompleted && item.status !== 'caught_up' && (
                <button
                  type="button"
                  onClick={handleQuickAction}
                  aria-label={`+1 Ep for ${item.title}`}
                  className="flex items-center justify-center gap-1 min-w-6 min-h-6 px-2.5 py-1 rounded-lg bg-[var(--accent)] hover:brightness-110 text-[var(--accent-fg)] text-xs font-bold transition-all active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--card-bg)]"
                  title="Quick mark +1 episode watched"
                >
                  <Plus aria-hidden="true" className="w-3 h-3 sm:hidden" />
                  <span className="hidden sm:inline">+1 Ep</span>
                </button>
              )}

              {isBook && !isCompleted && (
                <button
                  type="button"
                  onClick={handleQuickAction}
                  aria-label={
                    isTimeMode
                      ? `+15m for ${item.title}`
                      : isChapters
                      ? `+1 Ch for ${item.title}`
                      : `+10 p for ${item.title}`
                  }
                  className="flex items-center justify-center gap-1 min-w-6 min-h-6 px-2.5 py-1 rounded-lg bg-[var(--accent)] hover:brightness-110 text-[var(--accent-fg)] text-xs font-bold transition-all active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--card-bg)]"
                  title={isTimeMode ? 'Quick listen +15 mins' : (isChapters ? 'Quick read +1 chapter' : 'Quick read +10 pages')}
                >
                  <Plus aria-hidden="true" className="w-3 h-3 sm:hidden" />
                  <span className="hidden sm:inline">{isTimeMode ? '+15m' : (isChapters ? '+1 Ch' : '+10 p')}</span>
                </button>
              )}

              {isGame && !isCompleted && (
                <button
                  type="button"
                  onClick={handleQuickAction}
                  aria-label={`+1h played for ${item.title}`}
                  className="flex items-center justify-center gap-1 min-w-6 min-h-6 px-2.5 py-1 rounded-lg bg-[var(--accent)] hover:brightness-110 text-[var(--accent-fg)] text-xs font-bold transition-all active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--card-bg)]"
                  title="Quick log +1 hour played"
                >
                  <Plus aria-hidden="true" className="w-3 h-3 sm:hidden" />
                  <span className="hidden sm:inline">+1h</span>
                </button>
              )}

              {!isTv && !isBook && !isGame && !isCompleted && (
                <button
                  type="button"
                  onClick={handleQuickAction}
                  aria-label={`Mark ${item.title} as watched`}
                  className="flex items-center justify-center gap-1 min-w-6 min-h-6 px-2.5 py-1 rounded-lg bg-[var(--accent)] hover:brightness-110 text-[var(--accent-fg)] text-xs font-bold transition-all active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--card-bg)]"
                  title="Mark as Watched"
                >
                  <Check aria-hidden="true" className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Watched</span>
                </button>
              )}
            </MediaActionSlot>
          </MediaItemSurface>
        );
      })}
    </div>
  );
}
