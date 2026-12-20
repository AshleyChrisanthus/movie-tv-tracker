import React from 'react';
import { Film, Tv, Star, Check, Clock, BookOpen, Globe, Headphones, Play, Pin, Gamepad2 } from 'lucide-react';
import type { MediaItem, MediaStatus, RatingScale, GridDensity, RuntimeDisplayFormat } from '../types';
import { getEpisodeCountdown } from '../utils/timezone';
import { formatRating } from '../utils/rating';
import { isAudiobookItem, formatAudioDuration } from '../utils/audioDuration';
import { getMovieStreamingStatus } from '../utils/region';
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

export interface MediaCardProps {
  item: MediaItem;
  onClick: (item: MediaItem) => void;
  onQuickIncrement?: (item: MediaItem) => void;
  onQuickToggleMovie?: (item: MediaItem) => void;
  onTogglePin?: (item: MediaItem) => void;
  ratingScale?: RatingScale;
  runtimeDisplayFormat?: RuntimeDisplayFormat;
  density?: GridDensity;
}

export default function MediaCard({
  item,
  onClick,
  onQuickIncrement,
  onQuickToggleMovie,
  onTogglePin,
  ratingScale = '10',
  runtimeDisplayFormat = 'hours_minutes',
  density = 'comfortable'
}: MediaCardProps): React.JSX.Element {
  const isTv = item.type === 'tv';
  const isBook = item.type === 'book';
  const isGame = item.type === 'game';
  const isAudio = isAudiobookItem(item);
  const statusCfg = isGame
    ? (GAME_STATUS_CONFIG[item.status] || GAME_STATUS_CONFIG.plan_to_watch)
    : isAudio
      ? (AUDIOBOOK_STATUS_CONFIG[item.status] || AUDIOBOOK_STATUS_CONFIG.plan_to_watch)
      : (isBook ? BOOK_STATUS_CONFIG[item.status] : STATUS_CONFIG[item.status]) || (isBook ? BOOK_STATUS_CONFIG.plan_to_watch : STATUS_CONFIG.plan_to_watch);

  // TV / Book / Audiobook progress calculation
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

  // Next episode countdown calculation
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

  return (
    <MediaItemSurface
      className={`group flex flex-col bg-[var(--card-bg)] border border-[var(--border-light)] hover:border-[var(--accent)] ${
        density === 'compact' ? 'rounded-xl' : 'rounded-2xl'
      } overflow-hidden cursor-pointer transition-all duration-300 hover:shadow-xl hover:-translate-y-1`}
    >
      {/* Content (rendered first in DOM with order-2 so Tab order flows: title -> pin -> quick action) */}
      <div className={`order-2 ${density === 'compact' ? 'p-2 gap-1' : 'p-3.5 gap-2.5'} flex flex-col flex-1 justify-between`}>
        <div>
          {/* Title Row - full width without rating crowding */}
          <div className="flex items-start justify-between gap-1 mb-0.5">
            <MediaPrimaryTrigger
              onClick={() => onClick(item)}
              title={item.title}
              headingClassName="min-w-0 flex-1"
              buttonClassName="block w-full"
              textClassName={`block font-semibold ${density === 'compact' ? 'text-[11px] sm:text-xs leading-snug' : 'text-sm'} text-[var(--text-primary)] group-hover:text-[var(--accent-text)] transition-colors break-words`}
            >
              {item.title}
            </MediaPrimaryTrigger>
          </div>

          {/* Line 2: Year/Narrator (Left) • Status (Right) & Line 3: Content Rating / Book Year (Left) • Ratings (Right) */}
          {(() => {
            const hasAuthorOrNarrator = isAudio ? Boolean(item.narrator || item.author) : (isBook ? Boolean(item.author) : false);
            const showBookYear = isBook && Boolean(hasAuthorOrNarrator && item.year && item.year !== 'N/A');
            const showGameYear = isGame && Boolean(gamePlatformLabel && item.year && item.year !== 'N/A');
            const line2LeftText = isGame
              ? (gamePlatformLabel || item.year || 'N/A')
              : isAudio && item.narrator
                ? `🎙️ ${item.narrator}`
                : isBook && item.author
                  ? item.author
                  : (item.year || 'N/A');
            const line2Title = isGame
              ? (gamePlatformLabel || (item.year ? String(item.year) : undefined))
              : isAudio && item.narrator
                ? `Narrated by ${item.narrator}`
                : isBook && item.author
                  ? item.author
                  : (item.year ? String(item.year) : undefined);

            return (
              <>
                <div className={`flex items-center justify-between ${density === 'compact' ? 'gap-1 text-[10px]' : 'gap-1.5 text-xs'} text-[var(--text-secondary)]`}>
                  <span className="truncate max-w-[130px]" title={line2Title}>
                    {line2LeftText}
                  </span>
                  <span className={`rounded-md font-medium border ${statusCfg.bg} ${density === 'compact' ? 'px-1 py-0 text-[9px]' : 'px-2 py-0.2 text-[10px]'} shrink-0`}>
                    {statusCfg.label}
                  </span>
                </div>

                {(item.certification || showBookYear || showGameYear || item.rating || item.communityRating) && (
                  <div className={`flex items-center justify-between ${density === 'compact' ? 'mt-0.5 text-[9px]' : 'mt-1 text-[10px]'} gap-1.5`}>
                    <div className="flex items-center gap-1.5">
                      {(showBookYear || showGameYear) && (
                        <span className="font-medium text-[var(--text-secondary)]">
                          {item.year}
                        </span>
                      )}
                      {item.certification && (
                        <span className="px-1 py-0 rounded border border-[var(--border-light)] text-[9px] font-bold text-[var(--text-secondary)] uppercase tracking-wider">
                          {item.certification}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 ml-auto shrink-0">
                      {formatRating(item.rating, ratingScale) ? (
                        <span className={`flex items-center gap-0.5 rounded-md bg-[var(--accent)]/15 border border-[var(--accent)]/30 ${density === 'compact' ? 'text-[9px] px-1 py-0' : 'text-[10px] px-1.5 py-0.2'} font-bold text-[#ffd60a] shrink-0`} title={`My Rating: ${formatRating(item.rating, ratingScale)} / ${ratingScale}`}>
                          <Star className={`${density === 'compact' ? 'w-2 h-2' : 'w-2.5 h-2.5'} fill-[#ffd60a] text-[#ffd60a]`} />
                          <span>{formatRating(item.rating, ratingScale)}</span>
                        </span>
                      ) : null}
                      {formatRating(item.communityRating, ratingScale) ? (
                        <span className={`flex items-center gap-0.5 rounded-md bg-[var(--bg-tertiary)] border border-[var(--border-light)] ${density === 'compact' ? 'text-[9px] px-1 py-0' : 'text-[10px] px-1.5 py-0.2'} font-medium text-[var(--text-secondary)] shrink-0`} title={`Public / Community Rating: ${formatRating(item.communityRating, ratingScale)} / ${ratingScale}${item.communityRatingCount ? ` (${item.communityRatingCount.toLocaleString()} votes)` : ''}`}>
                          <Globe className={`${density === 'compact' ? 'w-2 h-2 text-sky-400' : 'w-2.5 h-2.5 text-sky-400'}`} />
                          <span className="font-bold text-[var(--text-primary)]">{formatRating(item.communityRating, ratingScale)}</span>
                        </span>
                      ) : null}
                    </div>
                  </div>
                )}
              </>
            );
          })()}

          {item.lists && item.lists.length > 0 && (
            <div className={`flex items-center gap-1 ${density === 'compact' ? 'mt-1' : 'mt-1.5'} flex-wrap`}>
              {item.lists.slice(0, 2).map(listName => (
                <span
                  key={listName}
                  className={`rounded font-medium bg-[var(--bg-tertiary)] text-[var(--accent-text)] border border-[var(--border-light)] truncate max-w-[100px] ${
                    density === 'compact' ? 'px-1 py-0 text-[9px]' : 'px-1.5 py-0.5 text-[10px]'
                  }`}
                >
                  📁 {listName}
                </span>
              ))}
              {item.lists.length > 2 && (
                <span className="text-[9px] text-[var(--text-secondary)] font-mono">
                  +{item.lists.length - 2}
                </span>
              )}
            </div>
          )}
        </div>

        {/* TV Progress Details (App Directory slim track) */}
        {isTv && (
          <div className={`${density === 'compact' ? 'pt-1' : 'pt-2'} border-t border-[var(--border-light)]`}>
            <div className={`flex items-center justify-between text-[var(--text-secondary)] font-medium ${
              density === 'compact' ? 'text-[9px] sm:text-[10px] mb-1' : 'text-[11px] mb-1.5'
            }`}>
              <span>
                {item.currentSeason ? `S${item.currentSeason} ` : ''}
                {item.currentEpisode ? `E${item.currentEpisode}` : ''}
                {(!item.currentSeason && !item.currentEpisode) ? 'Not started' : ''}
              </span>
              <span className="font-mono text-[var(--text-primary)]">
                {hasFutureUnaired && !isActivelyAiring
                  ? `${watchedEps}/${airedEps} aired (${progressPercent}%)`
                  : `${watchedEps}/${totalEps} eps (${progressPercent}%)`}
              </span>
            </div>

            {/* Apple Slim Progress Track */}
            <div className={`w-full bg-[var(--bg-tertiary)] rounded-full overflow-hidden ${density === 'compact' ? 'h-1' : 'h-1.5'}`}>
              <div
                className={`h-full transition-all duration-300 rounded-full ${
                  isCompleted
                    ? 'bg-emerald-500'
                    : item.status === 'caught_up'
                    ? 'bg-sky-500'
                    : 'bg-gradient-to-r from-[var(--accent)] to-[#30d158]'
                }`}
                style={{ width: `${progressPercent}%` }}
              />
            </div>

            {/* TV Remaining Runtime (Issue #60) */}
            {Boolean(item.remainingRuntimeMinutes && item.remainingRuntimeMinutes > 0 && !isCompleted && item.status !== 'caught_up') && (
              <div className={`flex items-center justify-between text-[var(--text-secondary)] font-medium ${
                density === 'compact' ? 'mt-1 text-[9px]' : 'mt-1.5 text-[10px]'
              }`}>
                <span className="flex items-center gap-1 text-[var(--text-secondary)]">
                  <Clock className="w-2.5 h-2.5 text-sky-400 shrink-0" />
                  <span>Remaining</span>
                </span>
                <span className="font-mono font-medium text-[var(--text-primary)]">
                  {formatRuntime(item.remainingRuntimeMinutes, runtimeDisplayFormat)} left
                </span>
              </div>
            )}

            {/* Localized Next Episode Countdown */}
            {countdown && !countdown.isAired && (
              <div className={`flex items-center gap-1 rounded-md bg-[var(--badge-sky-bg)] border border-[var(--badge-sky-border)] text-[var(--badge-sky-text)] font-medium ${
                density === 'compact' ? 'mt-1 px-1.5 py-0.5 text-[9px]' : 'mt-2 px-2 py-1 text-[10px]'
              }`}>
                <Clock className="w-2.5 h-2.5 shrink-0 text-current" />
                <span className="truncate">
                  {item.nextEpisodeSeason && item.nextEpisodeNumber
                    ? `S${item.nextEpisodeSeason}E${item.nextEpisodeNumber} drops ${countdown.label}`
                    : `Next ep drops ${countdown.label}`}
                </span>
              </div>
            )}

            {/* TV Streaming Provider Badge (Issue #46) */}
            {item.streamingProviders && item.streamingProviders.length > 0 && (
              <div
                className={`flex items-center gap-1.5 rounded-md font-medium truncate bg-[var(--badge-emerald-bg)] border border-[var(--badge-emerald-border)] text-[var(--badge-emerald-text)] ${
                  density === 'compact' ? 'mt-1 px-1.5 py-0.5 text-[9px]' : 'mt-1.5 px-2 py-0.5 text-[10px]'
                }`}
                title={`Streaming on ${item.streamingProviders.map(p => p.name).join(', ')}`}
              >
                {item.streamingProviders[0]?.logoUrl ? (
                  <img
                    src={item.streamingProviders[0].logoUrl}
                    alt={item.streamingProviders[0].name}
                    className="w-3 h-3 rounded object-cover shrink-0"
                  />
                ) : (
                  <Play className="w-2.5 h-2.5 fill-current shrink-0" />
                )}
                <span className="truncate">
                  Streaming on {item.streamingProviders[0].name}
                  {item.streamingProviders.length > 1 ? ` +${item.streamingProviders.length - 1}` : ''}
                </span>
              </div>
            )}
          </div>
        )}

        {/* Book / Audiobook Progress Details */}
        {isBook && (
          <div className={`${density === 'compact' ? 'pt-1' : 'pt-2'} border-t border-[var(--border-light)]`}>
            <div className={`flex items-center justify-between text-[var(--text-secondary)] font-medium ${
              density === 'compact' ? 'text-[9px] sm:text-[10px] mb-1' : 'text-[11px] mb-1.5'
            }`}>
              <span>{isCompleted ? 'Finished' : (isAudio ? 'Listening' : 'Reading')}</span>
              <span className="font-mono text-[var(--text-primary)]">
                {isTimeMode ? (
                  totalDuration > 0
                    ? `${formatAudioDuration(currentDuration)}/${formatAudioDuration(totalDuration)} (${progressPercent}%)`
                    : `${formatAudioDuration(currentDuration)} listened`
                ) : isChapters ? (
                  totalChapters > 0
                    ? `Ch ${currentChapter}/${totalChapters} (${progressPercent}%)`
                    : `${currentChapter} ch read`
                ) : (
                  totalPages > 0
                    ? `${currentPage}/${totalPages} p (${progressPercent}%)`
                    : `${currentPage} p read`
                )}
              </span>
            </div>

            {/* Slim Reading / Listening Progress Track */}
            {(totalPages > 0 || totalChapters > 0 || totalDuration > 0) && (
              <div className={`w-full bg-[var(--bg-tertiary)] rounded-full overflow-hidden ${density === 'compact' ? 'h-1' : 'h-1.5'}`}>
                <div
                  className={`h-full transition-all duration-300 rounded-full ${
                    isCompleted
                      ? 'bg-emerald-500'
                      : 'bg-gradient-to-r from-[var(--accent)] to-[#30d158]'
                  }`}
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            )}

            {/* Total count not set hint */}
            {((isTimeMode && totalDuration === 0) || (isChapters && totalChapters === 0) || (!isTimeMode && !isChapters && totalPages === 0)) && (
              <div className="mt-0.5 text-[9px] text-[var(--text-secondary)] italic">
                Total {isTimeMode ? 'runtime' : isChapters ? 'chapters' : 'pages'} not set
              </div>
            )}
          </div>
        )}

        {/* Game Progress Details (Issue #75) */}
        {isGame && (
          <div className={`${density === 'compact' ? 'pt-1' : 'pt-2'} border-t border-[var(--border-light)] flex flex-col gap-1`}>
            <div className={`flex items-center justify-between text-[var(--text-secondary)] font-medium ${
              density === 'compact' ? 'text-[9px] sm:text-[10px]' : 'text-[11px]'
            }`}>
              <span className="flex items-center gap-1 truncate">
                <Clock className="w-2.5 h-2.5 text-violet-400 shrink-0" />
                <span className="font-mono text-[var(--text-primary)]">
                  {estimatedHours > 0 ? `${hoursPlayed}h / ~${estimatedHours}h` : `${hoursPlayed}h played`}
                </span>
              </span>
              <span className="font-mono text-[var(--text-primary)] shrink-0">
                {progressPercent}%
              </span>
            </div>

            {(progressPercent > 0 || hoursPlayed > 0) && (
              <div className={`w-full bg-[var(--bg-tertiary)] rounded-full overflow-hidden ${density === 'compact' ? 'h-1' : 'h-1.5'}`}>
                <div
                  className={`h-full transition-all duration-300 rounded-full ${
                    isCompleted ? 'bg-emerald-500' : 'bg-gradient-to-r from-violet-500 to-[var(--accent)]'
                  }`}
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            )}

            {(item.gameFranchiseName || item.gameCollectionName || (item.developer && item.selectedPlatform)) && (
              <div className={`text-[var(--text-secondary)] truncate ${density === 'compact' ? 'text-[9px]' : 'text-[10px]'}`}>
                {item.gameFranchiseName || item.gameCollectionName || item.developer}
              </div>
            )}
          </div>
        )}

        {/* Movie status hint & Franchise info (Issue #34, #46, #60) */}
        {!isTv && !isBook && !isGame && (() => {
          const movieStatus = getMovieStreamingStatus(item);
          return (
            <div className={`${density === 'compact' ? 'pt-1' : 'pt-2'} border-t border-[var(--border-light)] flex flex-col gap-1`}>
              {/* Movie Runtime (Issue #60) - placed in identical position and style as TV series */}
              {Boolean(item.runtime && item.runtime > 0) && (
                <div className={`flex items-center justify-between text-[var(--text-secondary)] font-medium ${
                  density === 'compact' ? 'text-[9px]' : 'text-[10px]'
                }`}>
                  <span className="flex items-center gap-1 text-[var(--text-secondary)]">
                    <Clock className="w-2.5 h-2.5 text-sky-400 shrink-0" />
                    <span>Runtime</span>
                  </span>
                  <span className="font-mono font-medium text-[var(--text-primary)]">
                    {formatRuntime(item.runtime, runtimeDisplayFormat)}
                  </span>
                </div>
              )}

              {/* Streaming or Release status badge */}
              {movieStatus && movieStatus.state !== 'unknown' && movieStatus.state !== 'released' && (
                <div
                  className={`flex items-center gap-1.5 rounded-md font-medium truncate ${
                    movieStatus.state === 'streaming'
                      ? 'bg-[var(--badge-emerald-bg)] border border-[var(--badge-emerald-border)] text-[var(--badge-emerald-text)]'
                      : movieStatus.state === 'digital_upcoming'
                      ? 'bg-[var(--badge-sky-bg)] border border-[var(--badge-sky-border)] text-[var(--badge-sky-text)]'
                      : movieStatus.state === 'in_theaters'
                      ? 'bg-[var(--badge-amber-bg)] border border-[var(--badge-amber-border)] text-[var(--badge-amber-text)]'
                      : 'bg-[var(--badge-purple-bg)] border border-[var(--badge-purple-border)] text-[var(--badge-purple-text)]'
                  } ${density === 'compact' ? 'px-1.5 py-0.5 text-[9px]' : 'px-2 py-0.5 text-[10px]'}`}
                  title={movieStatus.badgeDetail || movieStatus.badgeLabel}
                >
                  {movieStatus.state === 'streaming' ? (
                    movieStatus.primaryProvider?.logoUrl ? (
                      <img
                        src={movieStatus.primaryProvider.logoUrl}
                        alt={movieStatus.primaryProvider.name}
                        className="w-3 h-3 rounded object-cover shrink-0"
                      />
                    ) : (
                      <Play className="w-2.5 h-2.5 fill-current shrink-0" />
                    )
                  ) : movieStatus.state === 'digital_upcoming' ? (
                    <Clock className="w-2.5 h-2.5 shrink-0 text-current" />
                  ) : (
                    <Film className="w-2.5 h-2.5 shrink-0 text-current" />
                  )}
                  <span className="truncate">{movieStatus.badgeLabel}</span>
                </div>
              )}

              {/* Status and Franchise metadata row */}
              <div className={`text-[var(--text-secondary)] flex items-center justify-between gap-1 ${
                density === 'compact' ? 'text-[9px] sm:text-[10px]' : 'text-[11px]'
              }`}>
                <span>{item.status === 'completed' ? 'Watched' : 'In Watchlist'}</span>
                {item.collectionName && (
                  <span
                    className="truncate text-[var(--accent-text)] font-medium text-[9px] sm:text-[10px] max-w-[130px]"
                    title={`Part of ${item.collectionName}`}
                  >
                    {item.nextFranchiseMovieTitle ? `Next: ${item.nextFranchiseMovieTitle}` : item.collectionName}
                  </span>
                )}
              </div>
            </div>
          );
        })()}
      </div>

      {/* Poster Container (order-1 visually on top; pointer-events-none lets clicks hit stretched title button while MediaActionSlot re-enables pointer events) */}
      <div className={`order-1 relative w-full overflow-hidden bg-[var(--bg-primary)] pointer-events-none ${
        isAudio ? 'aspect-square' : (density === 'compact' ? 'aspect-[3/4] max-h-[175px] sm:max-h-[195px]' : 'aspect-[2/3]')
      }`}>
        {item.posterUrl ? (
          <img
            src={item.posterUrl}
            alt={item.title}
            className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
            loading="lazy"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center bg-[var(--bg-secondary)] text-[var(--text-secondary)] p-3 text-center">
            {isGame ? <Gamepad2 className="w-8 h-8 mb-1.5 opacity-40 text-violet-400" /> : isTv ? <Tv className="w-8 h-8 mb-1.5 opacity-40" /> : isBook ? <BookOpen className="w-8 h-8 mb-1.5 opacity-40" /> : <Film className="w-8 h-8 mb-1.5 opacity-40" />}
            <span className="text-[11px] font-medium text-[var(--text-secondary)] line-clamp-2">{item.title}</span>
          </div>
        )}

        {/* Type Badge */}
        <div className={`absolute pointer-events-none ${density === 'compact' ? 'top-1.5 left-1.5' : 'top-2.5 left-2.5'}`}>
          <span className={`flex items-center gap-1 rounded-lg bg-black/65 backdrop-blur-md border border-white/10 font-semibold text-white ${
            density === 'compact' ? 'px-1.5 py-0.5 text-[9px]' : 'px-2 py-0.5 text-[11px]'
          }`}>
            {isGame ? (
              <Gamepad2 className={density === 'compact' ? 'w-2.5 h-2.5 text-violet-400' : 'w-3 h-3 text-violet-400'} />
            ) : isAudio ? (
              <Headphones className={density === 'compact' ? 'w-2.5 h-2.5 text-[var(--accent-text)]' : 'w-3 h-3 text-[var(--accent-text)]'} />
            ) : isTv ? (
              <Tv className={density === 'compact' ? 'w-2.5 h-2.5 text-[var(--accent-text)]' : 'w-3 h-3 text-[var(--accent-text)]'} />
            ) : isBook ? (
              <BookOpen className={density === 'compact' ? 'w-2.5 h-2.5 text-[var(--accent-text)]' : 'w-3 h-3 text-[var(--accent-text)]'} />
            ) : (
              <Film className={density === 'compact' ? 'w-2.5 h-2.5 text-[var(--accent-text)]' : 'w-3 h-3 text-[var(--accent-text)]'} />
            )}
            <span>{isGame ? 'Game' : isAudio ? 'Audiobook' : isTv ? 'TV' : isBook ? 'Book' : 'Movie'}</span>
          </span>
        </div>

        {/* Pin / Unpin Button overlay at top right of poster (Issue #47, #50) */}
        {onTogglePin && (
          <div className={`absolute ${density === 'compact' ? 'top-1.5 right-1.5' : 'top-2.5 right-2.5'}`}>
            <MediaActionSlot className="flex items-center gap-1">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onTogglePin(item);
                }}
                aria-label={item.isPinned ? `Unpin ${item.title} from top` : `Pin ${item.title} to top`}
                aria-pressed={Boolean(item.isPinned)}
                className={`flex items-center justify-center rounded-full backdrop-blur-md transition-all active:scale-90 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--card-bg)] ${
                  density === 'compact' ? 'w-6 h-6 p-1' : 'min-w-6 min-h-6 p-1.5'
                } ${
                  item.isPinned
                    ? 'opacity-100 bg-[var(--accent)] text-[var(--accent-fg)] shadow-md shadow-[var(--accent)]/30 ring-1 ring-white/20'
                    : 'opacity-100 bg-black/50 hover:bg-black/80 text-white/70 hover:text-white border border-white/15 hover:border-white/30 hover:scale-105'
                }`}
                title={item.isPinned ? 'Unpin from top' : 'Pin to top of library'}
              >
                <Pin aria-hidden="true" className={`${density === 'compact' ? 'w-2.5 h-2.5' : 'w-3.5 h-3.5'} ${item.isPinned ? 'fill-current' : ''}`} />
              </button>
            </MediaActionSlot>
          </div>
        )}

        {/* Quick Action Button / Caught-Up Badge overlay at bottom right of poster */}
        <div className={`absolute ${density === 'compact' ? 'bottom-1.5 right-1.5' : 'bottom-2.5 right-2.5'}`}>
          {isTv && item.status === 'caught_up' ? (
            <span
              className={`flex items-center gap-1 rounded-xl bg-emerald-600/90 text-white font-bold shadow-lg shadow-emerald-500/20 backdrop-blur-sm pointer-events-none ${
                density === 'compact' ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-1 text-xs'
              }`}
              title="Caught Up with all released episodes"
            >
              <span>📈</span>
              <span>{watchedEps}/{effectiveTvTarget}</span>
            </span>
          ) : (
            <MediaActionSlot>
              {isTv && !isCompleted && item.status !== 'caught_up' && (
                <button
                  type="button"
                  onClick={handleQuickAction}
                  aria-label={`+1 Ep for ${item.title}`}
                  className={`flex items-center justify-center gap-1 min-w-6 min-h-6 rounded-xl bg-[var(--accent)] hover:brightness-110 text-[var(--accent-fg)] font-bold shadow-lg shadow-[var(--accent)]/30 backdrop-blur-sm transition-all active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--card-bg)] ${
                    density === 'compact' ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1.5 text-xs'
                  }`}
                  title="Quick mark +1 episode watched"
                >
                  <span>+1 Ep</span>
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
                  className={`flex items-center justify-center gap-1 min-w-6 min-h-6 rounded-xl bg-[var(--accent)] hover:brightness-110 text-[var(--accent-fg)] font-bold shadow-lg shadow-[var(--accent)]/30 backdrop-blur-sm transition-all active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--card-bg)] ${
                    density === 'compact' ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1.5 text-xs'
                  }`}
                  title={isTimeMode ? 'Quick listen +15 mins' : (isChapters ? 'Quick read +1 chapter' : 'Quick read +10 pages')}
                >
                  <span>{isTimeMode ? '+15m' : (isChapters ? '+1 Ch' : '+10 p')}</span>
                </button>
              )}

              {isGame && !isCompleted && (
                <button
                  type="button"
                  onClick={handleQuickAction}
                  aria-label={`+1h played for ${item.title}`}
                  className={`flex items-center justify-center gap-1 min-w-6 min-h-6 rounded-xl bg-[var(--accent)] hover:brightness-110 text-[var(--accent-fg)] font-bold shadow-lg shadow-[var(--accent)]/30 backdrop-blur-sm transition-all active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--card-bg)] ${
                    density === 'compact' ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1.5 text-xs'
                  }`}
                  title="Quick log +1 hour played"
                >
                  <span>+1h</span>
                </button>
              )}

              {!isTv && !isBook && !isGame && !isCompleted && (
                <button
                  type="button"
                  onClick={handleQuickAction}
                  aria-label={`Mark ${item.title} as watched`}
                  className={`flex items-center justify-center gap-1 min-w-6 min-h-6 rounded-xl bg-[var(--accent)] hover:brightness-110 text-[var(--accent-fg)] font-bold shadow-lg shadow-[var(--accent)]/30 backdrop-blur-sm transition-all active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--card-bg)] ${
                    density === 'compact' ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1.5 text-xs'
                  }`}
                  title="Mark as Watched"
                >
                  <Check aria-hidden="true" className={density === 'compact' ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
                  <span>Watched</span>
                </button>
              )}
            </MediaActionSlot>
          )}
        </div>
      </div>
    </MediaItemSurface>
  );
}
