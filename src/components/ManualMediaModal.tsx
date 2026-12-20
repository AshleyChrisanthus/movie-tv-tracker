import React, { useState, useEffect, useId } from 'react';
import { X, Film, Tv, Save, AlertCircle, Eye, BookOpen, Headphones, Pin, Gamepad2 } from 'lucide-react';
import { saveMediaItem, getAllMedia, type EpisodeInput } from '../db';
import type { MediaItem, MediaType, MediaStatus, RatingScale } from '../types';
import { normalizeRating, denormalizeRating, RATING_SCALE_CONFIG } from '../utils/rating';
import { secondsToHoursMinutes, hoursMinutesToSeconds, isAudiobookItem } from '../utils/audioDuration';
import { ModalDialog } from './ModalDialog';
import { IconButton } from './ui/IconButton';
import { FormField } from './ui/FormField';
import { SelectField } from './ui/SelectField';

export interface ManualMediaModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaved?: () => void;
  onSelectExisting?: (item: MediaItem) => void;
  initialItem?: MediaItem | null;
  initialData?: MediaItem | null;
  ratingScale?: RatingScale;
}

export default function ManualMediaModal({
  isOpen,
  onClose,
  onSaved,
  onSelectExisting,
  initialItem = null,
  initialData = null,
  ratingScale = '10'
}: ManualMediaModalProps): React.JSX.Element | null {
  const titleId = useId();
  const item = initialItem || initialData || null;
  const isEditing = !!item;

  const [existingItems, setExistingItems] = useState<MediaItem[]>([]);
  const [type, setType] = useState<MediaType>(item?.type || 'tv');
  const [title, setTitle] = useState<string>(item?.title || '');
  const [year, setYear] = useState<string | number>(item?.year || new Date().getFullYear());
  const [status, setStatus] = useState<MediaStatus>(item?.status || 'plan_to_watch');
  const [activeScale, setActiveScale] = useState<RatingScale>(ratingScale);
  const [ratingInput, setRatingInput] = useState<string>(() => {
    const denorm = denormalizeRating(item?.rating, ratingScale);
    return denorm !== null ? String(denorm) : '';
  });
  const [overview, setOverview] = useState<string>(item?.overview || '');
  const [posterUrl, setPosterUrl] = useState<string>(item?.posterUrl || '');
  const [author, setAuthor] = useState<string>(item?.author || '');
  const isAudio = isAudiobookItem(item);
  const [bookFormat, setBookFormat] = useState<string>(item?.bookFormat || (isAudio ? 'Audiobook' : 'Paperback'));
  const [narrator, setNarrator] = useState<string>(item?.narrator || '');
  const [progressMode, setProgressMode] = useState<'pages' | 'chapters' | 'time'>(
    (item?.progressMode as any) || (isAudio ? 'time' : 'pages')
  );
  const [totalPages, setTotalPages] = useState<number | string>(item?.totalPages || 300);
  const [currentPage, setCurrentPage] = useState<number | string>(item?.currentPage || 0);
  const [totalChapters, setTotalChapters] = useState<number | string>(item?.totalChapters || 20);
  const [currentChapter, setCurrentChapter] = useState<number | string>(item?.currentChapter || 0);
  const [isbn, setIsbn] = useState<string>(item?.isbn || '');

  const initialDuration = item?.totalDurationSeconds ? secondsToHoursMinutes(item.totalDurationSeconds) : { hours: 10, minutes: 0 };
  const initialCurrentDuration = item?.currentDurationSeconds ? secondsToHoursMinutes(item.currentDurationSeconds) : { hours: 0, minutes: 0 };
  const [audioTotalHours, setAudioTotalHours] = useState<number | string>(initialDuration.hours || '');
  const [audioTotalMinutes, setAudioTotalMinutes] = useState<number | string>(initialDuration.minutes || '');
  const [audioHours, setAudioHours] = useState<number | string>(initialCurrentDuration.hours || 0);
  const [audioMinutes, setAudioMinutes] = useState<number | string>(initialCurrentDuration.minutes || 0);

  // Movie runtime state (Issue #60)
  const initialMovieHours = item?.runtime ? Math.floor(item.runtime / 60) : '';
  const initialMovieMinutes = item?.runtime ? item.runtime % 60 : '';
  const [movieHours, setMovieHours] = useState<number | string>(initialMovieHours);
  const [movieMinutes, setMovieMinutes] = useState<number | string>(initialMovieMinutes);

  // Game metadata & progress state (Issue #75)
  const [selectedPlatform, setSelectedPlatform] = useState<string>(item?.selectedPlatform || item?.platforms?.[0] || '');
  const [developer, setDeveloper] = useState<string>(item?.developer || item?.developers?.[0] || '');
  const [publisher, setPublisher] = useState<string>(item?.publisher || item?.publishers?.[0] || '');
  const [hoursPlayed, setHoursPlayed] = useState<number | string>(item?.hoursPlayed ?? 0);
  const [completionPercent, setCompletionPercent] = useState<number | string>(item?.completionPercent ?? 0);
  
  // Custom episodes generator
  const [seasonCount, setSeasonCount] = useState<number | string>(item?.totalSeasons || 1);
  const [episodesPerSeason, setEpisodesPerSeason] = useState<number | string>(
    item?.totalSeasons && item?.totalEpisodes 
      ? Math.round(item.totalEpisodes / item.totalSeasons) 
      : 10
  );

  const [isPinned, setIsPinned] = useState<boolean>(Boolean(item?.isPinned));
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  useEffect(() => {
    if (isOpen) {
      getAllMedia().then(setExistingItems);
      setIsPinned(Boolean(item?.isPinned));
    }
  }, [isOpen, item?.id, item?.isPinned]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!title.trim()) return;

    setIsSubmitting(true);

    try {
      const sCount = parseInt(String(seasonCount), 10) || 1;
      const epCount = parseInt(String(episodesPerSeason), 10) || 1;
      const parsedPages = parseInt(String(totalPages), 10) || 0;
      const parsedCurrentPage = parseInt(String(currentPage), 10) || 0;
      const parsedTotalChapters = parseInt(String(totalChapters), 10) || 0;
      const parsedCurrentChapter = parseInt(String(currentChapter), 10) || 0;
      const parsedAudioTotalSec = hoursMinutesToSeconds(parseInt(String(audioTotalHours), 10) || 0, parseInt(String(audioTotalMinutes), 10) || 0);
      const parsedAudioCurrentSec = hoursMinutesToSeconds(parseInt(String(audioHours), 10) || 0, parseInt(String(audioMinutes), 10) || 0);
      const parsedMovieMins = type === 'movie'
        ? ((parseInt(String(movieHours), 10) || 0) * 60) + (parseInt(String(movieMinutes), 10) || 0)
        : undefined;

      const totalEpisodes = type === 'tv'
        ? sCount * epCount
        : type === 'book'
          ? (progressMode === 'chapters'
              ? (parsedTotalChapters || 1)
              : progressMode === 'time'
                ? (parsedAudioTotalSec > 0 ? Math.max(1, Math.round(parsedAudioTotalSec / 60)) : 1)
                : (parsedPages || 1))
          : 1;
      const watchedCount = type === 'book'
        ? (progressMode === 'chapters'
            ? parsedCurrentChapter
            : progressMode === 'time'
              ? Math.round(parsedAudioCurrentSec / 60)
              : parsedCurrentPage)
        : type === 'game'
          ? (status === 'completed' ? 1 : 0)
          : (item?.watchedEpisodesCount || 0);

      const trimmedPlatform = selectedPlatform.trim();
      const trimmedDeveloper = developer.trim();
      const trimmedPublisher = publisher.trim();
      const parsedHoursPlayed = Math.max(0, Math.round((parseFloat(String(hoursPlayed)) || 0) * 10) / 10);
      const parsedCompletionPct = status === 'completed'
        ? 100
        : Math.min(100, Math.max(0, Math.round(parseFloat(String(completionPercent)) || 0)));
      const mergedPlatforms = trimmedPlatform
        ? Array.from(new Set([trimmedPlatform, ...(item?.platforms || [])]))
        : item?.platforms;

      // Generate episodes array if adding new TV series or if none exist
      const generatedEpisodes: EpisodeInput[] = [];
      if (type === 'tv' && !isEditing) {
        for (let s = 1; s <= sCount; s++) {
          for (let ep = 1; ep <= epCount; ep++) {
            generatedEpisodes.push({
              seasonNumber: s,
              episodeNumber: ep,
              title: `Episode ${ep}`,
              overview: '',
              airDate: '',
              isWatched: 0
            });
          }
        }
      }

      const mediaPayload: Partial<MediaItem> = {
        ...(item || {}),
        title: title.trim(),
        year: parseInt(String(year), 10) || new Date().getFullYear(),
        type,
        status,
        rating: normalizeRating(ratingInput, activeScale) || 0,
        overview: overview.trim(),
        posterUrl: posterUrl.trim() || null,
        backdropUrl: posterUrl.trim() || null,
        author: type === 'book' ? author.trim() : undefined,
        narrator: type === 'book' ? narrator.trim() : undefined,
        bookFormat: type === 'book' ? bookFormat : undefined,
        isbn: type === 'book' ? isbn.trim() : undefined,
        progressMode: type === 'book' ? progressMode : undefined,
        totalPages: type === 'book' ? parsedPages : undefined,
        currentPage: type === 'book' ? parsedCurrentPage : undefined,
        totalChapters: type === 'book' ? parsedTotalChapters : undefined,
        currentChapter: type === 'book' ? parsedCurrentChapter : undefined,
        totalDurationSeconds: type === 'book' && progressMode === 'time' ? parsedAudioTotalSec : undefined,
        currentDurationSeconds: type === 'book' && progressMode === 'time' ? parsedAudioCurrentSec : undefined,
        selectedPlatform: type === 'game' ? (trimmedPlatform || null) : item?.selectedPlatform,
        platforms: type === 'game' ? mergedPlatforms : item?.platforms,
        developer: type === 'game' ? (trimmedDeveloper || undefined) : item?.developer,
        developers: type === 'game' ? (trimmedDeveloper ? Array.from(new Set([trimmedDeveloper, ...(item?.developers || [])])) : item?.developers) : item?.developers,
        publisher: type === 'book' ? item?.publisher : (type === 'game' ? (trimmedPublisher || undefined) : item?.publisher),
        publishers: type === 'game' ? (trimmedPublisher ? Array.from(new Set([trimmedPublisher, ...(item?.publishers || [])])) : item?.publishers) : item?.publishers,
        hoursPlayed: type === 'game' ? parsedHoursPlayed : item?.hoursPlayed,
        completionPercent: type === 'game' ? parsedCompletionPct : item?.completionPercent,
        source: item?.source || 'custom',
        externalId: item?.externalId || `custom_${Date.now()}`,
        totalSeasons: type === 'tv' ? sCount : 0,
        totalEpisodes,
        watchedEpisodesCount: watchedCount,
        runtime: type === 'movie' ? (parsedMovieMins && parsedMovieMins > 0 ? parsedMovieMins : (item?.runtime ?? null)) : (item?.runtime ?? null),
        isPinned,
        pinnedAt: isPinned ? (item?.pinnedAt || new Date().toISOString()) : undefined
      };

      await saveMediaItem(mediaPayload, generatedEpisodes);

      if (onSaved) onSaved();
      onClose();
    } catch (err) {
      console.error('Failed to save manual media entry:', err);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <ModalDialog
      isOpen={isOpen}
      onClose={onClose}
      labelledBy={titleId}
      backdropClassName="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/65 backdrop-blur-md overflow-y-auto animate-fadeIn"
      panelClassName="relative w-full max-w-xl bg-[var(--card-bg)] border border-[var(--border-light)] rounded-2xl shadow-2xl overflow-hidden my-auto"
    >
      {/* Header */}
      <div className="p-4 border-b border-[var(--border-light)] bg-[var(--bg-primary)] flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-[var(--accent-bg)] text-[var(--accent-text)]">
            {type === 'tv' ? <Tv className="w-5 h-5" aria-hidden="true" /> : type === 'book' ? <BookOpen className="w-5 h-5" aria-hidden="true" /> : type === 'game' ? <Gamepad2 className="w-5 h-5" aria-hidden="true" /> : <Film className="w-5 h-5" aria-hidden="true" />}
          </div>
          <div>
            <h2 id={titleId} className="text-base font-bold text-[var(--text-primary)]">
              {isEditing ? 'Edit Media Details' : 'Add Custom Entry'}
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Manually record books, games, web series, indie movies, or personal entries
            </p>
          </div>
        </div>

        <IconButton
          label="Close custom entry modal"
          onClick={onClose}
          className="p-1.5 rounded-lg bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </IconButton>
      </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
          
          {/* Media Type toggle */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <button
              type="button"
              onClick={() => setType('tv')}
              className={`flex items-center justify-center gap-2 py-2 rounded-xl text-xs font-bold transition-all border ${
                type === 'tv'
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--accent)] shadow-md shadow-[var(--accent)]/20'
                  : 'bg-[var(--bg-primary)] text-[var(--text-secondary)] border-[var(--border-light)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Tv className="w-4 h-4" />
              <span>TV Series</span>
            </button>
            <button
              type="button"
              onClick={() => setType('movie')}
              className={`flex items-center justify-center gap-2 py-2 rounded-xl text-xs font-bold transition-all border ${
                type === 'movie'
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--accent)] shadow-md shadow-[var(--accent)]/20'
                  : 'bg-[var(--bg-primary)] text-[var(--text-secondary)] border-[var(--border-light)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Film className="w-4 h-4" />
              <span>Movie</span>
            </button>
            <button
              type="button"
              onClick={() => setType('book')}
              className={`flex items-center justify-center gap-2 py-2 rounded-xl text-xs font-bold transition-all border ${
                type === 'book'
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--accent)] shadow-md shadow-[var(--accent)]/20'
                  : 'bg-[var(--bg-primary)] text-[var(--text-secondary)] border-[var(--border-light)] hover:text-[var(--text-primary)]'
              }`}
            >
              <BookOpen className="w-4 h-4" />
              <span>Book</span>
            </button>
            <button
              type="button"
              onClick={() => setType('game')}
              className={`flex items-center justify-center gap-2 py-2 rounded-xl text-xs font-bold transition-all border ${
                type === 'game'
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--accent)] shadow-md shadow-[var(--accent)]/20'
                  : 'bg-[var(--bg-primary)] text-[var(--text-secondary)] border-[var(--border-light)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Gamepad2 className="w-4 h-4" />
              <span>Game</span>
            </button>
          </div>

          {/* Title & Year */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <FormField label="Title *" wrapperClassName="sm:col-span-3">
              {(id) => (
                <input
                  id={id}
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Critical Role, Local Indie Film..."
                  className="w-full px-3 py-2 bg-[var(--input-bg)] border border-[var(--input-border)] rounded-xl text-xs text-[var(--text-primary)] placeholder-[var(--text-secondary)] focus:border-[var(--input-focus)]"
                />
              )}
            </FormField>

            <FormField label="Year" wrapperClassName="">
              {(id) => (
                <input
                  id={id}
                  type="text"
                  value={year}
                  onChange={(e) => setYear(e.target.value)}
                  placeholder="2026"
                  className="w-full px-3 py-2 bg-[var(--input-bg)] border border-[var(--input-border)] rounded-xl text-xs text-[var(--text-primary)] placeholder-[var(--text-secondary)] focus:border-[var(--input-focus)]"
                />
              )}
            </FormField>
          </div>

          {/* Duplicate Warning Banner */}
          {!isEditing && title.trim() && existingItems.some(libItem => libItem.type === type && libItem.title.trim().toLowerCase() === title.trim().toLowerCase()) && (() => {
            const match = existingItems.find(libItem => libItem.type === type && libItem.title.trim().toLowerCase() === title.trim().toLowerCase())!;
            return (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-between text-xs text-amber-300">
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-amber-400" />
                  <span>
                    <strong>{match.title}</strong> is already in your library ({match.year || 'N/A'}).
                  </span>
                </div>
                {onSelectExisting && (
                  <button
                    type="button"
                    onClick={() => {
                      onSelectExisting(match);
                      onClose();
                    }}
                    className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 text-xs font-semibold flex items-center gap-1 transition-colors"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>View Entry</span>
                  </button>
                )}
              </div>
            );
          })()}

          {/* Status & Rating */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <SelectField
                label="Status"
                value={status}
                onChange={(e) => setStatus(e.target.value as MediaStatus)}
                className="w-full px-3 py-2 bg-[var(--input-bg)] border border-[var(--input-border)] rounded-xl text-xs text-[var(--text-primary)] focus:border-[var(--input-focus)] cursor-pointer"
              >
                {type === 'book' ? (
                  <>
                    <option value="watching" className="bg-[var(--card-bg)]">Reading</option>
                    <option value="plan_to_watch" className="bg-[var(--card-bg)]">Plan to Read</option>
                    <option value="completed" className="bg-[var(--card-bg)]">Read</option>
                    <option value="on_hold" className="bg-[var(--card-bg)]">On Hold</option>
                    <option value="dropped" className="bg-[var(--card-bg)]">Did Not Finish (DNF)</option>
                  </>
                ) : type === 'game' ? (
                  <>
                    <option value="watching" className="bg-[var(--card-bg)]">Playing</option>
                    <option value="plan_to_watch" className="bg-[var(--card-bg)]">Plan to Play</option>
                    <option value="completed" className="bg-[var(--card-bg)]">Completed</option>
                    <option value="on_hold" className="bg-[var(--card-bg)]">On Hold</option>
                    <option value="dropped" className="bg-[var(--card-bg)]">Dropped</option>
                  </>
                ) : (
                  <>
                    <option value="watching" className="bg-[var(--card-bg)]">Watching</option>
                    <option value="plan_to_watch" className="bg-[var(--card-bg)]">Plan to Watch</option>
                    <option value="completed" className="bg-[var(--card-bg)]">Completed</option>
                    <option value="on_hold" className="bg-[var(--card-bg)]">On Hold</option>
                    <option value="dropped" className="bg-[var(--card-bg)]">Dropped</option>
                  </>
                )}
              </SelectField>
            </div>

            <FormField label={`Rating (/${activeScale})`} wrapperClassName="">
              {(id) => (
                <div className="flex items-center bg-[var(--input-bg)] border border-[var(--input-border)] rounded-xl px-2 py-1.5 focus-within:border-[var(--input-focus)] transition-all focus-ring-within">
                  <input
                    id={id}
                    type="number"
                    min="0"
                    max={RATING_SCALE_CONFIG[activeScale].max}
                    step={RATING_SCALE_CONFIG[activeScale].step}
                    placeholder="Unrated"
                    value={ratingInput}
                    onChange={(e) => setRatingInput(e.target.value)}
                    className="w-full bg-transparent text-xs text-amber-300 placeholder-[var(--text-secondary)]"
                  />
                  <select
                    aria-label="Rating scale"
                    value={activeScale}
                    onChange={(e) => {
                      const newScale = e.target.value as RatingScale;
                      const norm = normalizeRating(ratingInput, activeScale);
                      setActiveScale(newScale);
                      const denorm = denormalizeRating(norm, newScale);
                      setRatingInput(denorm !== null ? String(denorm) : '');
                    }}
                    className="bg-transparent text-[11px] font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer border-l border-[var(--border-light)] pl-1.5"
                    title="Switch rating scale"
                  >
                    <option value="10" className="bg-[var(--card-bg)] text-[var(--text-primary)]">/ 10</option>
                    <option value="5" className="bg-[var(--card-bg)] text-[var(--text-primary)]">/ 5</option>
                    <option value="100" className="bg-[var(--card-bg)] text-[var(--text-primary)]">/ 100</option>
                  </select>
                </div>
              )}
            </FormField>
          </div>

          {/* TV Shows: Seasons & Episodes generator */}
          {type === 'tv' && (
            <div className="p-3.5 bg-[var(--bg-primary)] rounded-xl border border-[var(--border-light)] space-y-3">
              <span className="text-xs font-bold text-[var(--accent-text)] block">
                Seasons & Episode Structure
              </span>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Number of Seasons</label>
                  <input
                    type="number"
                    min="1"
                    max="50"
                    value={seasonCount}
                    onChange={(e) => setSeasonCount(e.target.value)}
                    className="w-full px-3 py-1.5 bg-[var(--input-bg)] border border-[var(--input-border)] rounded-lg text-xs text-[var(--text-primary)] focus:border-[var(--input-focus)]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Episodes Per Season</label>
                  <input
                    type="number"
                    min="1"
                    max="100"
                    value={episodesPerSeason}
                    onChange={(e) => setEpisodesPerSeason(e.target.value)}
                    className="w-full px-3 py-1.5 bg-[var(--input-bg)] border border-[var(--input-border)] rounded-lg text-xs text-[var(--text-primary)] focus:border-[var(--input-focus)]"
                  />
                </div>
              </div>
              <p className="text-[11px] text-[var(--text-secondary)]">
                Total episodes generated: {(parseInt(String(seasonCount), 10) || 1) * (parseInt(String(episodesPerSeason), 10) || 1)}
              </p>
            </div>
          )}

          {/* Movie Runtime (Issue #60) */}
          {type === 'movie' && (
            <div className="p-3.5 bg-[var(--bg-primary)] rounded-xl border border-[var(--border-light)] space-y-2">
              <span className="text-xs font-bold text-[var(--accent-text)] block">
                Movie Runtime (Optional)
              </span>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Hours</label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min="0"
                      max="24"
                      value={movieHours}
                      onChange={(e) => setMovieHours(e.target.value)}
                      placeholder="2"
                      className="w-full px-3 py-1.5 bg-[var(--input-bg)] border border-[var(--input-border)] rounded-lg text-xs text-center text-[var(--text-primary)] focus:border-[var(--input-focus)]"
                    />
                    <span className="text-xs text-[var(--text-secondary)] font-medium">h</span>
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Minutes</label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min="0"
                      max="59"
                      value={movieMinutes}
                      onChange={(e) => setMovieMinutes(e.target.value)}
                      placeholder="30"
                      className="w-full px-3 py-1.5 bg-[var(--input-bg)] border border-[var(--input-border)] rounded-lg text-xs text-center text-[var(--text-primary)] focus:border-[var(--input-focus)]"
                    />
                    <span className="text-xs text-[var(--text-secondary)] font-medium">m</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Game Information & Progress (Issue #75) */}
          {type === 'game' && (
            <div className="p-3.5 bg-[var(--bg-primary)] rounded-xl border border-[var(--border-light)] space-y-3">
              <span className="text-xs font-bold text-[var(--accent-text)] block">
                Game Information & Progress
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Platform</label>
                  <input
                    type="text"
                    value={selectedPlatform}
                    onChange={(e) => setSelectedPlatform(e.target.value)}
                    placeholder="e.g. PC, PS5, Switch"
                    className="w-full px-3 py-1.5 bg-[var(--input-bg)] border border-[var(--input-border)] rounded-lg text-xs text-[var(--text-primary)] focus:border-[var(--input-focus)]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Developer</label>
                  <input
                    type="text"
                    value={developer}
                    onChange={(e) => setDeveloper(e.target.value)}
                    placeholder="e.g. FromSoftware"
                    className="w-full px-3 py-1.5 bg-[var(--input-bg)] border border-[var(--input-border)] rounded-lg text-xs text-[var(--text-primary)] focus:border-[var(--input-focus)]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Publisher</label>
                  <input
                    type="text"
                    value={publisher}
                    onChange={(e) => setPublisher(e.target.value)}
                    placeholder="e.g. Bandai Namco"
                    className="w-full px-3 py-1.5 bg-[var(--input-bg)] border border-[var(--input-border)] rounded-lg text-xs text-[var(--text-primary)] focus:border-[var(--input-focus)]"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Hours Played</label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={hoursPlayed}
                    onChange={(e) => setHoursPlayed(e.target.value)}
                    placeholder="0"
                    className="w-full px-3 py-1.5 bg-[var(--input-bg)] border border-[var(--input-border)] rounded-lg text-xs text-[var(--text-primary)] focus:border-[var(--input-focus)]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Completion (%)</label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="1"
                    value={completionPercent}
                    onChange={(e) => setCompletionPercent(e.target.value)}
                    placeholder="0"
                    className="w-full px-3 py-1.5 bg-[var(--input-bg)] border border-[var(--input-border)] rounded-lg text-xs text-[var(--text-primary)] focus:border-[var(--input-focus)]"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Book Structure & Progress Options */}
          {type === 'book' && (
            <div className="p-3.5 bg-[var(--bg-primary)] rounded-xl border border-[var(--border-light)] space-y-3">
              <span className="text-xs font-bold text-[var(--accent-text)] block">
                Book Information & Tracking Mode
              </span>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Author(s)</label>
                  <input
                    type="text"
                    value={author}
                    onChange={(e) => setAuthor(e.target.value)}
                    placeholder="e.g. Brandon Sanderson"
                    className="w-full px-3 py-1.5 bg-[var(--input-bg)] border border-[var(--input-border)] rounded-lg text-xs text-[var(--text-primary)] focus:border-[var(--input-focus)]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Book Format</label>
                  <select
                    value={bookFormat}
                    onChange={(e) => {
                      const val = e.target.value;
                      setBookFormat(val);
                      if (val === 'Audiobook' && progressMode !== 'time') {
                        setProgressMode('time');
                      }
                    }}
                    className="w-full px-3 py-1.5 bg-[var(--input-bg)] border border-[var(--input-border)] rounded-lg text-xs text-[var(--text-primary)] focus:border-[var(--input-focus)]"
                  >
                    <option value="Paperback">Paperback</option>
                    <option value="Hardcover">Hardcover</option>
                    <option value="E-book">E-book</option>
                    <option value="Audiobook">🎧 Audiobook</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Narrator(s) (Optional)</label>
                  <input
                    type="text"
                    value={narrator}
                    onChange={(e) => setNarrator(e.target.value)}
                    placeholder="e.g. Michael Kramer, Kate Reading"
                    className="w-full px-3 py-1.5 bg-[var(--input-bg)] border border-[var(--input-border)] rounded-lg text-xs text-[var(--text-primary)] focus:border-[var(--input-focus)]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">ISBN (Optional)</label>
                  <input
                    type="text"
                    value={isbn}
                    onChange={(e) => setIsbn(e.target.value)}
                    placeholder="e.g. 9780765326355"
                    className="w-full px-3 py-1.5 bg-[var(--input-bg)] border border-[var(--input-border)] rounded-lg text-xs text-[var(--text-primary)] focus:border-[var(--input-focus)] font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-[var(--text-secondary)] mb-1.5 font-medium">Tracking Unit</label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setProgressMode('pages')}
                    className={`py-1.5 rounded-lg text-xs font-semibold border transition-all ${
                      progressMode === 'pages'
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--accent)]'
                        : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] border-[var(--border-light)]'
                    }`}
                  >
                    📖 Pages
                  </button>
                  <button
                    type="button"
                    onClick={() => setProgressMode('chapters')}
                    className={`py-1.5 rounded-lg text-xs font-semibold border transition-all ${
                      progressMode === 'chapters'
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--accent)]'
                        : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] border-[var(--border-light)]'
                    }`}
                  >
                    📑 Chapters
                  </button>
                  <button
                    type="button"
                    onClick={() => setProgressMode('time')}
                    className={`py-1.5 rounded-lg text-xs font-semibold border transition-all ${
                      progressMode === 'time'
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--accent)]'
                        : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] border-[var(--border-light)]'
                    }`}
                  >
                    🎧 Listening Time
                  </button>
                </div>
              </div>

              {progressMode === 'pages' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Current Page</label>
                    <input
                      type="number"
                      min="0"
                      value={currentPage}
                      onChange={(e) => setCurrentPage(e.target.value)}
                      className="w-full px-3 py-1.5 bg-[var(--input-bg)] border border-[var(--input-border)] rounded-lg text-xs text-[var(--text-primary)] focus:border-[var(--input-focus)]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Total Pages</label>
                    <input
                      type="number"
                      min="0"
                      value={totalPages}
                      onChange={(e) => setTotalPages(e.target.value)}
                      className="w-full px-3 py-1.5 bg-[var(--input-bg)] border border-[var(--input-border)] rounded-lg text-xs text-[var(--text-primary)] focus:border-[var(--input-focus)]"
                    />
                  </div>
                </div>
              )}

              {progressMode === 'chapters' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Current Chapter</label>
                    <input
                      type="number"
                      min="0"
                      value={currentChapter}
                      onChange={(e) => setCurrentChapter(e.target.value)}
                      className="w-full px-3 py-1.5 bg-[var(--input-bg)] border border-[var(--input-border)] rounded-lg text-xs text-[var(--text-primary)] focus:border-[var(--input-focus)]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Total Chapters</label>
                    <input
                      type="number"
                      min="0"
                      value={totalChapters}
                      onChange={(e) => setTotalChapters(e.target.value)}
                      className="w-full px-3 py-1.5 bg-[var(--input-bg)] border border-[var(--input-border)] rounded-lg text-xs text-[var(--text-primary)] focus:border-[var(--input-focus)]"
                    />
                  </div>
                </div>
              )}

              {progressMode === 'time' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Current Position</label>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min="0"
                          value={audioHours}
                          onChange={(e) => setAudioHours(e.target.value)}
                          placeholder="0"
                          className="w-full px-2 py-1.5 bg-[var(--input-bg)] border border-[var(--input-border)] rounded-lg text-xs text-center text-[var(--text-primary)] focus:border-[var(--input-focus)]"
                        />
                        <span className="text-xs text-[var(--text-secondary)] font-medium">h</span>
                        <input
                          type="number"
                          min="0"
                          max="59"
                          value={audioMinutes}
                          onChange={(e) => setAudioMinutes(e.target.value)}
                          placeholder="0"
                          className="w-full px-2 py-1.5 bg-[var(--input-bg)] border border-[var(--input-border)] rounded-lg text-xs text-center text-[var(--text-primary)] focus:border-[var(--input-focus)]"
                        />
                        <span className="text-xs text-[var(--text-secondary)] font-medium">m</span>
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Total Runtime</label>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min="0"
                          value={audioTotalHours}
                          onChange={(e) => setAudioTotalHours(e.target.value)}
                          placeholder="0"
                          className="w-full px-2 py-1.5 bg-[var(--input-bg)] border border-[var(--input-border)] rounded-lg text-xs text-center text-[var(--text-primary)] focus:border-[var(--input-focus)]"
                        />
                        <span className="text-xs text-[var(--text-secondary)] font-medium">h</span>
                        <input
                          type="number"
                          min="0"
                          max="59"
                          value={audioTotalMinutes}
                          onChange={(e) => setAudioTotalMinutes(e.target.value)}
                          placeholder="0"
                          className="w-full px-2 py-1.5 bg-[var(--input-bg)] border border-[var(--input-border)] rounded-lg text-xs text-center text-[var(--text-primary)] focus:border-[var(--input-focus)]"
                        />
                        <span className="text-xs text-[var(--text-secondary)] font-medium">m</span>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Poster URL (Optional) */}
          <FormField label="Poster Image URL (Optional)" wrapperClassName="">
            {(id) => (
              <input
                id={id}
                type="url"
                value={posterUrl}
                onChange={(e) => setPosterUrl(e.target.value)}
                placeholder="https://example.com/poster.jpg"
                className="w-full px-3 py-2 bg-[var(--input-bg)] border border-[var(--input-border)] rounded-xl text-xs text-[var(--text-primary)] placeholder-[var(--text-secondary)] focus:border-[var(--input-focus)]"
              />
            )}
          </FormField>

          {/* Overview */}
          <FormField label="Overview / Description" wrapperClassName="">
            {(id) => (
              <textarea
                id={id}
                rows={3}
                value={overview}
                onChange={(e) => setOverview(e.target.value)}
                placeholder="Synopsis, premise, or personal description..."
                className="w-full p-3 bg-[var(--input-bg)] border border-[var(--input-border)] rounded-xl text-xs text-[var(--text-primary)] placeholder-[var(--text-secondary)] focus:border-[var(--input-focus)]"
              />
            )}
          </FormField>

          {/* Footer Submit */}
          <div className="flex items-center justify-between flex-wrap gap-2 pt-3 border-t border-[var(--border-light)]">
            <button
              type="button"
              aria-pressed={isPinned}
              onClick={() => setIsPinned(prev => !prev)}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer active:scale-95 ${
                isPinned
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)] border border-[var(--accent)] shadow-sm shadow-[var(--accent)]/25'
                  : 'bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-light)]'
              }`}
              title={isPinned ? 'Pinned to top of library' : 'Pin to top of library when saved'}
            >
              <Pin className={`w-3.5 h-3.5 ${isPinned ? 'fill-current' : ''}`} />
              <span>{isEditing ? (isPinned ? 'Pinned' : 'Pin to Top') : (isPinned ? 'Pinned on add' : 'Pin on add')}</span>
            </button>

            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs font-medium transition-all"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--accent)] hover:brightness-110 text-[var(--accent-fg)] text-xs font-bold transition-all shadow-md shadow-[var(--accent)]/25 active:scale-95 disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                <span>{isSubmitting ? 'Saving...' : isEditing ? 'Save Changes' : 'Add to Library'}</span>
              </button>
            </div>
          </div>

        </form>
    </ModalDialog>
  );
}
