import React, { useState, useEffect, useMemo, useRef, useId, useCallback } from 'react';
import { 
  X, Star, Film, Tv, ChevronDown, ChevronUp, PlayCircle, Eye, RefreshCw,
  CheckCheck, CheckCircle2, Edit3, Trash2, Folder, Plus, Check, BookOpen, Globe,
  Network, Sparkles, Percent, Search, Headphones, Volume2, VolumeX, Play, Pause, Clock, Pin, Gamepad2
} from 'lucide-react';
import { ModalDialog } from './ModalDialog';
import { IconButton } from './ui/IconButton';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { 
  getEpisodesForMedia, toggleEpisodeWatched, setExactProgress, 
  setSeasonWatched, updateMediaStatus, updateMediaRatingAndNotes, 
  deleteMediaItem, getMediaById, markEpisodesUpToWatched,
  getCustomLists, toggleMediaList, saveCustomList, updateBookProgress, updateGameProgress,
  changeBookEdition, setSetting, getAllMedia, saveMediaItem, toggleMediaPinned, db
} from '../db';
import { syncMediaEpisodes, syncMovieStreamingDetails, syncGameMetadata, fetchTMDBCollection, getTmdbApiKey, fetchOpenLibraryEditions, enrichBookSynopsis, fetchBookEditionByIsbn } from '../services/api';
import { getMovieStreamingStatus } from '../utils/region';
import { 
  getNextFranchiseMovie, getFranchisePartsWithLibraryStatus, 
  createMediaItemFromCollectionPart, type NextFranchiseMovieInfo, type FranchisePartStatus 
} from '../utils/franchise';
import { 
  getUserTimeZone, formatEpisodeAirDate, getEpisodeCountdown, createEpisodeAirChecker 
} from '../utils/timezone';
import { useLiveTicker } from '../hooks/useLiveTicker';
import { normalizeRating, denormalizeRating, formatRating, RATING_SCALE_CONFIG } from '../utils/rating';
import { parseAudioDuration, formatAudioDuration, formatAudioProgress, secondsToHoursMinutes, hoursMinutesToSeconds, isAudiobookItem } from '../utils/audioDuration';
import { formatRuntime, calculateSeasonRuntime } from '../utils/duration';
import type { MediaItem, EpisodeItem, MediaStatus, CustomList, RatingScale, TMDBCollectionDetail, TMDBCollectionPart, BookEdition, RuntimeDisplayFormat } from '../types';
import MobileMediaDetailSheet from './mobile/MobileMediaDetailSheet';
import { GameSeriesSection } from './GameSeriesSection';
import { GameRichDetailsSection } from './GameRichDetailsSection';

export interface MediaDetailModalProps {
  media: MediaItem | null;
  isOpen?: boolean;
  onClose: () => void;
  onUpdated?: () => void;
  onUpdate?: (updated: MediaItem) => void;
  onDelete?: (id: string) => void;
  onEditCustom?: (media: MediaItem) => void;
  onOpenInCanvas?: (media: MediaItem) => void;
  ratingScale?: RatingScale;
  onRatingScaleChange?: (scale: RatingScale) => void;
  runtimeDisplayFormat?: RuntimeDisplayFormat;
}

interface NoticeStatus {
  success: boolean;
  message: string;
}

export default function MediaDetailModal({
  media,
  isOpen = true,
  onClose,
  onUpdated,
  onUpdate,
  onDelete,
  onEditCustom,
  onOpenInCanvas,
  ratingScale = '10',
  onRatingScaleChange,
  runtimeDisplayFormat = 'hours_minutes'
}: MediaDetailModalProps): React.JSX.Element | null {
  const titleId = useId();
  const editionTitleId = useId();
  const isDesktop = useMediaQuery('(min-width: 768px)');
  const [episodes, setEpisodes] = useState<EpisodeItem[]>([]);
  // Live episode countdown ticker & tab wake listener scoped to mounted desktop TV view (Issue #55)
  const liveTick = useLiveTicker(isDesktop && isOpen && media?.type === 'tv' && episodes.length > 0);
  const [selectedSeason, setSelectedSeason] = useState<number | null>(null);
  const [status, setStatus] = useState<MediaStatus>(media?.status || 'plan_to_watch');
  const [rating, setRating] = useState<number>(media?.rating || 0);
  const [activeScale, setActiveScale] = useState<RatingScale>(ratingScale || '10');
  const [ratingInput, setRatingInput] = useState<string>(() => {
    const denorm = denormalizeRating(media?.rating, ratingScale || '10');
    return denorm !== null ? String(denorm) : '';
  });
  const [notes, setNotes] = useState<string>(media?.notes || '');
  const [isSavingNotes, setIsSavingNotes] = useState<boolean>(false);
  const [notesSavedNotice, setNotesSavedNotice] = useState<boolean>(false);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [syncNotice, setSyncNotice] = useState<NoticeStatus | null>(null);
  const [isPinned, setIsPinned] = useState<boolean>(Boolean(media?.isPinned));

  useEffect(() => {
    if (ratingScale) {
      setActiveScale(ratingScale);
    }
  }, [ratingScale]);

  useEffect(() => {
    const denorm = denormalizeRating(media?.rating, activeScale);
    setRatingInput(denorm !== null ? String(denorm) : '');
    setRating(media?.rating || 0);
  }, [media?.rating, activeScale]);

  const handleScaleChange = async (newScale: RatingScale) => {
    setActiveScale(newScale);
    await setSetting('rating_scale', newScale);
    localStorage.setItem('bingelog_rating_scale', newScale);
    const denorm = denormalizeRating(rating, newScale);
    setRatingInput(denorm !== null ? String(denorm) : '');
    if (onRatingScaleChange) onRatingScaleChange(newScale);
  };

  const handleRatingCommit = async (valStr: string) => {
    const normalized = normalizeRating(valStr, activeScale);
    const finalVal = normalized !== null ? normalized : 0;
    setRating(finalVal);
    if (!media) return;
    await updateMediaRatingAndNotes(media.id, finalVal, notes);
    if (onUpdated) onUpdated();
    if (onUpdate) {
      const u = await getMediaById(media.id);
      if (u) onUpdate(u);
    }
  };

  // Precise Season/Episode input state
  const [inputSeason, setInputSeason] = useState<number | string>(media?.currentSeason || 1);
  const [inputEpisode, setInputEpisode] = useState<number | string>(media?.currentEpisode || 0);

  // Expanded episode synopses
  const [expandedEpisodes, setExpandedEpisodes] = useState<Record<string, boolean>>({});

  // Custom Folders & Lists State
  const [allLists, setAllLists] = useState<CustomList[]>([]);
  const [mediaLists, setMediaLists] = useState<string[]>(media?.lists || []);
  const [isCreatingList, setIsCreatingList] = useState<boolean>(false);
  const [newListName, setNewListName] = useState<string>('');

  // Book Reading & Audiobook Progress state (Issue #22, #38)
  const isAudio = isAudiobookItem(media);
  const [bookProgressMode, setBookProgressMode] = useState<'pages' | 'chapters' | 'time'>((media?.progressMode as any) || (isAudio ? 'time' : 'pages'));
  const [inputBookPage, setInputBookPage] = useState<number | string>(media?.currentPage || 0);
  const [inputBookTotalPages, setInputBookTotalPages] = useState<number | string>(media?.totalPages || '');
  const [inputBookChapter, setInputBookChapter] = useState<number | string>(media?.currentChapter || 0);
  const [inputBookTotalChapters, setInputBookTotalChapters] = useState<number | string>(media?.totalChapters || '');
  const [inputAudioHours, setInputAudioHours] = useState<number | string>(0);
  const [inputAudioMinutes, setInputAudioMinutes] = useState<number | string>(0);
  const [inputAudioTotalHours, setInputAudioTotalHours] = useState<number | string>('');
  const [inputAudioTotalMinutes, setInputAudioTotalMinutes] = useState<number | string>('');
  const [inputPercentage, setInputPercentage] = useState<string>('');
  const [isPlayingSample, setIsPlayingSample] = useState<boolean>(false);
  const audioSampleRef = useRef<HTMLAudioElement | null>(null);

  // Book Edition Switching & Synopsis Enrichment state (Issue #25, #38)
  const [showEditionSelector, setShowEditionSelector] = useState<boolean>(false);
  const [availableEditions, setAvailableEditions] = useState<BookEdition[]>([]);
  const [isLoadingEditions, setIsLoadingEditions] = useState<boolean>(false);
  const [isChangingEdition, setIsChangingEdition] = useState<boolean>(false);
  const [isEnrichingSynopsis, setIsEnrichingSynopsis] = useState<boolean>(false);
  const [editionSearchQuery, setEditionSearchQuery] = useState<string>('');
  const [isLookingUpIsbn, setIsLookingUpIsbn] = useState<boolean>(false);
  const [isbnLookupMessage, setIsbnLookupMessage] = useState<{ type: 'error' | 'success'; text: string } | null>(null);

  // Handle Escape key to close modal (or inner edition selector first)
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showEditionSelector) {
          setShowEditionSelector(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, showEditionSelector, onClose]);

  // Localized User Timezone
  const [userTz, setUserTz] = useState<string>('');

  // Franchise & Collection State (Issue #34)
  const [collection, setCollection] = useState<TMDBCollectionDetail | null>(null);
  const [isLoadingCollection, setIsLoadingCollection] = useState<boolean>(false);
  const [libraryMovies, setLibraryMovies] = useState<MediaItem[]>([]);
  const [isAddingFranchisePartId, setIsAddingFranchisePartId] = useState<number | null>(null);

  const isTv = media?.type === 'tv';
  const isBook = media?.type === 'book';
  const isMovie = media?.type === 'movie';
  const isGame = media?.type === 'game';

  // Game progress state (Issue #76)
  const [inputGamePlatform, setInputGamePlatform] = useState<string>(media?.selectedPlatform || '');
  const [inputGameCustomPlatform, setInputGameCustomPlatform] = useState<string>('');
  const [inputGameHours, setInputGameHours] = useState<number | string>(media?.hoursPlayed ?? 0);
  const [inputGameCompletion, setInputGameCompletion] = useState<number | string>(media?.completionPercent ?? 0);
  const autoSyncedGameIdsRef = useRef<Set<string>>(new Set());

  const bookCurrentTotal = bookProgressMode === 'chapters'
    ? (Number(media?.totalChapters) || Number(inputBookTotalChapters) || 0)
    : bookProgressMode === 'time'
    ? (Number(media?.totalDurationSeconds) || hoursMinutesToSeconds(Number(inputAudioTotalHours) || 0, Number(inputAudioTotalMinutes) || 0))
    : (Number(media?.totalPages) || Number(inputBookTotalPages) || 0);

  const bookCurrentProgress = bookProgressMode === 'chapters'
    ? (Number(media?.currentChapter) || 0)
    : bookProgressMode === 'time'
    ? (Number(media?.currentDurationSeconds) || hoursMinutesToSeconds(Number(inputAudioHours) || 0, Number(inputAudioMinutes) || 0))
    : (Number(media?.currentPage) || 0);

  const currentPercentage = bookCurrentTotal > 0
    ? Math.min(100, Math.max(0, Math.round((bookCurrentProgress / bookCurrentTotal) * 100)))
    : 0;

  useEffect(() => {
    if (media) {
      getCustomLists().then(setAllLists);
      setMediaLists(media.lists || []);
      const audio = isAudiobookItem(media);
      setBookProgressMode(media.progressMode || (audio ? 'time' : 'pages'));
      setInputBookPage(media.currentPage || 0);
      setInputBookTotalPages(media.totalPages || '');
      setInputBookChapter(media.currentChapter || 0);
      setInputBookTotalChapters(media.totalChapters || '');
      if (media.totalDurationSeconds) {
        const { hours: th, minutes: tm } = secondsToHoursMinutes(media.totalDurationSeconds);
        setInputAudioTotalHours(th);
        setInputAudioTotalMinutes(tm);
      } else {
        setInputAudioTotalHours('');
        setInputAudioTotalMinutes('');
      }
      if (media.currentDurationSeconds !== undefined) {
        const { hours: ch, minutes: cm } = secondsToHoursMinutes(media.currentDurationSeconds);
        setInputAudioHours(ch);
        setInputAudioMinutes(cm);
      } else {
        setInputAudioHours(0);
        setInputAudioMinutes(0);
      }
      setInputPercentage('');
      setIsPlayingSample(false);
      setIsPinned(Boolean(media.isPinned));
      setInputGamePlatform(media.selectedPlatform || '');
      setInputGameCustomPlatform('');
      setInputGameHours(media.hoursPlayed ?? 0);
      setInputGameCompletion(media.completionPercent ?? 0);
    }
  }, [media?.id, media?.currentPage, media?.totalPages, media?.currentChapter, media?.totalChapters, media?.currentDurationSeconds, media?.totalDurationSeconds, media?.progressMode, media?.isPinned, media?.selectedPlatform, media?.hoursPlayed, media?.completionPercent]);

  const handleApplyGameProgress = async (options: {
    hoursPlayed?: number;
    completionPercent?: number;
    selectedPlatform?: string | null;
    estimatedPlaytimeHours?: number | null;
  }) => {
    if (!media || media.type !== 'game') return;
    const updated = await updateGameProgress(media.id, options);
    if (updated) {
      setStatus(updated.status);
      setInputGameHours(updated.hoursPlayed ?? 0);
      setInputGameCompletion(updated.completionPercent ?? 0);
      setInputGamePlatform(updated.selectedPlatform || '');
      if (onUpdated) onUpdated();
      if (onUpdate) onUpdate(updated);
    }
  };

  const handleApplyBookProgress = async (options: {
    currentPage?: number;
    totalPages?: number;
    currentChapter?: number;
    totalChapters?: number;
    currentDurationSeconds?: number;
    totalDurationSeconds?: number;
    narrator?: string;
    progressMode?: 'pages' | 'chapters' | 'time';
    percentage?: number;
  }) => {
    if (!media) return;
    const updated = await updateBookProgress(media.id, options);
    if (updated) {
      setBookProgressMode(updated.progressMode || 'pages');
      setInputBookPage(updated.currentPage || 0);
      setInputBookTotalPages(updated.totalPages || '');
      setInputBookChapter(updated.currentChapter || 0);
      setInputBookTotalChapters(updated.totalChapters || '');
      if (updated.totalDurationSeconds) {
        const { hours: th, minutes: tm } = secondsToHoursMinutes(updated.totalDurationSeconds);
        setInputAudioTotalHours(th);
        setInputAudioTotalMinutes(tm);
      }
      if (updated.currentDurationSeconds !== undefined) {
        const { hours: ch, minutes: cm } = secondsToHoursMinutes(updated.currentDurationSeconds);
        setInputAudioHours(ch);
        setInputAudioMinutes(cm);
      }
      setInputPercentage('');
      setStatus(updated.status);
      if (onUpdated) onUpdated();
      if (onUpdate) onUpdate(updated);
    }
  };

  const handleApplyPercentage = async (pct: number) => {
    if (!media) return;
    const clamped = Math.max(0, Math.min(100, pct));
    if (clamped >= 100) {
      await handleFinishBook();
      return;
    }
    await handleApplyBookProgress({
      percentage: clamped,
      progressMode: bookProgressMode
    });
  };

  const handleOpenEditionSelector = async () => {
    if (!media) return;
    setShowEditionSelector(true);
    setEditionSearchQuery('');
    setIsbnLookupMessage(null);
    const workId = media.workId || (media.source === 'openlibrary' && media.externalId ? String(media.externalId) : null);
    if (workId) {
      setIsLoadingEditions(true);
      try {
        const editions = await fetchOpenLibraryEditions(workId, 35);
        setAvailableEditions(editions);
      } catch (err) {
        console.error('Failed to load editions:', err);
      } finally {
        setIsLoadingEditions(false);
      }
    }
  };

  const handleIsbnLookup = async () => {
    const raw = editionSearchQuery.trim();
    if (!raw) return;
    const cleanDigits = raw.replace(/[^0-9X]/gi, '').toUpperCase();
    const isKey = /^OL\d+M$/i.test(raw) || /^\/books\/OL\d+M$/i.test(raw);
    if (!isKey && cleanDigits.length !== 10 && cleanDigits.length !== 13) {
      setIsbnLookupMessage({
        type: 'error',
        text: 'Please enter a valid 10 or 13-digit ISBN (or Open Library edition ID).'
      });
      return;
    }

    setIsLookingUpIsbn(true);
    setIsbnLookupMessage(null);
    try {
      const existing = availableEditions.find(ed => 
        (ed.isbn && ed.isbn.replace(/[^0-9X]/gi, '').toUpperCase() === cleanDigits) ||
        (ed.isbn10 && ed.isbn10.replace(/[^0-9X]/gi, '').toUpperCase() === cleanDigits) ||
        (ed.isbn13 && ed.isbn13.replace(/[^0-9X]/gi, '').toUpperCase() === cleanDigits) ||
        (ed.id && ed.id.toLowerCase() === raw.toLowerCase())
      );

      if (existing) {
        setIsbnLookupMessage({
          type: 'success',
          text: `Found in edition list: "${existing.title}" (${existing.physicalFormat || 'Edition'})`
        });
        return;
      }

      const fetched = await fetchBookEditionByIsbn(raw);
      if (fetched) {
        setAvailableEditions(prev => [fetched, ...prev.filter(x => x.id !== fetched.id)]);
        setIsbnLookupMessage({
          type: 'success',
          text: `Found edition: "${fetched.title}" (${fetched.totalPages ? `${fetched.totalPages} pages` : 'pages unlisted'})`
        });
      } else {
        setIsbnLookupMessage({
          type: 'error',
          text: `No edition found for "${raw}" on Open Library or Google Books.`
        });
      }
    } catch {
      setIsbnLookupMessage({
        type: 'error',
        text: 'Failed to lookup ISBN. Please check your connection.'
      });
    } finally {
      setIsLookingUpIsbn(false);
    }
  };

  const filteredAvailableEditions = useMemo(() => {
    const q = editionSearchQuery.trim().toLowerCase();
    if (!q) return availableEditions;
    const cleanQ = q.replace(/[^0-9x]/gi, '');
    return availableEditions.filter(ed => {
      const matchTitle = ed.title?.toLowerCase().includes(q);
      const matchPublisher = ed.publishers?.some(p => p.toLowerCase().includes(q));
      const matchYear = ed.year?.includes(q);
      const matchFormat = ed.physicalFormat?.toLowerCase().includes(q);
      const matchIsbn = cleanQ && (
        (ed.isbn && ed.isbn.replace(/[^0-9x]/gi, '').toLowerCase().includes(cleanQ)) ||
        (ed.isbn10 && ed.isbn10.replace(/[^0-9x]/gi, '').toLowerCase().includes(cleanQ)) ||
        (ed.isbn13 && ed.isbn13.replace(/[^0-9x]/gi, '').toLowerCase().includes(cleanQ))
      );
      const matchId = ed.id?.toLowerCase().includes(q);
      return matchTitle || matchPublisher || matchYear || matchFormat || matchIsbn || matchId;
    });
  }, [availableEditions, editionSearchQuery]);

  const handleSelectEdition = async (edition: BookEdition) => {
    if (!media) return;
    setIsChangingEdition(true);
    try {
      const updated = await changeBookEdition(media.id, {
        totalPages: edition.totalPages,
        isbn: edition.isbn,
        publisher: edition.publishers?.[0],
        year: edition.year,
        bookFormat: edition.physicalFormat,
        posterUrl: edition.coverUrl,
        editionId: edition.id,
        totalDurationSeconds: edition.totalDurationSeconds,
        narrator: edition.narrator
      });
      if (updated) {
        setBookProgressMode(updated.progressMode || 'pages');
        setInputBookTotalPages(updated.totalPages || '');
        setInputBookPage(updated.currentPage || 0);
        if (updated.totalDurationSeconds) {
          const { hours: th, minutes: tm } = secondsToHoursMinutes(updated.totalDurationSeconds);
          setInputAudioTotalHours(th);
          setInputAudioTotalMinutes(tm);
        }
        if (updated.currentDurationSeconds !== undefined) {
          const { hours: ch, minutes: cm } = secondsToHoursMinutes(updated.currentDurationSeconds);
          setInputAudioHours(ch);
          setInputAudioMinutes(cm);
        }
        if (onUpdated) onUpdated();
        if (onUpdate) onUpdate(updated);
        setShowEditionSelector(false);
      }
    } finally {
      setIsChangingEdition(false);
    }
  };

  const handleToggleSamplePlayback = () => {
    if (!media?.audioPreviewUrl) return;
    if (!audioSampleRef.current) {
      audioSampleRef.current = new Audio(media.audioPreviewUrl);
      audioSampleRef.current.onended = () => setIsPlayingSample(false);
      audioSampleRef.current.onerror = () => setIsPlayingSample(false);
    }
    if (isPlayingSample) {
      audioSampleRef.current.pause();
      setIsPlayingSample(false);
    } else {
      audioSampleRef.current.play().catch(err => {
        console.warn('Audio playback failed:', err);
        setIsPlayingSample(false);
      });
      setIsPlayingSample(true);
    }
  };

  useEffect(() => {
    return () => {
      if (audioSampleRef.current) {
        audioSampleRef.current.pause();
        audioSampleRef.current = null;
      }
    };
  }, []);

  const handleQuickAudioIncrement = async (secondsToAdd: number) => {
    if (!media) return;
    const current = media.currentDurationSeconds || hoursMinutesToSeconds(Number(inputAudioHours) || 0, Number(inputAudioMinutes) || 0);
    const total = media.totalDurationSeconds || hoursMinutesToSeconds(Number(inputAudioTotalHours) || 0, Number(inputAudioTotalMinutes) || 0);
    const newSec = Math.max(0, current + secondsToAdd);
    await handleApplyBookProgress({
      currentDurationSeconds: newSec,
      totalDurationSeconds: total || undefined,
      progressMode: 'time'
    });
  };

  const handleEnrichSynopsis = async () => {
    if (!media) return;
    setIsEnrichingSynopsis(true);
    try {
      const workId = media.workId || (media.source === 'openlibrary' && media.externalId ? String(media.externalId) : undefined);
      const enriched = await enrichBookSynopsis({
        isbn: media.isbn,
        title: media.title,
        author: media.author,
        workId
      });
      if (enriched) {
        const updates: Partial<MediaItem> = {
          updatedAt: new Date().toISOString()
        };
        if (enriched.overview) updates.overview = enriched.overview;
        if (enriched.genres && (!media.genres || media.genres.length === 0)) updates.genres = enriched.genres;
        if (media.communityRating == null && enriched.communityRating != null) {
          updates.communityRating = enriched.communityRating;
          updates.communityRatingCount = enriched.communityRatingCount;
        }
        await db.media.update(media.id, updates);
        const fresh = await db.media.get(media.id);
        if (fresh) {
          if (onUpdated) onUpdated();
          if (onUpdate) onUpdate(fresh);
        }
      }
    } finally {
      setIsEnrichingSynopsis(false);
    }
  };

  const handleFinishBook = async () => {
    if (!media) return;
    const targetPage = Number(inputBookTotalPages) || media.totalPages || 0;
    const targetChapter = Number(inputBookTotalChapters) || media.totalChapters || 0;
    const targetDuration = Number(media.totalDurationSeconds) || hoursMinutesToSeconds(Number(inputAudioTotalHours) || 0, Number(inputAudioTotalMinutes) || 0);
    await handleApplyBookProgress({
      currentPage: targetPage > 0 ? targetPage : undefined,
      currentChapter: targetChapter > 0 ? targetChapter : undefined,
      totalPages: targetPage > 0 ? targetPage : undefined,
      totalChapters: targetChapter > 0 ? targetChapter : undefined,
      currentDurationSeconds: targetDuration > 0 ? targetDuration : undefined,
      totalDurationSeconds: targetDuration > 0 ? targetDuration : undefined,
      progressMode: bookProgressMode
    });
  };

  const handleToggleList = async (listName: string) => {
    if (!media) return;
    const updated = await toggleMediaList(media.id, listName);
    setMediaLists(updated);
    if (onUpdated) onUpdated();
    if (onUpdate) {
      const refreshed = await getMediaById(media.id);
      if (refreshed) onUpdate(refreshed);
    }
  };

  const handleCreateAndAddList = async () => {
    if (!newListName.trim() || !media) return;
    const created = await saveCustomList({ name: newListName.trim() });
    setAllLists(prev => [...prev.filter(l => l.id !== created.id), created]);
    const updated = await toggleMediaList(media.id, created.name);
    setMediaLists(updated);
    setNewListName('');
    setIsCreatingList(false);
    if (onUpdated) onUpdated();
    if (onUpdate) {
      const refreshed = await getMediaById(media.id);
      if (refreshed) onUpdate(refreshed);
    }
  };

  // Sync latest IGDB metadata & time-to-beat estimate (Issue #76)
  const handleSyncGame = async (silent = false) => {
    if (!isGame || !media || media.source !== 'igdb' || (!media.igdbId && !media.externalId) || isSyncing) return;
    if (!silent) setIsSyncing(true);
    setSyncNotice(null);

    try {
      const { hasUpdates, updatedItem } = await syncGameMetadata(media);
      if (hasUpdates) {
        if (onUpdated) onUpdated();
        if (onUpdate) onUpdate(updatedItem);
        if (!silent) {
          setSyncNotice({
            success: true,
            message: '✨ Updated IGDB game metadata, platforms, and playtime estimate!'
          });
        }
      } else if (!silent) {
        setSyncNotice({
          success: true,
          message: 'Game metadata is already up to date!'
        });
      }
    } catch (err) {
      if (!silent) {
        const message = err instanceof Error ? err.message : String(err);
        setSyncNotice({ success: false, message: `IGDB sync failed: ${message}` });
      }
    } finally {
      if (!silent) setIsSyncing(false);
    }
  };

  // Load episodes from IndexedDB while preserving current active season (Issue #13)
  const loadEpisodes = async (targetSeason: number | null = null) => {
    if (!isTv) return;
    const [eps, latestMedia] = await Promise.all([
      getEpisodesForMedia(media.id),
      getMediaById(media.id)
    ]);
    setEpisodes(eps);

    if (eps.length > 0) {
      setSelectedSeason(prev => {
        // If explicitly requested to switch to targetSeason (and it exists)
        if (targetSeason !== null && targetSeason !== undefined) {
          const exists = eps.some(e => e.seasonNumber === targetSeason);
          if (exists) return targetSeason;
        }

        // If user already has an active season selection that exists in this show, PRESERVE IT!
        if (prev !== null && prev !== undefined && eps.some(e => e.seasonNumber === prev)) {
          return prev;
        }

        // Default on initial load or fallback:
        const current = latestMedia?.currentSeason || media.currentSeason || 1;
        const currentExists = eps.some(e => e.seasonNumber === current);
        return currentExists ? current : (eps[0]?.seasonNumber || 1);
      });

      if (latestMedia) {
        setInputSeason(latestMedia.currentSeason || 1);
        setInputEpisode(latestMedia.currentEpisode || 0);
      }
    }
  };

  // Sync latest episodes from TVMaze/TMDB
  const handleSync = async (silent = false) => {
    if (!isTv || !media.externalId || isSyncing) return;
    if (!silent) setIsSyncing(true);
    setSyncNotice(null);

    try {
      const result = await syncMediaEpisodes(media);
      if (result.hasUpdates) {
        let msg = '';
        if (result.newEpisodesCount && result.newEpisodesCount > 0 && result.updatedTitlesCount && result.updatedTitlesCount > 0) {
          msg = `🎉 Added ${result.newEpisodesCount} new episode(s) and updated ${result.updatedTitlesCount} title(s)!`;
        } else if (result.newEpisodesCount && result.newEpisodesCount > 0) {
          msg = `🎉 Added ${result.newEpisodesCount} newly dropped episode(s)!`;
        } else if (result.updatedTitlesCount && result.updatedTitlesCount > 0) {
          msg = `✨ Updated ${result.updatedTitlesCount} newly revealed episode title(s)!`;
        } else {
          msg = `✨ Updated episode release schedules and broadcast times!`;
        }
        setSyncNotice({ success: true, message: msg });
        await loadEpisodes();
        if (onUpdated) onUpdated();
        if (onUpdate) {
          const updated = await getMediaById(media.id);
          if (updated) onUpdate(updated);
        }
      } else if (!silent) {
        setSyncNotice({ success: true, message: 'All episodes and seasons are already up to date!' });
      }
    } catch (err) {
      if (!silent) {
        const message = err instanceof Error ? err.message : String(err);
        setSyncNotice({ success: false, message: `Sync failed: ${message}` });
      }
    } finally {
      if (!silent) setIsSyncing(false);
    }
  };

  // Sync latest movie streaming availability & release dates (Issue #46)
  const handleSyncMovie = async (silent = false) => {
    if (isTv || isBook || isGame || !media || !media.externalId || isSyncing) return;
    if (!silent) setIsSyncing(true);
    setSyncNotice(null);

    try {
      const { hasUpdates, updatedItem } = await syncMovieStreamingDetails(media);
      if (hasUpdates) {
        if (onUpdated) onUpdated();
        if (onUpdate) onUpdate(updatedItem);
        if (!silent) {
          setSyncNotice({
            success: true,
            message: '✨ Updated streaming release dates and watch providers!'
          });
        }
      } else if (!silent) {
        setSyncNotice({
          success: true,
          message: 'Streaming availability and release dates are up to date.'
        });
      }
    } catch (err) {
      if (!silent) {
        const message = err instanceof Error ? err.message : String(err);
        setSyncNotice({ success: false, message: `Sync failed: ${message}` });
      }
    } finally {
      if (!silent) setIsSyncing(false);
    }
  };

  useEffect(() => {
    if (!isOpen || !media) return;
    getUserTimeZone().then(tz => setUserTz(tz));
    setSelectedSeason(null);
    loadEpisodes();
    // Silently check for new episodes if watching a TV show with external ID
    if (isTv && media.status === 'watching' && media.externalId) {
      handleSync(true);
    }
    // Silently check for movie streaming info if not yet cached
    if (media.type === 'movie' && media.source === 'tmdb' && media.externalId) {
      if (!media.theatricalReleaseDate && !media.digitalReleaseDate && (!media.streamingProviders || media.streamingProviders.length === 0)) {
        handleSyncMovie(true);
      }
    }
    // Silently hydrate rich IGDB game metadata once per session if missing new Games v2 fields
    if (
      media.type === 'game' &&
      media.source === 'igdb' &&
      (media.igdbId || media.externalId) &&
      ((media.similarGames === undefined &&
        media.storeLinks === undefined &&
        media.playtimeMainHours === undefined) ||
        (media.gameCollections === undefined && media.gameFranchises === undefined)) &&
      !autoSyncedGameIdsRef.current.has(media.id)
    ) {
      autoSyncedGameIdsRef.current.add(media.id);
      syncGameMetadata(media)
        .then(res => {
          if (res.hasUpdates) {
            if (onUpdated) onUpdated();
            if (onUpdate) onUpdate(res.updatedItem);
          }
        })
        .catch(() => {});
    }
    // Load Franchise Collection and library movies for movies in a franchise (Issue #34)
    if (media.type === 'movie') {
      const loadMovieFranchise = async () => {
        setIsLoadingCollection(true);
        try {
          let colId = media.collectionId;
          let colName = media.collectionName;

          // If collectionId is not yet linked on this library item, check TMDB on-demand
          if (!colId) {
            const apiKey = await getTmdbApiKey();
            let tmdbId = media.tmdbId || (media.source === 'tmdb' ? media.externalId : null);

            if (!tmdbId && apiKey && media.title) {
              const yearParam = media.year && media.year !== 'N/A' ? `&year=${media.year}` : '';
              const searchRes = await fetch(
                `https://api.themoviedb.org/3/search/movie?query=${encodeURIComponent(media.title)}&api_key=${encodeURIComponent(apiKey)}${yearParam}`
              ).catch(() => null);
              if (searchRes && searchRes.ok) {
                const sData = await searchRes.json();
                if (sData.results?.[0]?.id) {
                  tmdbId = sData.results[0].id;
                }
              }
            }

            if (tmdbId && apiKey) {
              const res = await fetch(`https://api.themoviedb.org/3/movie/${tmdbId}?api_key=${encodeURIComponent(apiKey)}`).catch(() => null);
              if (res && res.ok) {
                const data = await res.json();
                const col = data.belongs_to_collection;
                if (col && col.id) {
                  colId = col.id;
                  colName = col.name;
                  await db.media.update(media.id, {
                    collectionId: col.id,
                    collectionName: col.name,
                    tmdbId: media.tmdbId || tmdbId,
                    updatedAt: new Date().toISOString()
                  });
                  media.collectionId = col.id;
                  media.collectionName = col.name;
                  if (onUpdated) onUpdated();
                }
              }
            }
          }

          if (colId) {
            const [col, allMedia] = await Promise.all([
              fetchTMDBCollection(colId),
              getAllMedia()
            ]);
            setCollection(col);
            setLibraryMovies(allMedia.filter(m => m.type === 'movie'));
          } else {
            setCollection(null);
          }
        } catch (err) {
          console.error('Failed to load franchise collection:', err);
        } finally {
          setIsLoadingCollection(false);
        }
      };

      loadMovieFranchise();
    } else {
      setCollection(null);
    }
  }, [media?.id, media?.collectionId, isOpen]);

  // Franchise Next Movie & Sequence calculations (Issue #34)
  const nextFranchiseMovie: NextFranchiseMovieInfo | null = useMemo(() => {
    if (!media || media.type !== 'movie' || !collection || !collection.parts) return null;
    return getNextFranchiseMovie(media, collection.parts, libraryMovies);
  }, [media, collection, libraryMovies]);

  const franchiseSequence: FranchisePartStatus[] = useMemo(() => {
    if (!media || media.type !== 'movie' || !collection || !collection.parts) return [];
    return getFranchisePartsWithLibraryStatus(collection.parts, media, libraryMovies);
  }, [media, collection, libraryMovies]);

  // Single-pass O(E) episode index grouped by season and memoized air-date checker (must run before early return)
  const { episodesBySeason, seasonNumbers } = useMemo(() => {
    const map = new Map<number, { episodes: EpisodeItem[]; watchedCount: number }>();
    for (const ep of episodes) {
      let bucket = map.get(ep.seasonNumber);
      if (!bucket) {
        bucket = { episodes: [], watchedCount: 0 };
        map.set(ep.seasonNumber, bucket);
      }
      bucket.episodes.push(ep);
      if (ep.isWatched === 1) {
        bucket.watchedCount++;
      }
    }
    const sortedSeasons = Array.from(map.keys()).sort((a, b) => a - b);
    return { episodesBySeason: map, seasonNumbers: sortedSeasons };
  }, [episodes]);

  const episodeAirChecker = useMemo(
    () => createEpisodeAirChecker(episodes, media?.networkTimezone, liveTick),
    [episodes, media?.networkTimezone, liveTick]
  );

  const mobileCallbacksRef = useRef<{
    applyExactProgress: (s: number, e: number) => Promise<void>;
    sync?: () => Promise<void>;
  }>({
    applyExactProgress: async () => {}
  });

  const handleMobileApplyExactProgress = useCallback(async (s: number, e: number) => {
    await mobileCallbacksRef.current.applyExactProgress(s, e);
  }, []);

  const handleMobileSyncCallback = useCallback(async () => {
    if (mobileCallbacksRef.current.sync) {
      await mobileCallbacksRef.current.sync();
    }
  }, []);

  if (!isOpen || !media) return null;

  // Handle status change
  const handleStatusChange = async (newStatus: MediaStatus) => {
    setStatus(newStatus);
    await updateMediaStatus(media.id, newStatus);
    await loadEpisodes();
    if (onUpdated) onUpdated();
    if (onUpdate) {
      const updated = await getMediaById(media.id);
      if (updated) onUpdate(updated);
    }
    if (media.type === 'movie') {
      const all = await getAllMedia();
      setLibraryMovies(all.filter(m => m.type === 'movie'));
    }
  };

  const handleAddFranchisePart = async (part: TMDBCollectionPart, targetStatus: MediaStatus = 'plan_to_watch') => {
    if (!collection) return;
    setIsAddingFranchisePartId(part.id);
    try {
      const newMediaData = createMediaItemFromCollectionPart(part, collection, targetStatus);
      const saved = await saveMediaItem(newMediaData, []);
      setSyncNotice({
        success: true,
        message: `🎉 Added "${part.title}" to ${targetStatus === 'plan_to_watch' ? 'Plan to Watch' : 'Library'}!`
      });
      if (onUpdated) onUpdated();
      const all = await getAllMedia();
      setLibraryMovies(all.filter(m => m.type === 'movie'));
      syncMediaEpisodes(saved).catch(() => {});
    } catch (err) {
      setSyncNotice({
        success: false,
        message: `Failed to add "${part.title}": ${err instanceof Error ? err.message : String(err)}`
      });
    } finally {
      setIsAddingFranchisePartId(null);
    }
  };

  const handleSelectFranchiseMovie = (matched: MediaItem) => {
    if (onUpdate) {
      onUpdate(matched);
    }
  };

  // Handle rating & notes save
  const handleSaveNotes = async () => {
    setIsSavingNotes(true);
    const normalized = normalizeRating(ratingInput, activeScale);
    const finalRating = normalized !== null ? normalized : 0;
    setRating(finalRating);
    await updateMediaRatingAndNotes(media.id, finalRating, notes);
    setIsSavingNotes(false);
    setNotesSavedNotice(true);
    setTimeout(() => setNotesSavedNotice(false), 2000);
    if (onUpdated) onUpdated();
    if (onUpdate) {
      const updated = await getMediaById(media.id);
      if (updated) onUpdate(updated);
    }
  };

  const activeSeason = (selectedSeason !== null && selectedSeason !== undefined)
    ? selectedSeason
    : (media.currentSeason || seasonNumbers[0] || 1);

  mobileCallbacksRef.current.applyExactProgress = async (s: number, e: number) => {
    setInputSeason(s);
    setInputEpisode(e);
    await setExactProgress(media.id, s, e, true);
    await loadEpisodes(s);
    if (onUpdated) onUpdated();
    if (onUpdate) {
      const updated = await getMediaById(media.id);
      if (updated) onUpdate(updated);
    }
  };
  mobileCallbacksRef.current.sync = isTv
    ? () => handleSync(false)
    : isMovie
    ? () => handleSyncMovie(false)
    : isGame && media.source === 'igdb'
    ? () => handleSyncGame(false)
    : undefined;
  const handleMobileSync = mobileCallbacksRef.current.sync ? handleMobileSyncCallback : undefined;

  // Toggle single episode (Issue #13: preserve active season)
  const handleToggleEpisode = async (ep: EpisodeItem) => {
    await toggleEpisodeWatched(media.id, ep.seasonNumber, ep.episodeNumber);
    await loadEpisodes(activeSeason);
    if (onUpdated) onUpdated();
    if (onUpdate) {
      const updated = await getMediaById(media.id);
      if (updated) onUpdate(updated);
    }
  };

  // Strike off / mark all episodes up to and including a specific episode (Issue #14)
  const handleMarkUpTo = async (ep: EpisodeItem) => {
    await markEpisodesUpToWatched(media.id, ep.seasonNumber, ep.episodeNumber);
    await loadEpisodes(activeSeason);
    if (onUpdated) onUpdated();
    if (onUpdate) {
      const updated = await getMediaById(media.id);
      if (updated) onUpdate(updated);
    }
  };

  // Apply exact progress input (User requested: precise to season and episode numbers)
  const handleApplyExactProgress = async (markPrevious = true) => {
    const s = Math.max(1, parseInt(String(inputSeason), 10) || 1);
    const e = Math.max(0, parseInt(String(inputEpisode), 10) || 0);

    await setExactProgress(media.id, s, e, markPrevious);
    await loadEpisodes(s);
    if (onUpdated) onUpdated();
    if (onUpdate) {
      const updated = await getMediaById(media.id);
      if (updated) onUpdate(updated);
    }
  };

  // Mark full season watched or unwatched
  const handleToggleSeason = async (seasonNum: number, markAsWatched: boolean) => {
    await setSeasonWatched(media.id, seasonNum, markAsWatched);
    await loadEpisodes(seasonNum);
    if (onUpdated) onUpdated();
    if (onUpdate) {
      const updated = await getMediaById(media.id);
      if (updated) onUpdate(updated);
    }
  };

  // Toggle pinned status (Issue #47)
  const handleTogglePin = async () => {
    if (!media) return;
    const next = await toggleMediaPinned(media.id);
    setIsPinned(next);
    const updatedMedia: MediaItem = {
      ...media,
      isPinned: next,
      pinnedAt: next ? new Date().toISOString() : undefined
    };
    if (onUpdated) onUpdated();
    if (onUpdate) onUpdate(updatedMedia);
  };

  // Delete media item
  const handleDelete = async () => {
    if (window.confirm(`Are you sure you want to remove "${media.title}" from your library?`)) {
      await deleteMediaItem(media.id);
      if (onUpdated) onUpdated();
      if (onDelete) onDelete(media.id);
      onClose();
    }
  };

  const activeSeasonBucket = episodesBySeason.get(activeSeason);
  const currentSeasonEpisodes = activeSeasonBucket ? activeSeasonBucket.episodes : [];
  const currentSeasonWatchedCount = activeSeasonBucket ? activeSeasonBucket.watchedCount : 0;
  const isSeasonFullyWatched = currentSeasonEpisodes.length > 0 && currentSeasonWatchedCount === currentSeasonEpisodes.length;

  // Next up episode finder
  const nextUpEpisode = episodes.find(ep => ep.isWatched === 0);

  const toggleExpand = (epId: string) => {
    setExpandedEpisodes(prev => ({ ...prev, [epId]: !prev[epId] }));
  };

  return (
    <>
      {/* Mobile Bottom Sheet (< 768px) */}
      {!isDesktop && (
        <MobileMediaDetailSheet
          media={media}
          isOpen={isOpen}
          onClose={onClose}
          onUpdated={onUpdated}
          onUpdate={onUpdate}
          onDelete={onDelete}
          onEditCustom={onEditCustom}
          onOpenInCanvas={onOpenInCanvas}
          ratingScale={activeScale}
          onRatingScaleChange={handleScaleChange}
          episodes={episodes}
          selectedSeason={selectedSeason}
          onSelectSeason={setSelectedSeason}
          onToggleEpisode={handleToggleEpisode}
          onMarkUpTo={handleMarkUpTo}
          onToggleSeason={handleToggleSeason}
          onApplyExactProgress={handleMobileApplyExactProgress}
          onStatusChange={handleStatusChange}
          onTogglePin={handleTogglePin}
          isPinned={isPinned}
          onSync={handleMobileSync}
          isSyncing={isSyncing}
          onApplyBookProgress={handleApplyBookProgress}
          onApplyGameProgress={handleApplyGameProgress}
          onQuickAudioIncrement={handleQuickAudioIncrement}
          onRatingCommit={handleRatingCommit}
          runtimeDisplayFormat={runtimeDisplayFormat}
        />
      )}

      {/* Desktop Modal (>= 768px) — skip rendering desktop JSX tree on mobile viewports */}
      {isDesktop && isOpen && Boolean(media) && (
      <ModalDialog
        isOpen={isOpen && Boolean(media) && isDesktop}
        onClose={onClose}
        labelledBy={titleId}
        backdropClassName="fixed inset-0 z-50 hidden md:flex items-center justify-center p-3 sm:p-6 bg-black/80 backdrop-blur-sm overflow-y-auto animate-fadeIn"
        panelClassName="relative w-full max-w-4xl bg-[var(--modal-bg)] text-[var(--text-primary)] border border-[var(--border-light)] rounded-2xl shadow-2xl overflow-hidden my-auto flex flex-col max-h-[92vh]"
      >
        
        {/* Backdrop & Header Banner */}
        <div className="relative h-48 sm:h-64 w-full bg-zinc-950 shrink-0">
          {media.backdropUrl || media.posterUrl ? (
            <img
              src={media.backdropUrl || media.posterUrl || ''}
              alt={media.title}
              className="w-full h-full object-cover opacity-35"
            />
          ) : null}
          <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/55 to-black/15" />

          {/* Close button */}
          <IconButton
            label="Close media details"
            onClick={onClose}
            className="absolute top-4 right-4 p-2 rounded-full bg-black/60 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-white/10 backdrop-blur-md transition-all z-10"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </IconButton>

          {/* Title & metadata on top of banner */}
          <div className="absolute bottom-4 left-4 right-4 flex items-end gap-4 sm:gap-6">
            {/* Poster Thumbnail */}
            <div className="w-20 sm:w-28 aspect-[2/3] rounded-xl overflow-hidden shadow-2xl border border-white/10 shrink-0 bg-zinc-950 hidden xs:block">
              {media.posterUrl ? (
                <img src={media.posterUrl} alt={media.title} className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full flex items-center justify-center bg-zinc-800 text-zinc-600">
                  {isGame ? <Gamepad2 className="w-8 h-8 text-violet-400" /> : isTv ? <Tv className="w-8 h-8" /> : isBook ? <BookOpen className="w-8 h-8" /> : <Film className="w-8 h-8" />}
                </div>
              )}
            </div>

            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-1 flex-wrap">
                <span className={`px-2 py-0.5 rounded-lg text-[11px] font-bold flex items-center gap-1 ${
                  isGame ? 'bg-violet-600 text-white' : 'bg-[var(--accent)] text-[var(--accent-fg)]'
                }`}>
                  {isGame && <Gamepad2 className="w-3 h-3" aria-hidden="true" />}
                  <span>{isGame ? 'Game' : isTv ? 'TV Series' : isBook ? 'Book' : 'Movie'}</span>
                </span>
                {media.year && (
                  <span className="text-zinc-300 text-xs font-medium">
                    {media.year}
                  </span>
                )}
                {media.certification && (
                  <span className="px-1.5 py-0.5 rounded border border-white/20 bg-black/40 text-zinc-300 text-[10px] font-bold uppercase tracking-wider">
                    {media.certification}
                  </span>
                )}
                {!isTv && !isBook && !isGame && media.runtime && media.runtime > 0 && (
                  <span className="inline-flex items-center gap-1 text-zinc-300 text-xs font-medium" title={`Movie runtime: ${formatRuntime(media.runtime, runtimeDisplayFormat)}`}>
                    <Clock className="w-3 h-3 text-sky-400" />
                    <span>{formatRuntime(media.runtime, runtimeDisplayFormat)}</span>
                  </span>
                )}
                {isGame && (
                  <>
                    {(media.selectedPlatform || media.platforms?.[0]) && (
                      <span className="px-2 py-0.5 rounded border border-white/20 bg-black/40 text-zinc-200 text-[10px] font-semibold">
                        {media.selectedPlatform || media.platforms?.[0]}
                      </span>
                    )}
                    {media.developer && (
                      <span className="text-zinc-300 text-xs font-medium">
                        by {media.developer}
                      </span>
                    )}
                    {Boolean(media.estimatedPlaytimeHours && media.estimatedPlaytimeHours > 0) && (
                      <span className="inline-flex items-center gap-1 text-zinc-300 text-xs font-medium" title="IGDB estimated normal playthrough time">
                        <Clock className="w-3 h-3 text-violet-400" />
                        <span>~{media.estimatedPlaytimeHours}h est.</span>
                      </span>
                    )}
                    {media.releaseDate && (
                      <span className="text-zinc-400 text-xs">
                        • {media.releaseDate}
                      </span>
                    )}
                  </>
                )}
                {isTv && (
                  <>
                    {media.runtime && media.runtime > 0 && (
                      <span className="inline-flex items-center gap-1 text-zinc-300 text-xs font-medium" title="Average episode runtime">
                        <Clock className="w-3 h-3 text-sky-400" />
                        <span>~{media.runtime}m / ep</span>
                      </span>
                    )}
                    {media.totalRuntimeMinutes && media.totalRuntimeMinutes > 0 && (
                      <span className="text-zinc-400 text-xs">
                        • {formatRuntime(media.totalRuntimeMinutes, runtimeDisplayFormat)} total
                      </span>
                    )}
                    {Boolean(media.remainingRuntimeMinutes && media.remainingRuntimeMinutes > 0 && media.status !== 'completed' && media.status !== 'caught_up') && (
                      <span className="text-sky-300 text-xs font-medium">
                        ({formatRuntime(media.remainingRuntimeMinutes, runtimeDisplayFormat)} left)
                      </span>
                    )}
                  </>
                )}
                {isBook && media.author && (
                  <span className="text-zinc-300 text-xs font-medium">
                    by {media.author}
                  </span>
                )}
                {isBook && (media.progressMode === 'chapters' ? (
                  Number(media.totalChapters) > 0 ? (
                    <span className="text-zinc-400 text-xs">
                      • {media.totalChapters} chapters
                    </span>
                  ) : null
                ) : (
                  Number(media.totalPages) > 0 ? (
                    <span className="text-zinc-400 text-xs">
                      • {media.totalPages} pages
                    </span>
                  ) : null
                ))}
                {isBook && media.isbn && (
                  <span className="text-zinc-400 text-xs">
                    • ISBN {media.isbn}
                  </span>
                )}
                {media.genres && media.genres.length > 0 && (
                  <span className="text-zinc-400 text-xs truncate max-w-xs">
                    • {Array.isArray(media.genres) ? media.genres.join(', ') : media.genres}
                  </span>
                )}
                {media.communityRating !== undefined && media.communityRating !== null && (
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-black/60 backdrop-blur-md border border-white/20 text-xs font-semibold text-white shrink-0 ml-1" title={`Public / Community Rating: ${formatRating(media.communityRating, activeScale)} / ${activeScale}${media.communityRatingCount ? ` (${media.communityRatingCount.toLocaleString()} votes)` : ''} [${media.source.toUpperCase()}]`}>
                    <Globe className="w-3 h-3 text-sky-400 shrink-0" />
                    <span>Public: <strong className="text-[#ffd60a]">{formatRating(media.communityRating, activeScale)}</strong> / {activeScale}</span>
                    {media.communityRatingCount ? (
                      <span className="text-[10px] text-zinc-300 font-normal">({media.communityRatingCount.toLocaleString()})</span>
                    ) : null}
                  </span>
                )}
              </div>

              <h2 id={titleId} className="text-xl sm:text-2xl lg:text-3xl font-bold text-white tracking-tight truncate" title={media.title}>
                {media.title}
              </h2>
            </div>
          </div>
        </div>

        {/* Modal Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">

          {/* Next in Franchise Prompt Banner (Issue #34) */}
          {nextFranchiseMovie && (
            <div className="relative overflow-hidden p-4 rounded-xl bg-[var(--badge-purple-bg)] border border-[var(--badge-purple-border)] shadow-lg">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  {nextFranchiseMovie.part.poster_path ? (
                    <img
                      src={nextFranchiseMovie.part.poster_path.startsWith('http') ? nextFranchiseMovie.part.poster_path : `https://image.tmdb.org/t/p/w200${nextFranchiseMovie.part.poster_path}`}
                      alt={nextFranchiseMovie.part.title}
                      className="w-12 h-16 sm:w-14 sm:h-20 object-cover rounded-lg shadow-md shrink-0 border border-[var(--border-light)]"
                    />
                  ) : (
                    <div className="w-12 h-16 sm:w-14 sm:h-20 bg-[var(--bg-secondary)] rounded-lg flex items-center justify-center text-[var(--badge-purple-text)] shrink-0 border border-[var(--badge-purple-border)]">
                      <Film className="w-6 h-6" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                      <span className="flex items-center gap-1 text-[11px] font-bold text-[var(--badge-purple-text)] bg-[var(--bg-secondary)]/80 border border-[var(--badge-purple-border)] px-2 py-0.5 rounded-full">
                        <Sparkles className="w-3 h-3 text-[var(--badge-amber-text)]" />
                        Next in Franchise
                      </span>
                      <span className="text-[11px] text-[var(--text-secondary)] font-medium">
                        Part {nextFranchiseMovie.nextIndex + 1} of {nextFranchiseMovie.totalParts}
                      </span>
                    </div>
                    <h4 className="text-sm sm:text-base font-bold text-[var(--text-primary)] truncate" title={nextFranchiseMovie.part.title}>
                      {nextFranchiseMovie.part.title}
                    </h4>
                    <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)] mt-0.5">
                      <span>{nextFranchiseMovie.part.release_date ? nextFranchiseMovie.part.release_date.slice(0, 4) : 'Upcoming'}</span>
                      {nextFranchiseMovie.part.vote_average ? (
                        <>
                          <span>•</span>
                          <span className="flex items-center gap-0.5 text-[var(--badge-amber-text)] font-semibold">
                            <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                            {nextFranchiseMovie.part.vote_average.toFixed(1)}
                          </span>
                        </>
                      ) : null}
                    </div>
                    {nextFranchiseMovie.part.overview && (
                      <p className="text-[11px] text-[var(--text-secondary)] line-clamp-1 mt-1 max-w-xl">
                        {nextFranchiseMovie.part.overview}
                      </p>
                    )}
                  </div>
                </div>

                {/* Quick Add or View action */}
                <div className="flex items-center gap-2 shrink-0 self-end sm:self-center w-full sm:w-auto">
                  {nextFranchiseMovie.isAlreadyInLibrary && nextFranchiseMovie.libraryItem ? (
                    <div className="flex items-center gap-2 w-full sm:w-auto flex-wrap sm:flex-nowrap">
                      {nextFranchiseMovie.libraryStatus !== 'completed' && (
                        <button
                          type="button"
                          onClick={async () => {
                            await updateMediaStatus(nextFranchiseMovie.libraryItem!.id, 'completed');
                            setSyncNotice({ success: true, message: `🎉 Marked "${nextFranchiseMovie.part.title}" as Watched!` });
                            if (onUpdated) onUpdated();
                            const all = await getAllMedia();
                            setLibraryMovies(all.filter(m => m.type === 'movie'));
                          }}
                          className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs transition-all shadow-md active:scale-95 cursor-pointer"
                          title="Mark as Watched"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Mark Watched</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleSelectFranchiseMovie(nextFranchiseMovie.libraryItem!)}
                        className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-purple-600 hover:bg-purple-500 text-white font-bold text-xs transition-all shadow-md active:scale-95 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>View Movie ({nextFranchiseMovie.libraryStatus === 'completed' ? 'Completed' : nextFranchiseMovie.libraryStatus === 'watching' ? 'Watching' : 'Plan to Watch'})</span>
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 w-full sm:w-auto flex-wrap sm:flex-nowrap">
                      <button
                        type="button"
                        disabled={isAddingFranchisePartId === nextFranchiseMovie.part.id}
                        onClick={() => handleAddFranchisePart(nextFranchiseMovie.part, 'plan_to_watch')}
                        className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-50 text-[var(--text-primary)] font-semibold text-xs border border-[var(--border-light)] transition-all shadow-md active:scale-95 cursor-pointer"
                        title="Add to Plan to Watch"
                      >
                        {isAddingFranchisePartId === nextFranchiseMovie.part.id ? (
                          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Plus className="w-3.5 h-3.5" />
                        )}
                        <span>Plan to Watch</span>
                      </button>
                      <button
                        type="button"
                        disabled={isAddingFranchisePartId === nextFranchiseMovie.part.id}
                        onClick={() => handleAddFranchisePart(nextFranchiseMovie.part, 'watching')}
                        className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[var(--accent)] hover:brightness-110 disabled:opacity-50 text-[var(--accent-fg)] font-bold text-xs transition-all shadow-md active:scale-95 cursor-pointer"
                        title="Add to Library & Start Watching"
                      >
                        <PlayCircle className="w-3.5 h-3.5" />
                        <span>Watching</span>
                      </button>
                      <button
                        type="button"
                        disabled={isAddingFranchisePartId === nextFranchiseMovie.part.id}
                        onClick={() => handleAddFranchisePart(nextFranchiseMovie.part, 'completed')}
                        className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold text-xs transition-all shadow-md active:scale-95 cursor-pointer"
                        title="Add to Library and Mark as Watched"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Watched</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Studios & Origin Metadata */}
          {((Array.isArray(media.productionCompanies) && media.productionCompanies.length > 0) ||
            (Array.isArray(media.distributionCompanies) && media.distributionCompanies.length > 0) ||
            (Array.isArray(media.networks) && media.networks.length > 0) ||
            Boolean(media.basedOn) ||
            Boolean(media.studioOwner)) && (
            <div className="p-3 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-light)] flex flex-wrap gap-x-4 gap-y-2 text-[11px]">
              {media.studioOwner && (
                <div>
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)] mr-1.5">Owner:</span>
                  <span className="font-semibold text-[var(--text-primary)]">{media.studioOwner}</span>
                </div>
              )}
              {Array.isArray(media.productionCompanies) && media.productionCompanies.length > 0 && (
                <div>
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)] mr-1.5">Studio:</span>
                  <span className="text-[var(--text-secondary)]">{media.productionCompanies.join(', ')}</span>
                </div>
              )}
              {Array.isArray(media.distributionCompanies) && media.distributionCompanies.length > 0 && (
                <div>
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)] mr-1.5">Distributor:</span>
                  <span className="text-[var(--text-secondary)]">{media.distributionCompanies.join(', ')}</span>
                </div>
              )}
              {Array.isArray(media.networks) && media.networks.length > 0 && (
                <div>
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)] mr-1.5">Network:</span>
                  <span className="text-[var(--text-secondary)]">{media.networks.join(', ')}</span>
                </div>
              )}
              {media.basedOn && (
                <div>
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)] mr-1.5">Based on:</span>
                  <span className="text-[var(--badge-purple-text)] font-medium">{media.basedOn}</span>
                </div>
              )}
            </div>
          )}

          {/* Franchise / Series Collection Full Sequence (Issue #34) */}
          {isGame && (
            <GameSeriesSection
              media={media}
              isOpen={isOpen}
              onUpdated={onUpdated}
              onUpdate={onUpdate}
              onOpenInCanvas={onOpenInCanvas}
              onClose={onClose}
              onNotice={setSyncNotice}
            />
          )}

          {(collection || media.collectionName) && (
            <div className="p-4 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-light)] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-[var(--badge-purple-bg)] text-[var(--badge-purple-text)] flex items-center justify-center shrink-0">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-xs sm:text-sm font-bold text-[var(--badge-purple-text)] flex items-center gap-1.5 truncate">
                      <span>{collection ? collection.name : media.collectionName}</span>
                      {collection && (
                        <span className="text-[10px] text-[var(--text-secondary)] font-normal">
                          ({collection.parts.length} movies)
                        </span>
                      )}
                    </h3>
                    <p className="text-[10px] text-[var(--text-secondary)]">
                      Official TMDB Movie Franchise Sequence
                    </p>
                  </div>
                </div>

                {onOpenInCanvas && (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenInCanvas(media);
                      onClose();
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white font-bold text-xs transition-all shadow-xs cursor-pointer"
                  >
                    <Network className="w-3.5 h-3.5" />
                    <span>Open in Canvas</span>
                  </button>
                )}
              </div>

              {/* Sequence Carousel */}
              {isLoadingCollection ? (
                <div className="flex items-center justify-center py-6 text-[var(--text-secondary)] text-xs">
                  <RefreshCw className="w-4 h-4 animate-spin mr-2 text-[var(--badge-purple-text)]" />
                  <span>Loading franchise collection sequence...</span>
                </div>
              ) : franchiseSequence.length > 0 ? (
                <div className="flex gap-3 overflow-x-auto pb-2 pt-1 scrollbar-thin">
                  {franchiseSequence.map(({ part, index, isCurrent, isInLibrary, libraryItem, status: partStatus }) => {
                    const posterUrl = part.poster_path 
                      ? (part.poster_path.startsWith('http') ? part.poster_path : `https://image.tmdb.org/t/p/w200${part.poster_path}`)
                      : null;
                    const year = part.release_date ? part.release_date.slice(0, 4) : 'N/A';

                    return (
                      <div
                        key={part.id}
                        className={`group relative flex flex-col w-32 sm:w-36 shrink-0 rounded-xl overflow-hidden bg-[var(--card-bg)] border transition-all ${
                          isCurrent
                            ? 'border-purple-500 ring-2 ring-purple-500/40 shadow-lg shadow-purple-500/10'
                            : isInLibrary
                            ? 'border-[var(--border-light)] hover:border-[var(--accent)] cursor-pointer'
                            : 'border-[var(--border-light)] hover:border-[var(--accent)]/60'
                        }`}
                        onClick={() => {
                          if (!isCurrent && isInLibrary && libraryItem) {
                            handleSelectFranchiseMovie(libraryItem);
                          }
                        }}
                      >
                        {/* Poster */}
                        <div className="relative aspect-[2/3] w-full bg-[var(--bg-tertiary)] overflow-hidden">
                          {posterUrl ? (
                            <img
                              src={posterUrl}
                              alt={part.title}
                              className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                              loading="lazy"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-[var(--text-tertiary)]">
                              <Film className="w-8 h-8 opacity-40" />
                            </div>
                          )}

                          {/* Part Index Badge */}
                          <div className="absolute top-1.5 left-1.5">
                            <span className="px-1.5 py-0.5 rounded bg-black/70 backdrop-blur-xs text-[9px] font-bold text-white border border-white/10">
                              #{index + 1}
                            </span>
                          </div>

                          {/* Year Badge */}
                          <div className="absolute top-1.5 right-1.5">
                            <span className="px-1.5 py-0.5 rounded bg-black/70 backdrop-blur-xs text-[9px] font-medium text-zinc-200 border border-white/10">
                              {year}
                            </span>
                          </div>

                          {/* Rating Pill */}
                          {part.vote_average ? (
                            <div className="absolute bottom-1.5 left-1.5">
                              <span className="flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-black/75 backdrop-blur-xs text-[9px] font-bold text-[#ffd60a] border border-white/10">
                                <Star className="w-2 h-2 fill-[#ffd60a]" />
                                {part.vote_average.toFixed(1)}
                              </span>
                            </div>
                          ) : null}
                        </div>

                        {/* Title & Status */}
                        <div className="p-2 flex flex-col flex-1 justify-between gap-1.5">
                          <h5 className="text-[11px] font-bold text-[var(--text-primary)] truncate" title={part.title}>
                            {part.title}
                          </h5>

                          {/* Status Pill or Quick Add */}
                          {isCurrent ? (
                            <span className="text-center text-[9px] font-bold py-0.5 px-1 rounded bg-[var(--badge-purple-bg)] text-[var(--badge-purple-text)] border border-[var(--badge-purple-border)]">
                              Viewing Now
                            </span>
                          ) : isInLibrary && libraryItem ? (
                            <div className="flex items-center justify-between gap-1">
                              <span className={`text-[9px] font-bold py-0.5 px-1.5 rounded border truncate ${
                                partStatus === 'completed'
                                  ? 'bg-[var(--badge-emerald-bg)] text-[var(--badge-emerald-text)] border-[var(--badge-emerald-border)]'
                                  : partStatus === 'watching'
                                  ? 'bg-[var(--badge-amber-bg)] text-[var(--badge-amber-text)] border-[var(--badge-amber-border)]'
                                  : 'bg-[var(--accent-bg)] text-[var(--accent-text)] border-[var(--accent)]/30'
                              }`}>
                                {partStatus === 'completed' ? 'Watched' : partStatus === 'watching' ? 'Watching' : 'Plan to Watch'}
                              </span>
                              {partStatus !== 'completed' ? (
                                <button
                                  type="button"
                                  onClick={async (e) => {
                                    e.stopPropagation();
                                    await updateMediaStatus(libraryItem.id, 'completed');
                                    setSyncNotice({ success: true, message: `🎉 Marked "${part.title}" as Watched!` });
                                    if (onUpdated) onUpdated();
                                    const all = await getAllMedia();
                                    setLibraryMovies(all.filter(m => m.type === 'movie'));
                                  }}
                                  className="p-1 rounded bg-[var(--badge-emerald-bg)] hover:bg-emerald-600 text-[var(--badge-emerald-text)] hover:text-white border border-[var(--badge-emerald-border)] transition-all cursor-pointer shrink-0"
                                  title="Mark as Watched"
                                >
                                  <Check className="w-2.5 h-2.5" />
                                </button>
                              ) : (
                                <Eye className="w-3 h-3 text-[var(--text-tertiary)] group-hover:text-[var(--text-primary)] transition-colors shrink-0" />
                              )}
                            </div>
                          ) : (
                            <div className="flex items-center gap-1 w-full">
                              <button
                                type="button"
                                disabled={isAddingFranchisePartId === part.id}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleAddFranchisePart(part, 'plan_to_watch');
                                }}
                                className="flex items-center justify-center gap-1 flex-1 py-1 px-1 rounded-lg bg-[var(--accent)]/20 hover:bg-[var(--accent)] text-[var(--accent-text)] hover:text-[var(--accent-fg)] border border-[var(--accent)]/30 text-[10px] font-bold transition-all shadow-xs cursor-pointer"
                                title="Add to Watchlist"
                              >
                                {isAddingFranchisePartId === part.id ? (
                                  <RefreshCw className="w-2.5 h-2.5 animate-spin" />
                                ) : (
                                  <Plus className="w-2.5 h-2.5" />
                                )}
                                <span>Add</span>
                              </button>
                              <button
                                type="button"
                                disabled={isAddingFranchisePartId === part.id}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleAddFranchisePart(part, 'completed');
                                }}
                                className="flex items-center justify-center p-1 rounded-lg bg-emerald-600/25 hover:bg-emerald-600 text-emerald-400 hover:text-white border border-emerald-500/30 text-[10px] font-bold transition-all shadow-xs cursor-pointer"
                                title="Add and mark as Watched"
                              >
                                <Check className="w-2.5 h-2.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>
          )}
          
          {/* Controls Bar: Status, Rating, and Quick Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 bg-[var(--bg-primary)] rounded-xl border border-[var(--border-light)]">
            {/* Status Selector */}
            <div className="flex items-center gap-2">
              <label htmlFor="detail-status-select" className="text-xs text-[var(--text-secondary)] font-medium">Status:</label>
              <select
                id="detail-status-select"
                value={status}
                onChange={(e) => handleStatusChange(e.target.value as MediaStatus)}
                className="px-3 py-1.5 bg-[var(--bg-secondary)] border border-[var(--input-border)] rounded-lg text-xs font-semibold text-[var(--text-primary)] focus:border-[var(--accent)] cursor-pointer"
              >
                {isBook ? (
                  <>
                    <option value="watching">Reading</option>
                    <option value="plan_to_watch">Plan to Read</option>
                    <option value="completed">Read</option>
                    <option value="on_hold">On Hold</option>
                    <option value="dropped">Did Not Finish (DNF)</option>
                  </>
                ) : isGame ? (
                  <>
                    <option value="watching">Playing</option>
                    <option value="plan_to_watch">Plan to Play</option>
                    <option value="completed">Completed</option>
                    <option value="on_hold">On Hold</option>
                    <option value="dropped">Dropped</option>
                  </>
                ) : (
                  <>
                    <option value="watching">Watching</option>
                    {isTv && <option value="caught_up">Caught Up</option>}
                    <option value="plan_to_watch">Plan to Watch</option>
                    <option value="completed">Completed</option>
                    <option value="on_hold">On Hold</option>
                    <option value="dropped">Dropped</option>
                  </>
                )}
              </select>
            </div>

            {/* Quick Rating with Direct Decimal Input & Scale Selector */}
            <div className="flex items-center gap-2">
              <label htmlFor="detail-rating-input" className="text-xs text-[var(--text-secondary)] font-medium flex items-center gap-1">
                <Star className="w-3.5 h-3.5 text-amber-400 fill-amber-400" aria-hidden="true" />
                <span>My Rating:</span>
              </label>
              <div className="flex items-center bg-[var(--bg-secondary)] border border-[var(--input-border)] rounded-lg px-2 py-1 focus-within:border-[var(--accent)] transition-all focus-ring-within">
                <input
                  id="detail-rating-input"
                  type="number"
                  min="0"
                  max={RATING_SCALE_CONFIG[activeScale].max}
                  step={RATING_SCALE_CONFIG[activeScale].step}
                  placeholder="Unrated"
                  value={ratingInput}
                  onChange={(e) => setRatingInput(e.target.value)}
                  onBlur={() => handleRatingCommit(ratingInput)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      (e.target as HTMLInputElement).blur();
                    }
                  }}
                  className="w-16 bg-transparent text-xs font-semibold text-[var(--badge-amber-text)] placeholder-[var(--text-secondary)]"
                />
                <select
                  aria-label="Rating scale"
                  value={activeScale}
                  onChange={(e) => handleScaleChange(e.target.value as RatingScale)}
                  className="bg-transparent text-[11px] font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer border-l border-[var(--border-light)] pl-1.5"
                  title="Switch rating scale"
                >
                  <option value="10" className="bg-[var(--card-bg)] text-[var(--text-primary)]">/ 10</option>
                  <option value="5" className="bg-[var(--card-bg)] text-[var(--text-primary)]">/ 5</option>
                  <option value="100" className="bg-[var(--card-bg)] text-[var(--text-primary)]">/ 100</option>
                </select>
              </div>
            </div>

            {/* Action buttons (Sync / Canvas / Edit Custom / Delete) */}
            <div className="flex items-center gap-2 ml-auto">
              {onOpenInCanvas && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenInCanvas(media);
                    onClose();
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--accent)]/15 hover:bg-[var(--accent)]/25 text-[var(--accent-text)] border border-[var(--accent)]/30 text-xs font-semibold transition-all shadow-xs"
                  title="View in Franchise Canvas"
                >
                  <Network className="w-3.5 h-3.5" />
                  <span>Franchise Canvas</span>
                </button>
              )}

              {isTv && media.externalId && (
                <button
                  type="button"
                  onClick={() => handleSync(false)}
                  disabled={isSyncing}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-light)] text-xs font-medium transition-all disabled:opacity-50"
                  title="Check TVMaze/TMDB for new seasons, episodes, and updated titles"
                >
                  <RefreshCw className={`w-3.5 h-3.5 text-emerald-400 ${isSyncing ? 'animate-spin' : ''}`} />
                  <span>{isSyncing ? 'Checking...' : 'Sync Episodes'}</span>
                </button>
              )}

              {!isTv && !isBook && !isGame && media.source === 'tmdb' && media.externalId && (
                <button
                  type="button"
                  onClick={() => handleSyncMovie(false)}
                  disabled={isSyncing}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-light)] text-xs font-medium transition-all disabled:opacity-50"
                  title="Check TMDB for updated theatrical/streaming release dates & available platforms"
                >
                  <RefreshCw className={`w-3.5 h-3.5 text-sky-400 ${isSyncing ? 'animate-spin' : ''}`} />
                  <span>{isSyncing ? 'Checking...' : 'Sync Streaming'}</span>
                </button>
              )}

              {isGame && media.source === 'igdb' && (media.igdbId || media.externalId) && (
                <button
                  type="button"
                  onClick={() => handleSyncGame(false)}
                  disabled={isSyncing}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-light)] text-xs font-medium transition-all disabled:opacity-50 cursor-pointer"
                  title="Refresh IGDB metadata, platforms, and time-to-beat estimate while preserving your progress"
                >
                  <RefreshCw className={`w-3.5 h-3.5 text-violet-400 ${isSyncing ? 'animate-spin' : ''}`} />
                  <span>{isSyncing ? 'Syncing...' : 'Sync IGDB'}</span>
                </button>
              )}

              {/* Pin / Unpin Action (Issue #47) */}
              <button
                type="button"
                onClick={handleTogglePin}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  isPinned
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-xs hover:brightness-110'
                    : 'bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-light)]'
                }`}
                title={isPinned ? 'Unpin from top of library' : 'Pin to top of library'}
              >
                <Pin className={`w-3.5 h-3.5 ${isPinned ? 'fill-current' : 'text-[var(--accent-text)]'}`} />
                <span>{isPinned ? 'Unpin' : 'Pin to Top'}</span>
              </button>

              {onEditCustom && (
                <button
                  type="button"
                  onClick={() => onEditCustom(media)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-light)] text-xs font-medium transition-all"
                  title="Edit metadata or custom episodes"
                >
                  <Edit3 className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                  <span>Edit</span>
                </button>
              )}
              <button
                type="button"
                aria-label="Delete from library"
                onClick={handleDelete}
                className="p-1.5 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--badge-red-bg)] text-[var(--text-secondary)] hover:text-[var(--badge-red-text)] border border-[var(--border-light)] hover:border-[var(--badge-red-border)] text-xs transition-all"
                title="Delete from library"
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Folders & Custom Lists assignment */}
          <div className="p-3.5 bg-[var(--bg-primary)] rounded-xl border border-[var(--border-light)] space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--text-secondary)] flex items-center gap-1.5">
                <Folder className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                <span>Folders & Custom Lists:</span>
              </span>
              {isCreatingList ? (
                <div className="flex items-center gap-1">
                  <input
                    type="text"
                    aria-label="New folder or list name"
                    value={newListName}
                    onChange={(e) => setNewListName(e.target.value)}
                    placeholder="New list name..."
                    className="px-2 py-0.5 bg-[var(--input-bg)] border border-[var(--input-border)] rounded text-xs text-[var(--text-primary)]"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleCreateAndAddList();
                    }}
                  />
                  <button
                    type="button"
                    onClick={handleCreateAndAddList}
                    className="px-2 py-0.5 rounded bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold"
                  >
                    Add
                  </button>
                  <IconButton
                    label="Cancel new folder"
                    onClick={() => setIsCreatingList(false)}
                    className="p-0.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </IconButton>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsCreatingList(true)}
                  className="text-xs text-[var(--accent-text)] hover:underline flex items-center gap-1 font-semibold"
                >
                  <Plus className="w-3 h-3" />
                  <span>New Folder</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 flex-wrap pt-1">
              {allLists.length === 0 && !isCreatingList && (
                <span className="text-xs text-[var(--text-tertiary)] italic">
                  No folders created yet. Click "+ New Folder" to organize!
                </span>
              )}
              {allLists.map(list => {
                const isMember = mediaLists.includes(list.name);
                return (
                  <button
                    key={list.id}
                    type="button"
                    onClick={() => handleToggleList(list.name)}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium border transition-all ${
                      isMember
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--accent)] shadow-sm'
                        : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] border-[var(--border-light)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {isMember && <Check className="w-3 h-3" />}
                    <span>{list.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Sync Notice Banner */}
          {syncNotice && (
            <div
              role={syncNotice.success ? 'status' : 'alert'}
              className={`p-3 rounded-xl text-xs flex items-center justify-between gap-2 border animate-fadeIn ${
                syncNotice.success
                  ? 'bg-[var(--badge-emerald-bg)] text-[var(--badge-emerald-text)] border-[var(--badge-emerald-border)]'
                  : 'bg-[var(--badge-red-bg)] text-[var(--badge-red-text)] border-[var(--badge-red-border)]'
              }`}
            >
              <span>{syncNotice.message}</span>
              <button
                type="button"
                aria-label="Dismiss notice"
                onClick={() => setSyncNotice(null)}
                className="text-current opacity-75 hover:opacity-100 text-xs px-1"
              >
                ✕
              </button>
            </div>
          )}

          {/* Overview / Synopsis */}
          {(media.overview || isBook) && (
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5 flex-wrap">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">Overview</h3>
                {isBook && (
                  <button
                    type="button"
                    disabled={isEnrichingSynopsis}
                    onClick={handleEnrichSynopsis}
                    className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] text-[var(--accent-text)] hover:brightness-110 border border-[var(--border-light)] text-[11px] font-semibold transition-all active:scale-95 disabled:opacity-50 cursor-pointer shadow-xs"
                    title="Enrich plot synopsis and genres from Google Books or Open Library"
                  >
                    {isEnrichingSynopsis ? <RefreshCw className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3 text-amber-400" />}
                    <span>{isEnrichingSynopsis ? 'Enriching...' : (media.overview ? 'Enrich Blurb & Genres' : 'Fetch Blurb & Genres')}</span>
                  </button>
                )}
              </div>
              {media.overview ? (
                <p className="text-sm text-[var(--text-primary)] leading-relaxed whitespace-pre-line">{media.overview}</p>
              ) : (
                <p className="text-xs italic text-[var(--text-tertiary)] py-1">
                  No synopsis available yet. Click "Fetch Blurb & Genres" above to retrieve one.
                </p>
              )}
            </div>
          )}

          {/* WHERE TO WATCH & RELEASE TIMELINE (Issue #46) */}
          {!isBook && !isGame && (() => {
            const movieStreamingInfo = !isTv ? getMovieStreamingStatus(media) : null;
            const hasProviders = media.streamingProviders && media.streamingProviders.length > 0;
            const hasDates = Boolean(media.theatricalReleaseDate || media.digitalReleaseDate);
            if (!hasProviders && !hasDates && isTv) return null;

            return (
              <div className="p-4 bg-[var(--bg-primary)] rounded-xl border border-[var(--border-light)] space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <Tv className="w-4 h-4 text-emerald-400" />
                    <h3 className="text-sm font-bold text-[var(--text-primary)]">
                      {!isTv ? 'Where to Watch & Release Timeline' : 'Where to Watch / Streaming'}
                    </h3>
                  </div>
                  {!isTv && movieStreamingInfo && movieStreamingInfo.state !== 'unknown' && (
                    <span className={`text-[11px] px-2.5 py-0.5 rounded-full font-semibold border ${
                      movieStreamingInfo.state === 'streaming'
                        ? 'bg-[var(--badge-emerald-bg)] text-[var(--badge-emerald-text)] border-[var(--badge-emerald-border)]'
                        : movieStreamingInfo.state === 'digital_upcoming'
                        ? 'bg-[var(--badge-sky-bg)] text-[var(--badge-sky-text)] border-[var(--badge-sky-border)]'
                        : movieStreamingInfo.state === 'in_theaters'
                        ? 'bg-[var(--badge-amber-bg)] text-[var(--badge-amber-text)] border-[var(--badge-amber-border)]'
                        : 'bg-[var(--badge-purple-bg)] text-[var(--badge-purple-text)] border-[var(--badge-purple-border)]'
                    }`}>
                      {movieStreamingInfo.badgeLabel}
                    </span>
                  )}
                </div>

                {/* Available Subscription Streaming Services */}
                {hasProviders ? (
                  <div>
                    <span className="text-[11px] text-[var(--text-secondary)] font-medium block mb-2">
                      Subscription Streaming:
                    </span>
                    <div className="flex items-center gap-2 flex-wrap">
                      {media.streamingProviders!.map(provider => (
                        <div
                          key={provider.id}
                          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-light)] text-xs font-semibold text-[var(--text-primary)] shadow-xs"
                        >
                          {provider.logoUrl ? (
                            <img src={provider.logoUrl} alt={provider.name} className="w-4 h-4 rounded object-cover" />
                          ) : (
                            <Play className="w-3.5 h-3.5 text-emerald-400" />
                          )}
                          <span>{provider.name}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  !isTv && (
                    <div className="text-xs text-[var(--text-secondary)]">
                      {movieStreamingInfo?.state === 'in_theaters'
                        ? '🎬 Currently showing in theaters. Subscription streaming release has not yet been announced.'
                        : movieStreamingInfo?.state === 'digital_upcoming'
                        ? '⏳ Not yet on subscription streaming. Digital release is scheduled as listed below.'
                        : 'No subscription streaming provider currently listed for your region.'}
                    </div>
                  )
                )}

                {/* Theatrical vs Digital Release Dates for Movies */}
                {!isTv && (media.theatricalReleaseDate || media.digitalReleaseDate) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-[var(--border-light)] text-xs">
                    {media.theatricalReleaseDate && (
                      <div className="p-2.5 bg-[var(--bg-secondary)] rounded-lg border border-[var(--border-light)] flex flex-col">
                        <span className="text-[11px] text-[var(--text-secondary)] flex items-center gap-1 mb-0.5">
                          <Film className="w-3 h-3 text-amber-400" />
                          Theatrical Premiere
                        </span>
                        <span className="font-semibold text-[var(--text-primary)] font-mono">
                          {new Date(media.theatricalReleaseDate).toLocaleDateString(undefined, { dateStyle: 'medium' })}
                        </span>
                      </div>
                    )}
                    {media.digitalReleaseDate && (
                      <div className="p-2.5 bg-[var(--bg-secondary)] rounded-lg border border-[var(--border-light)] flex flex-col">
                        <span className="text-[11px] text-[var(--text-secondary)] flex items-center gap-1 mb-0.5">
                          <Clock className="w-3 h-3 text-sky-400" />
                          Digital / Streaming Drop
                        </span>
                        <span className="font-semibold text-[var(--text-primary)] font-mono">
                          {new Date(media.digitalReleaseDate).toLocaleDateString(undefined, { dateStyle: 'medium' })}
                          {movieStreamingInfo?.countdownDays && movieStreamingInfo.countdownDays > 0 ? (
                            <span className="text-[11px] text-[var(--badge-sky-text)] font-normal ml-1">
                              ({movieStreamingInfo.countdownDays} days away)
                            </span>
                          ) : null}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })()}

          {/* GAME PROGRESS & DETAILS (Issue #76) */}
          {isGame && (() => {
            const gameHours = Number(media.hoursPlayed) || 0;
            const gameEst = Number(media.estimatedPlaytimeHours) || 0;
            const gamePct = Math.min(100, Math.max(0, Math.round(Number(media.completionPercent) || 0)));
            const platformOptions = Array.from(
              new Set([
                ...(media.platforms || []),
                ...(media.selectedPlatform ? [media.selectedPlatform] : [])
              ].filter(Boolean))
            );
            const devs = media.developers?.length ? media.developers.join(', ') : media.developer || '';
            const pubs = media.publishers?.length ? media.publishers.join(', ') : media.publisher || '';

            return (
              <div className="space-y-4 pt-2 border-t border-[var(--border-light)]">
                <div className="p-4 bg-[var(--bg-primary)] rounded-xl border border-[var(--border-light)] space-y-4">
                  {/* Header */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Gamepad2 className="w-4 h-4 text-violet-400" aria-hidden="true" />
                      <h3 className="text-sm font-bold text-[var(--text-primary)]">Game Progress</h3>
                    </div>
                    <div className="flex items-center gap-2 text-xs font-mono">
                      <span className="text-[var(--text-secondary)]">
                        {gameEst > 0 ? `${gameHours}h / ~${gameEst}h` : `${gameHours}h played`}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-violet-500/15 text-violet-400 border border-violet-500/30 font-bold">
                        {gamePct}%
                      </span>
                    </div>
                  </div>

                  {/* Slim Progress Bar */}
                  <div className="w-full h-2 bg-[var(--bg-tertiary)] rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all duration-300 rounded-full ${
                        status === 'completed' || gamePct >= 100
                          ? 'bg-emerald-500'
                          : 'bg-gradient-to-r from-violet-500 to-[var(--accent)]'
                      }`}
                      style={{ width: `${gamePct}%` }}
                    />
                  </div>

                  {/* Platform Selector */}
                  <div className="space-y-2">
                    <label htmlFor="detail-game-platform-select" className="block text-xs font-semibold text-[var(--text-secondary)]">
                      Selected Platform
                    </label>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <select
                        id="detail-game-platform-select"
                        value={inputGamePlatform}
                        onChange={(e) => {
                          const nextPlat = e.target.value;
                          setInputGamePlatform(nextPlat);
                          handleApplyGameProgress({ selectedPlatform: nextPlat || null });
                        }}
                        className="flex-1 px-3 py-1.5 bg-[var(--input-bg)] border border-[var(--input-border)] rounded-lg text-xs text-[var(--text-primary)] focus:border-[var(--accent)] cursor-pointer"
                      >
                        <option value="">Not selected</option>
                        {platformOptions.map(plat => (
                          <option key={plat} value={plat}>{plat}</option>
                        ))}
                      </select>
                      <div className="flex gap-1.5 sm:w-56">
                        <input
                          type="text"
                          aria-label="Custom game platform"
                          value={inputGameCustomPlatform}
                          onChange={(e) => setInputGameCustomPlatform(e.target.value)}
                          placeholder="Custom platform..."
                          className="flex-1 min-w-0 px-2.5 py-1.5 bg-[var(--input-bg)] border border-[var(--input-border)] rounded-lg text-xs text-[var(--text-primary)] placeholder-[var(--text-secondary)] focus:border-[var(--accent)]"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            const custom = inputGameCustomPlatform.trim();
                            if (!custom) return;
                            const nextPlatforms = Array.from(new Set([...(media.platforms || []), custom]));
                            await db.media.update(media.id, { platforms: nextPlatforms, selectedPlatform: custom, updatedAt: new Date().toISOString() });
                            setInputGamePlatform(custom);
                            setInputGameCustomPlatform('');
                            if (onUpdated) onUpdated();
                            if (onUpdate) {
                              const refreshed = await getMediaById(media.id);
                              if (refreshed) onUpdate(refreshed);
                            }
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] text-xs font-semibold border border-[var(--border-light)] cursor-pointer"
                        >
                          Set
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Hours Played Controls */}
                  <div className="space-y-2 pt-2 border-t border-[var(--border-light)]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label htmlFor="detail-game-hours-input" className="text-xs font-semibold text-[var(--text-secondary)]">
                        Hours Played
                      </label>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {[-1, 0.5, 1, 2].map(delta => (
                          <button
                            key={delta}
                            type="button"
                            onClick={() => handleApplyGameProgress({ hoursPlayed: Math.max(0, Math.round((gameHours + delta) * 10) / 10) })}
                            className="px-2.5 py-1 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-light)] text-[11px] font-mono font-semibold cursor-pointer active:scale-95"
                          >
                            {delta > 0 ? `+${delta}h` : `${delta}h`}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        id="detail-game-hours-input"
                        type="number"
                        min="0"
                        step="0.5"
                        value={inputGameHours}
                        onChange={(e) => setInputGameHours(e.target.value)}
                        className="w-28 px-3 py-1.5 bg-[var(--input-bg)] border border-[var(--input-border)] rounded-lg text-xs font-mono text-[var(--text-primary)] focus:border-[var(--accent)]"
                      />
                      <button
                        type="button"
                        onClick={() => handleApplyGameProgress({ hoursPlayed: parseFloat(String(inputGameHours)) || 0 })}
                        className="px-3 py-1.5 rounded-lg bg-[var(--accent)] hover:brightness-110 text-[var(--accent-fg)] text-xs font-bold cursor-pointer"
                      >
                        Save Hours
                      </button>
                      {gameEst > 0 && (
                        <span className="text-[11px] text-[var(--text-secondary)] ml-auto">
                          Estimated: ~{gameEst}h
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Completion Percentage Controls */}
                  <div className="space-y-2 pt-2 border-t border-[var(--border-light)]">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="detail-game-completion-range" className="text-xs font-semibold text-[var(--text-secondary)]">
                        Completion Percentage
                      </label>
                      <button
                        type="button"
                        onClick={() => handleApplyGameProgress({ completionPercent: 100 })}
                        className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 border border-emerald-500/30 text-[11px] font-semibold cursor-pointer"
                      >
                        <Check className="w-3 h-3" aria-hidden="true" />
                        <span>Mark Completed (100%)</span>
                      </button>
                    </div>
                    <div className="flex items-center gap-3">
                      <input
                        id="detail-game-completion-range"
                        type="range"
                        min="0"
                        max="100"
                        step="5"
                        value={Math.min(100, Math.max(0, Number(inputGameCompletion) || 0))}
                        onChange={(e) => setInputGameCompletion(Number(e.target.value))}
                        onMouseUp={() => handleApplyGameProgress({ completionPercent: Number(inputGameCompletion) || 0 })}
                        onTouchEnd={() => handleApplyGameProgress({ completionPercent: Number(inputGameCompletion) || 0 })}
                        onKeyUp={(e) => {
                          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End') {
                            handleApplyGameProgress({ completionPercent: Number(inputGameCompletion) || 0 });
                          }
                        }}
                        className="flex-1 accent-violet-500 cursor-pointer"
                      />
                      <input
                        type="number"
                        aria-label="Completion percentage"
                        min="0"
                        max="100"
                        step="1"
                        value={inputGameCompletion}
                        onChange={(e) => setInputGameCompletion(e.target.value)}
                        className="w-16 px-2 py-1 bg-[var(--input-bg)] border border-[var(--input-border)] rounded-lg text-xs font-mono text-center text-[var(--text-primary)] focus:border-[var(--accent)]"
                      />
                      <button
                        type="button"
                        onClick={() => handleApplyGameProgress({ completionPercent: parseFloat(String(inputGameCompletion)) || 0 })}
                        className="px-2.5 py-1 rounded-lg bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-light)] text-xs font-semibold cursor-pointer"
                      >
                        Apply
                      </button>
                    </div>
                  </div>
                </div>

                {/* Game Details Grid */}
                {(devs || pubs || media.releaseDate || media.gameFranchiseName || media.gameCollectionName || (media.platforms && media.platforms.length > 0)) && (
                  <div className="p-4 bg-[var(--bg-primary)] rounded-xl border border-[var(--border-light)] space-y-3 text-xs">
                    <h4 className="font-bold text-[var(--text-primary)] text-xs uppercase tracking-wider">Game Details</h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {devs && (
                        <div>
                          <div className="text-[10px] uppercase tracking-wider text-[var(--text-secondary)]">Developer</div>
                          <div className="text-[var(--text-primary)] font-medium mt-0.5">{devs}</div>
                        </div>
                      )}
                      {pubs && (
                        <div>
                          <div className="text-[10px] uppercase tracking-wider text-[var(--text-secondary)]">Publisher</div>
                          <div className="text-[var(--text-primary)] font-medium mt-0.5">{pubs}</div>
                        </div>
                      )}
                      {media.releaseDate && (
                        <div>
                          <div className="text-[10px] uppercase tracking-wider text-[var(--text-secondary)]">Release Date</div>
                          <div className="text-[var(--text-primary)] font-medium mt-0.5">{media.releaseDate}</div>
                        </div>
                      )}
                      {(media.gameFranchiseName || media.gameCollectionName) && (
                        <div>
                          <div className="text-[10px] uppercase tracking-wider text-[var(--text-secondary)]">Franchise / Series</div>
                          <div className="text-[var(--text-primary)] font-medium mt-0.5">
                            {media.gameFranchiseName || media.gameCollectionName}
                          </div>
                        </div>
                      )}
                    </div>
                    {media.platforms && media.platforms.length > 0 && (
                      <div className="space-y-1.5 pt-2 border-t border-[var(--border-light)]">
                        <div className="text-[10px] uppercase tracking-wider text-[var(--text-secondary)]">Available Platforms</div>
                        <div className="flex flex-wrap gap-1.5">
                          {media.platforms.map(plat => {
                            const isSelected = inputGamePlatform === plat;
                            return (
                              <button
                                key={plat}
                                type="button"
                                aria-pressed={isSelected}
                                onClick={() => {
                                  setInputGamePlatform(plat);
                                  handleApplyGameProgress({ selectedPlatform: plat });
                                }}
                                className={`px-2 py-0.5 rounded-md text-[11px] font-medium border transition-colors cursor-pointer ${
                                  isSelected
                                    ? 'bg-violet-500/20 text-violet-400 border-violet-500/40'
                                    : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border-[var(--border-light)]'
                                }`}
                              >
                                {plat}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Rich IGDB Game Details: 3-tier playtime, DLC checklist, remakes/remasters, stores, trailers, ratings split, gallery & similar games */}
                <GameRichDetailsSection
                  media={media}
                  onUpdated={onUpdated}
                  onUpdate={onUpdate}
                  onNotice={setSyncNotice}
                />
              </div>
            );
          })()}

          {/* BOOK READING PROGRESS TRACKING */}
          {isBook && (
            <div className="space-y-4 pt-2 border-t border-[var(--border-light)]">
              <div className="p-4 bg-[var(--accent-bg)] rounded-xl border border-[var(--accent)]/30 space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    {bookProgressMode === 'time' ? (
                      <Headphones className="w-4 h-4 text-[var(--accent-text)]" />
                    ) : (
                      <BookOpen className="w-4 h-4 text-[var(--accent-text)]" />
                    )}
                    <h3 className="text-sm font-bold text-[var(--text-primary)]">
                      {bookProgressMode === 'time' ? 'Listening Progress' : 'Reading Progress'}
                    </h3>
                    {media.narrator && (
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--bg-tertiary)] border border-[var(--border-light)] text-[var(--text-secondary)] font-medium flex items-center gap-1">
                        <Volume2 className="w-3 h-3 text-[var(--accent-text)]" />
                        {media.narrator}
                      </span>
                    )}
                  </div>

                  {/* Mode Selector Toggle: Pages vs Chapters vs Listening Time */}
                  <div className="flex items-center bg-[var(--bg-primary)] p-0.5 rounded-lg border border-[var(--border-light)] text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setBookProgressMode('pages');
                        handleApplyBookProgress({ progressMode: 'pages' });
                      }}
                      className={`px-2.5 py-1 rounded-md font-semibold transition-all ${
                        bookProgressMode === 'pages'
                          ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      Pages
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setBookProgressMode('chapters');
                        handleApplyBookProgress({ progressMode: 'chapters' });
                      }}
                      className={`px-2.5 py-1 rounded-md font-semibold transition-all ${
                        bookProgressMode === 'chapters'
                          ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      Chapters
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setBookProgressMode('time');
                        handleApplyBookProgress({ progressMode: 'time' });
                      }}
                      className={`px-2.5 py-1 rounded-md font-semibold transition-all flex items-center gap-1 ${
                        bookProgressMode === 'time'
                          ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <Headphones className="w-3 h-3" />
                      <span>Time</span>
                    </button>
                  </div>
                </div>

                {/* Progress Stats & Bar */}
                {bookProgressMode === 'time' ? (
                  <>
                    <div className="flex items-center justify-between text-xs text-[var(--text-secondary)] font-mono flex-wrap gap-2">
                      <span>
                        {(Number(media.totalDurationSeconds) || 0) > 0
                          ? `${formatAudioProgress(media.currentDurationSeconds || 0, media.totalDurationSeconds || 0)} (${Math.min(100, Math.round(((media.currentDurationSeconds || 0) / (media.totalDurationSeconds || 1)) * 100))}%)`
                          : `${formatAudioDuration(media.currentDurationSeconds || 0)} listened (Total runtime not set)`}
                      </span>
                      {media.audioPreviewUrl && (
                        <button
                          type="button"
                          onClick={handleToggleSamplePlayback}
                          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                            isPlayingSample
                              ? 'bg-amber-500/20 text-amber-300 border-amber-500/40 animate-pulse'
                              : 'bg-[var(--bg-primary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border-[var(--border-light)]'
                          }`}
                          title="Listen to 30s sample preview"
                        >
                          {isPlayingSample ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3 fill-current" />}
                          <span>{isPlayingSample ? 'Playing Sample...' : 'Sample Audio'}</span>
                        </button>
                      )}
                    </div>

                    {(Number(media.totalDurationSeconds) || 0) > 0 ? (
                      <div className="w-full h-2 bg-[var(--bg-tertiary)] rounded-full overflow-hidden">
                        <div
                          className={`h-full transition-all duration-300 rounded-full ${
                            (media.currentDurationSeconds || 0) >= (media.totalDurationSeconds || 0)
                              ? 'bg-emerald-500'
                              : 'bg-gradient-to-r from-[var(--accent)] to-[#30d158]'
                          }`}
                          style={{ width: `${Math.min(100, Math.round(((media.currentDurationSeconds || 0) / (media.totalDurationSeconds || 1)) * 100))}%` }}
                        />
                      </div>
                    ) : null}

                    {/* Listening Position and Total Inputs */}
                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      <div className="flex items-center gap-2 bg-[var(--bg-primary)] px-3 py-1.5 rounded-lg border border-[var(--border-light)]">
                        <span className="text-xs text-[var(--text-secondary)] font-medium">Position:</span>
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            min="0"
                            value={inputAudioHours}
                            onChange={(e) => setInputAudioHours(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                const curSec = hoursMinutesToSeconds(Number(inputAudioHours) || 0, Number(inputAudioMinutes) || 0);
                                const totSec = hoursMinutesToSeconds(Number(inputAudioTotalHours) || 0, Number(inputAudioTotalMinutes) || 0);
                                handleApplyBookProgress({
                                  currentDurationSeconds: curSec,
                                  totalDurationSeconds: totSec || undefined,
                                  progressMode: 'time'
                                });
                              }
                            }}
                            className="w-12 bg-[var(--card-bg)] px-1.5 py-1 rounded text-xs text-center font-bold text-[var(--accent-text)] border border-[var(--border-light)] focus:border-[var(--accent)]"
                            placeholder="0"
                          />
                          <span className="text-xs text-[var(--text-secondary)] font-medium">h</span>
                          <input
                            type="number"
                            min="0"
                            max="59"
                            value={inputAudioMinutes}
                            onChange={(e) => setInputAudioMinutes(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                const curSec = hoursMinutesToSeconds(Number(inputAudioHours) || 0, Number(inputAudioMinutes) || 0);
                                const totSec = hoursMinutesToSeconds(Number(inputAudioTotalHours) || 0, Number(inputAudioTotalMinutes) || 0);
                                handleApplyBookProgress({
                                  currentDurationSeconds: curSec,
                                  totalDurationSeconds: totSec || undefined,
                                  progressMode: 'time'
                                });
                              }
                            }}
                            className="w-12 bg-[var(--card-bg)] px-1.5 py-1 rounded text-xs text-center font-bold text-[var(--accent-text)] border border-[var(--border-light)] focus:border-[var(--accent)]"
                            placeholder="0"
                          />
                          <span className="text-xs text-[var(--text-secondary)] font-medium">m</span>
                        </div>
                        <span className="text-xs text-[var(--text-secondary)] font-mono">/</span>
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            min="0"
                            value={inputAudioTotalHours}
                            onChange={(e) => setInputAudioTotalHours(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                const curSec = hoursMinutesToSeconds(Number(inputAudioHours) || 0, Number(inputAudioMinutes) || 0);
                                const totSec = hoursMinutesToSeconds(Number(inputAudioTotalHours) || 0, Number(inputAudioTotalMinutes) || 0);
                                handleApplyBookProgress({
                                  currentDurationSeconds: curSec,
                                  totalDurationSeconds: totSec || undefined,
                                  progressMode: 'time'
                                });
                              }
                            }}
                            className="w-12 bg-[var(--card-bg)] px-1.5 py-1 rounded text-xs text-center font-semibold text-[var(--text-primary)] border border-[var(--border-light)] focus:border-[var(--accent)]"
                            placeholder="Total"
                            title="Total Hours"
                          />
                          <span className="text-xs text-[var(--text-secondary)] font-medium">h</span>
                          <input
                            type="number"
                            min="0"
                            max="59"
                            value={inputAudioTotalMinutes}
                            onChange={(e) => setInputAudioTotalMinutes(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                const curSec = hoursMinutesToSeconds(Number(inputAudioHours) || 0, Number(inputAudioMinutes) || 0);
                                const totSec = hoursMinutesToSeconds(Number(inputAudioTotalHours) || 0, Number(inputAudioTotalMinutes) || 0);
                                handleApplyBookProgress({
                                  currentDurationSeconds: curSec,
                                  totalDurationSeconds: totSec || undefined,
                                  progressMode: 'time'
                                });
                              }
                            }}
                            className="w-12 bg-[var(--card-bg)] px-1.5 py-1 rounded text-xs text-center font-semibold text-[var(--text-primary)] border border-[var(--border-light)] focus:border-[var(--accent)]"
                            placeholder="Total"
                            title="Total Minutes"
                          />
                          <span className="text-xs text-[var(--text-secondary)] font-medium">m</span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          const curSec = hoursMinutesToSeconds(Number(inputAudioHours) || 0, Number(inputAudioMinutes) || 0);
                          const totSec = hoursMinutesToSeconds(Number(inputAudioTotalHours) || 0, Number(inputAudioTotalMinutes) || 0);
                          handleApplyBookProgress({
                            currentDurationSeconds: curSec,
                            totalDurationSeconds: totSec || undefined,
                            progressMode: 'time'
                          });
                        }}
                        className="px-3 py-2 rounded-lg bg-[var(--accent)] hover:brightness-110 text-[var(--accent-fg)] text-xs font-bold transition-all shadow-md shadow-[var(--accent)]/25 active:scale-95"
                      >
                        Set Time
                      </button>

                      <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() => handleQuickAudioIncrement(15 * 60)}
                          className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs font-semibold border border-[var(--border-light)] transition-all active:scale-95"
                          title="Listen 15 minutes more"
                        >
                          +15m
                        </button>
                        <button
                          type="button"
                          onClick={() => handleQuickAudioIncrement(30 * 60)}
                          className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs font-semibold border border-[var(--border-light)] transition-all active:scale-95"
                          title="Listen 30 minutes more"
                        >
                          +30m
                        </button>
                        <button
                          type="button"
                          onClick={() => handleQuickAudioIncrement(60 * 60)}
                          className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs font-semibold border border-[var(--border-light)] transition-all active:scale-95"
                          title="Listen 1 hour more"
                        >
                          +1h
                        </button>
                        {(Number(media.totalDurationSeconds) > 0 || Number(inputAudioTotalHours) > 0 || Number(inputAudioTotalMinutes) > 0) && (
                          <button
                            type="button"
                            onClick={handleFinishBook}
                            className="px-3 py-1.5 rounded-lg bg-[var(--badge-emerald-bg)] hover:bg-emerald-600 text-[var(--badge-emerald-text)] hover:text-white text-xs font-semibold border border-[var(--badge-emerald-border)] transition-all active:scale-95"
                            title="Mark audiobook as finished"
                          >
                            Finished Audiobook
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Companion Print Pages Notice if duration is unset */}
                    {Number(media.totalPages) > 0 && !(Number(media.totalDurationSeconds) > 0) && (
                      <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)] bg-[var(--bg-primary)] px-3 py-2 rounded-lg border border-[var(--border-light)] mt-1">
                        <BookOpen className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" />
                        <span>
                          Companion edition has <strong>{media.totalPages} pages</strong>. You can enter total listening hours &amp; minutes above if you know the audio length, or switch to <strong>Pages</strong> mode to track reading.
                        </span>
                      </div>
                    )}
                  </>
                ) : bookProgressMode === 'chapters' ? (
                  <>
                    <div className="flex items-center justify-between text-xs text-[var(--text-secondary)] font-mono">
                      <span>
                        {(Number(media.totalChapters) || 0) > 0
                          ? `Chapter ${media.currentChapter || 0} of ${media.totalChapters} (${Math.min(100, Math.round(((media.currentChapter || 0) / (media.totalChapters || 1)) * 100))}%)`
                          : `${media.currentChapter || 0} chapters read (Total chapters not set)`}
                      </span>
                    </div>
                    {(Number(media.totalChapters) || 0) > 0 ? (
                      <div className="w-full h-2 bg-[var(--bg-tertiary)] rounded-full overflow-hidden">
                        <div
                          className={`h-full transition-all duration-300 rounded-full ${
                            (media.currentChapter || 0) >= (media.totalChapters || 0)
                              ? 'bg-emerald-500'
                              : 'bg-gradient-to-r from-[var(--accent)] to-[#30d158]'
                          }`}
                          style={{ width: `${Math.min(100, Math.round(((media.currentChapter || 0) / (media.totalChapters || 1)) * 100))}%` }}
                        />
                      </div>
                    ) : null}

                    {/* Chapter input and Quick increments */}
                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      <div className="flex items-center gap-1.5 bg-[var(--bg-primary)] px-3 py-1.5 rounded-lg border border-[var(--border-light)]">
                        <span className="text-xs text-[var(--text-secondary)] font-medium">Chapter:</span>
                        <input
                          type="number"
                          min="0"
                          value={inputBookChapter}
                          onChange={(e) => setInputBookChapter(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              handleApplyBookProgress({
                                currentChapter: Math.max(0, parseInt(String(inputBookChapter), 10) || 0),
                                totalChapters: parseInt(String(inputBookTotalChapters), 10) || undefined,
                                progressMode: 'chapters'
                              });
                            }
                          }}
                          className="w-14 bg-[var(--card-bg)] px-2 py-1 rounded text-xs text-center font-bold text-[var(--accent-text)] border border-[var(--border-light)] focus:border-[var(--accent)]"
                          placeholder="0"
                        />
                        <span className="text-xs text-[var(--text-secondary)] font-mono">/</span>
                        <input
                          type="number"
                          min="0"
                          value={inputBookTotalChapters}
                          onChange={(e) => setInputBookTotalChapters(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              handleApplyBookProgress({
                                currentChapter: Math.max(0, parseInt(String(inputBookChapter), 10) || 0),
                                totalChapters: parseInt(String(inputBookTotalChapters), 10) || undefined,
                                progressMode: 'chapters'
                              });
                            }
                          }}
                          placeholder="Total"
                          title="Total Chapters (editable)"
                          className="w-16 bg-[var(--card-bg)] px-2 py-1 rounded text-xs text-center font-semibold text-[var(--text-primary)] border border-[var(--border-light)] focus:border-[var(--accent)]"
                        />
                      </div>

                      <button
                        type="button"
                        onClick={() => handleApplyBookProgress({
                          currentChapter: Math.max(0, parseInt(String(inputBookChapter), 10) || 0),
                          totalChapters: parseInt(String(inputBookTotalChapters), 10) || undefined,
                          progressMode: 'chapters'
                        })}
                        className="px-3 py-2 rounded-lg bg-[var(--accent)] hover:brightness-110 text-[var(--accent-fg)] text-xs font-bold transition-all shadow-md shadow-[var(--accent)]/25 active:scale-95"
                      >
                        Set Chapter
                      </button>

                      <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() => handleApplyBookProgress({
                            currentChapter: (media.currentChapter || 0) + 1,
                            progressMode: 'chapters'
                          })}
                          className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs font-semibold border border-[var(--border-light)] transition-all active:scale-95"
                          title="Read 1 more chapter"
                        >
                          +1 Ch
                        </button>
                        <button
                          type="button"
                          onClick={() => handleApplyBookProgress({
                            currentChapter: (media.currentChapter || 0) + 5,
                            progressMode: 'chapters'
                          })}
                          className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs font-semibold border border-[var(--border-light)] transition-all active:scale-95"
                          title="Read 5 more chapters"
                        >
                          +5 Ch
                        </button>
                        {(Number(media.totalChapters) > 0 || Number(media.totalPages) > 0 || Number(inputBookTotalChapters) > 0 || Number(inputBookTotalPages) > 0) && (
                          <button
                            type="button"
                            onClick={handleFinishBook}
                            className="px-3 py-1.5 rounded-lg bg-[var(--badge-emerald-bg)] hover:bg-emerald-600 text-[var(--badge-emerald-text)] hover:text-white text-xs font-semibold border border-[var(--badge-emerald-border)] transition-all active:scale-95"
                            title="Mark entire book as finished (completes both chapters and pages)"
                          >
                            Finished Book
                          </button>
                        )}
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex items-center justify-between text-xs text-[var(--text-secondary)] font-mono">
                      <span>
                        {(Number(media.totalPages) || 0) > 0
                          ? `Page ${media.currentPage || 0} of ${media.totalPages} (${Math.min(100, Math.round(((media.currentPage || 0) / (media.totalPages || 1)) * 100))}%)`
                          : `${media.currentPage || 0} pages read (Total pages not set)`}
                      </span>
                    </div>

                    {/* Progress Bar */}
                    {(Number(media.totalPages) || 0) > 0 ? (
                      <div className="w-full h-2 bg-[var(--bg-tertiary)] rounded-full overflow-hidden">
                        <div
                          className={`h-full transition-all duration-300 rounded-full ${
                            (media.currentPage || 0) >= (media.totalPages || 0)
                              ? 'bg-emerald-500'
                              : 'bg-gradient-to-r from-[var(--accent)] to-[#30d158]'
                          }`}
                          style={{ width: `${Math.min(100, Math.round(((media.currentPage || 0) / (media.totalPages || 1)) * 100))}%` }}
                        />
                      </div>
                    ) : null}

                    {/* Page input and Quick increments */}
                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      <div className="flex items-center gap-1.5 bg-[var(--bg-primary)] px-3 py-1.5 rounded-lg border border-[var(--border-light)]">
                        <span className="text-xs text-[var(--text-secondary)] font-medium">Page:</span>
                        <input
                          type="number"
                          min="0"
                          value={inputBookPage}
                          onChange={(e) => setInputBookPage(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              handleApplyBookProgress({
                                currentPage: Math.max(0, parseInt(String(inputBookPage), 10) || 0),
                                totalPages: parseInt(String(inputBookTotalPages), 10) || undefined,
                                progressMode: 'pages'
                              });
                            }
                          }}
                          className="w-16 bg-[var(--card-bg)] px-2 py-1 rounded text-xs text-center font-bold text-[var(--accent-text)] border border-[var(--border-light)] focus:border-[var(--accent)]"
                          placeholder="0"
                        />
                        <span className="text-xs text-[var(--text-secondary)] font-mono">/</span>
                        <input
                          type="number"
                          min="0"
                          value={inputBookTotalPages}
                          onChange={(e) => setInputBookTotalPages(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              handleApplyBookProgress({
                                currentPage: Math.max(0, parseInt(String(inputBookPage), 10) || 0),
                                totalPages: parseInt(String(inputBookTotalPages), 10) || undefined,
                                progressMode: 'pages'
                              });
                            }
                          }}
                          placeholder="Total"
                          title="Total Pages (editable - adjust for your book edition)"
                          className="w-16 bg-[var(--card-bg)] px-2 py-1 rounded text-xs text-center font-semibold text-[var(--text-primary)] border border-[var(--border-light)] focus:border-[var(--accent)]"
                        />
                      </div>

                      <button
                        type="button"
                        onClick={() => handleApplyBookProgress({
                          currentPage: Math.max(0, parseInt(String(inputBookPage), 10) || 0),
                          totalPages: parseInt(String(inputBookTotalPages), 10) || undefined,
                          progressMode: 'pages'
                        })}
                        className="px-3 py-2 rounded-lg bg-[var(--accent)] hover:brightness-110 text-[var(--accent-fg)] text-xs font-bold transition-all shadow-md shadow-[var(--accent)]/25 active:scale-95"
                      >
                        Set Page
                      </button>

                      <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() => handleApplyBookProgress({
                            currentPage: (media.currentPage || 0) + 10,
                            progressMode: 'pages'
                          })}
                          className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs font-semibold border border-[var(--border-light)] transition-all active:scale-95"
                          title="Read 10 more pages"
                        >
                          +10 p
                        </button>
                        <button
                          type="button"
                          onClick={() => handleApplyBookProgress({
                            currentPage: (media.currentPage || 0) + 25,
                            progressMode: 'pages'
                          })}
                          className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs font-semibold border border-[var(--border-light)] transition-all active:scale-95"
                          title="Read 25 more pages"
                        >
                          +25 p
                        </button>
                        <button
                          type="button"
                          onClick={() => handleApplyBookProgress({
                            currentPage: (media.currentPage || 0) + 50,
                            progressMode: 'pages'
                          })}
                          className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs font-semibold border border-[var(--border-light)] transition-all active:scale-95"
                          title="Read 50 more pages"
                        >
                          +50 p
                        </button>
                        {(Number(media.totalPages) > 0 || Number(media.totalChapters) > 0 || Number(inputBookTotalPages) > 0 || Number(inputBookTotalChapters) > 0) && (
                          <button
                            type="button"
                            onClick={handleFinishBook}
                            className="px-3 py-1.5 rounded-lg bg-[var(--badge-emerald-bg)] hover:bg-emerald-600 text-[var(--badge-emerald-text)] hover:text-white text-xs font-semibold border border-[var(--badge-emerald-border)] transition-all active:scale-95"
                            title="Mark entire book as finished (completes both pages and chapters)"
                          >
                            Finished Book
                          </button>
                        )}
                      </div>
                    </div>
                  </>
                )}

                {/* Percentage Progress Stepper / Direct Input (Issue #26) */}
                <div className="flex flex-wrap items-center gap-3 pt-3 border-t border-[var(--border-light)]/40 mt-1">
                  <div className="flex items-center gap-1.5 bg-[var(--bg-primary)] px-3 py-1.5 rounded-lg border border-[var(--border-light)]">
                    <Percent className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                    <span className="text-xs text-[var(--text-secondary)] font-medium">Percent:</span>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      value={inputPercentage !== '' ? inputPercentage : (bookCurrentTotal > 0 ? currentPercentage : '')}
                      onChange={(e) => setInputPercentage(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          const val = parseFloat(inputPercentage !== '' ? inputPercentage : String(currentPercentage));
                          if (!isNaN(val)) handleApplyPercentage(val);
                        }
                      }}
                      placeholder={bookCurrentTotal > 0 ? String(currentPercentage) : '0'}
                      className="w-14 bg-[var(--card-bg)] px-2 py-1 rounded text-xs text-center font-bold text-[var(--accent-text)] border border-[var(--border-light)] focus:border-[var(--accent)]"
                    />
                    <span className="text-xs text-[var(--text-secondary)] font-mono">%</span>
                  </div>

                  <button
                    type="button"
                    disabled={bookCurrentTotal <= 0}
                    onClick={() => {
                      const val = parseFloat(inputPercentage !== '' ? inputPercentage : String(currentPercentage));
                      if (!isNaN(val)) handleApplyPercentage(val);
                    }}
                    className="px-3 py-2 rounded-lg bg-[var(--accent)] hover:brightness-110 text-[var(--accent-fg)] text-xs font-bold transition-all shadow-md shadow-[var(--accent)]/25 active:scale-95 disabled:opacity-50 cursor-pointer"
                    title={bookCurrentTotal <= 0 ? "Set total pages or chapters first" : "Set percentage progress"}
                  >
                    Set %
                  </button>

                  {/* Quick percentage chips */}
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {[25, 50, 75, 100].map(pct => (
                      <button
                        key={pct}
                        type="button"
                        disabled={bookCurrentTotal <= 0}
                        onClick={() => {
                          setInputPercentage(String(pct));
                          handleApplyPercentage(pct);
                        }}
                        className={`px-2 py-1 rounded-md text-xs font-semibold border transition-all active:scale-95 disabled:opacity-50 cursor-pointer ${
                          currentPercentage === pct && bookCurrentTotal > 0
                            ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--accent)]'
                            : 'bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border-[var(--border-light)]'
                        }`}
                        title={`Jump to ${pct}%`}
                      >
                        {pct}%
                      </button>
                    ))}
                  </div>
                  {bookCurrentTotal <= 0 && (
                    <span className="text-[11px] text-amber-400">
                      Set total {bookProgressMode === 'chapters' ? 'chapters' : 'pages'} above to enable percentage tracking.
                    </span>
                  )}
                </div>
              </div>

              {/* Book Metadata details */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                {media.author && (
                  <div className="p-3 bg-[var(--bg-primary)] rounded-xl border border-[var(--border-light)]">
                    <span className="text-[var(--text-secondary)] block mb-0.5">Author(s)</span>
                    <span className="text-[var(--text-primary)] font-medium">{media.author}</span>
                  </div>
                )}
                {media.publisher && (
                  <div className="p-3 bg-[var(--bg-primary)] rounded-xl border border-[var(--border-light)]">
                    <span className="text-[var(--text-secondary)] block mb-0.5">Publisher</span>
                    <span className="text-[var(--text-primary)] font-medium">{media.publisher}</span>
                  </div>
                )}
                {media.isbn && (
                  <div className="p-3 bg-[var(--bg-primary)] rounded-xl border border-[var(--border-light)]">
                    <span className="text-[var(--text-secondary)] block mb-0.5">ISBN</span>
                    <span className="text-[var(--text-primary)] font-mono">{media.isbn}</span>
                  </div>
                )}
                {media.bookFormat && (
                  <div className="p-3 bg-[var(--bg-primary)] rounded-xl border border-[var(--border-light)]">
                    <span className="text-[var(--text-secondary)] block mb-0.5">Format</span>
                    <span className="text-[var(--text-primary)] capitalize">{media.bookFormat}</span>
                  </div>
                )}
              </div>

              {/* Edition Switching Action (Issue #25) */}
              <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
                <div className="flex items-center gap-2 flex-wrap">
                  {(media.workId || media.source === 'openlibrary' || media.isbn || isBook) && (
                    <button
                      type="button"
                      onClick={handleOpenEditionSelector}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--accent)]/15 hover:bg-[var(--accent)] text-[var(--accent-text)] hover:text-[var(--accent-fg)] border border-[var(--accent)]/30 text-xs font-semibold transition-all active:scale-95 cursor-pointer shadow-xs"
                      title="Browse alternative editions (paperback, hardcover, ebook) and adjust pages while keeping progress"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      <span>Change Edition</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Edition Selector Modal with ISBN Search & Direct Lookup (Issue #25) */}
              <ModalDialog
                isOpen={showEditionSelector}
                onClose={() => setShowEditionSelector(false)}
                labelledBy={editionTitleId}
                backdropClassName="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs animate-fadeIn"
                panelClassName="relative w-full max-w-lg bg-[var(--card-bg)] border border-[var(--border-light)] rounded-2xl shadow-2xl p-4 flex flex-col max-h-[80vh]"
              >
                    <div className="flex items-center justify-between pb-3 border-b border-[var(--border-light)]">
                      <div className="flex items-center gap-2">
                        <BookOpen className="w-4 h-4 text-[var(--accent-text)]" aria-hidden="true" />
                        <h4 id={editionTitleId} className="font-bold text-sm text-[var(--text-primary)]">Select Book Edition</h4>
                      </div>
                      <IconButton
                        label="Close book edition selector"
                        onClick={() => setShowEditionSelector(false)}
                        className="p-1 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)] cursor-pointer"
                      >
                        <X className="w-4 h-4" aria-hidden="true" />
                      </IconButton>
                    </div>

                    <p className="text-xs text-[var(--text-secondary)] py-1.5">
                      Switching editions updates your total page count and cover while automatically preserving your reading progress percentage.
                    </p>

                    {/* ISBN Search & Direct Lookup Bar */}
                    <div className="space-y-1.5 my-2">
                      <div className="flex items-center gap-2">
                        <div className="relative flex-1">
                          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-secondary)]" />
                          <input
                            type="text"
                            aria-label="Filter editions or lookup ISBN"
                            value={editionSearchQuery}
                            onChange={(e) => {
                              setEditionSearchQuery(e.target.value);
                              setIsbnLookupMessage(null);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleIsbnLookup();
                              }
                            }}
                            placeholder="Filter editions or lookup ISBN (e.g. 9780441172719)..."
                            className="w-full pl-8 pr-7 py-1.5 text-xs bg-[var(--bg-primary)] border border-[var(--input-border)] rounded-lg text-[var(--text-primary)] placeholder-[var(--text-secondary)] focus:border-[var(--accent)]"
                          />
                          {editionSearchQuery && (
                            <IconButton
                              label="Clear edition search"
                              onClick={() => {
                                setEditionSearchQuery('');
                                setIsbnLookupMessage(null);
                              }}
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs cursor-pointer"
                            >
                              ✕
                            </IconButton>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={handleIsbnLookup}
                          disabled={isLookingUpIsbn || !editionSearchQuery.trim()}
                          className="px-3 py-1.5 rounded-lg bg-[var(--accent)] hover:brightness-110 text-[var(--accent-fg)] text-xs font-semibold shrink-0 disabled:opacity-40 transition-all flex items-center gap-1 cursor-pointer shadow-xs"
                          title="Directly fetch edition by ISBN (10 or 13 digits) or Open Library edition ID"
                        >
                          {isLookingUpIsbn ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                          <span>Lookup ISBN</span>
                        </button>
                      </div>

                      {isbnLookupMessage && (
                        <p className={`text-[11px] flex items-center gap-1 ${
                          isbnLookupMessage.type === 'success' ? 'text-emerald-400' : 'text-amber-400'
                        }`}>
                          <span>{isbnLookupMessage.type === 'success' ? '✓' : '⚠'}</span>
                          <span>{isbnLookupMessage.text}</span>
                        </p>
                      )}
                    </div>

                    <div className="flex-1 overflow-y-auto space-y-2 py-1 pr-1">
                      {isLoadingEditions && (
                        <div className="flex flex-col items-center justify-center py-10 gap-2 text-xs text-[var(--text-secondary)]">
                          <RefreshCw className="w-5 h-5 animate-spin text-[var(--accent-text)]" />
                          <span>Loading available editions from Open Library...</span>
                        </div>
                      )}

                      {!isLoadingEditions && filteredAvailableEditions.length === 0 && (
                        <div className="text-center py-8 text-xs text-[var(--text-secondary)] space-y-1">
                          <p>{editionSearchQuery ? 'No editions match your search filter.' : 'No other editions found for this book work.'}</p>
                          {editionSearchQuery && (
                            <p className="text-[11px] text-[var(--text-tertiary)]">
                              Tip: Click "Lookup ISBN" above to fetch this specific edition directly from Open Library or Google Books.
                            </p>
                          )}
                        </div>
                      )}

                      {!isLoadingEditions && filteredAvailableEditions.map(ed => (
                        <div
                          key={ed.id}
                          className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-light)] hover:border-[var(--accent)] transition-all"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-9 aspect-[2/3] rounded bg-[var(--bg-tertiary)] overflow-hidden shrink-0 border border-[var(--border-light)]">
                              {ed.coverUrl ? (
                                <img src={ed.coverUrl} alt={ed.title} className="w-full h-full object-cover" />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center text-[var(--text-tertiary)]">
                                  {ed.physicalFormat === 'Audiobook' ? <Headphones className="w-4 h-4" /> : <BookOpen className="w-4 h-4" />}
                                </div>
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-bold text-xs text-[var(--text-primary)] truncate max-w-xs">{ed.title}</span>
                                <span className="text-[10px] px-1.5 py-0.2 rounded font-semibold bg-[var(--accent)]/15 text-[var(--accent-text)] capitalize flex items-center gap-1">
                                  {ed.physicalFormat === 'Audiobook' && <Headphones className="w-3 h-3" />}
                                  {ed.physicalFormat || 'Edition'}
                                </span>
                              </div>
                              <div className="text-[11px] text-[var(--text-secondary)] flex items-center gap-2 flex-wrap mt-0.5 font-mono">
                                {ed.totalDurationSeconds ? (
                                  <span>{formatAudioDuration(ed.totalDurationSeconds)}</span>
                                ) : ed.totalPages ? (
                                  <span>{ed.totalPages} pages</span>
                                ) : (
                                  <span>Length unlisted</span>
                                )}
                                {ed.narrator ? <span>• Narrated by {ed.narrator}</span> : null}
                                {ed.publishers?.[0] ? <span>• {ed.publishers[0]}</span> : null}
                                {ed.year ? <span>({ed.year})</span> : null}
                                {ed.isbn ? <span>ISBN: {ed.isbn}</span> : null}
                              </div>
                            </div>
                          </div>

                          <button
                            type="button"
                            disabled={isChangingEdition}
                            onClick={() => handleSelectEdition(ed)}
                            className="px-3 py-1.5 rounded-lg bg-[var(--accent)] hover:brightness-110 text-[var(--accent-fg)] text-xs font-semibold shrink-0 transition-all active:scale-95 disabled:opacity-50 cursor-pointer shadow-xs"
                          >
                            {isChangingEdition ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : 'Switch'}
                          </button>
                        </div>
                      ))}
                    </div>
              </ModalDialog>
            </div>
          )}

          {/* TV SERIES SPECIFIC TRACKING */}
          {isTv && (
            <div className="space-y-6 pt-2 border-t border-[var(--border-light)]">
              
              {/* 1. PRECISE SEASON & EPISODE INSERTION TOOL */}
              <div className="p-4 bg-[var(--accent-bg)] rounded-xl border border-[var(--accent)]/30 space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <Eye className="w-4 h-4 text-[var(--accent-text)]" />
                    <h3 className="text-sm font-bold text-[var(--text-primary)]">Precise Progress Setter</h3>
                  </div>
                  <span className="text-xs text-[var(--text-secondary)] font-mono">
                    Currently at: {media.currentSeason ? `S${media.currentSeason}` : 'S1'} {media.currentEpisode ? `E${media.currentEpisode}` : 'E0'}
                  </span>
                </div>

                <p className="text-xs text-[var(--text-secondary)]">
                  Quickly set the exact season and episode you have reached:
                </p>

                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-2 bg-[var(--bg-primary)] px-3 py-1.5 rounded-lg border border-[var(--border-light)]">
                    <label htmlFor="exact-season-input" className="text-xs text-[var(--text-secondary)] font-medium">Season:</label>
                    <input
                      id="exact-season-input"
                      type="number"
                      min="1"
                      max={seasonNumbers[seasonNumbers.length - 1] || 50}
                      value={inputSeason}
                      onChange={(e) => setInputSeason(e.target.value)}
                      className="w-14 bg-[var(--card-bg)] px-2 py-1 rounded text-xs text-center font-bold text-[var(--accent-text)] border border-[var(--input-border)] focus:border-[var(--accent)]"
                    />
                  </div>

                  <div className="flex items-center gap-2 bg-[var(--bg-primary)] px-3 py-1.5 rounded-lg border border-[var(--border-light)]">
                    <label htmlFor="exact-episode-input" className="text-xs text-[var(--text-secondary)] font-medium">Episode:</label>
                    <input
                      id="exact-episode-input"
                      type="number"
                      min="0"
                      max="200"
                      value={inputEpisode}
                      onChange={(e) => setInputEpisode(e.target.value)}
                      className="w-14 bg-[var(--card-bg)] px-2 py-1 rounded text-xs text-center font-bold text-[var(--accent-text)] border border-[var(--input-border)] focus:border-[var(--accent)]"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => handleApplyExactProgress(true)}
                    className="px-3.5 py-2 rounded-lg bg-[var(--accent)] hover:brightness-110 text-[var(--accent-fg)] text-xs font-bold transition-all shadow-md shadow-[var(--accent)]/25 active:scale-95"
                  >
                    Set & Mark Watched
                  </button>

                  <button
                    type="button"
                    onClick={() => handleApplyExactProgress(false)}
                    className="px-3 py-2 rounded-lg bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs font-medium border border-[var(--border-light)] transition-all"
                    title="Update current pointer without altering episode checkboxes"
                  >
                    Set Pointer Only
                  </button>
                </div>
              </div>

              {/* 2. NEXT UP TO WATCH HIGHLIGHT OR CAUGHT UP BANNER */}
              {nextUpEpisode ? (
                <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-[var(--accent-bg)] border border-[var(--accent)]/30 text-xs">
                  <div className="flex items-center gap-2.5">
                    <PlayCircle className="w-5 h-5 text-[var(--accent-text)] shrink-0" />
                    <div>
                      <span className="font-semibold text-[var(--accent-text)]">Up Next: </span>
                      <span className="text-[var(--text-primary)] font-bold">
                        S{nextUpEpisode.seasonNumber}E{nextUpEpisode.episodeNumber}
                      </span>
                      <span className="text-[var(--text-secondary)] font-medium ml-1">
                        — "{nextUpEpisode.title}"
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleToggleEpisode(nextUpEpisode)}
                    className="px-3 py-1.5 rounded-lg bg-[var(--accent)] hover:brightness-110 text-[var(--accent-fg)] font-bold text-xs shrink-0 transition-all shadow-sm"
                  >
                    Mark Watched
                  </button>
                </div>
              ) : status === 'caught_up' ? (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-[var(--badge-sky-bg)] border border-[var(--badge-sky-border)] text-xs">
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 className="w-5 h-5 text-[var(--badge-sky-text)] shrink-0" />
                    <div>
                      <span className="font-bold text-[var(--badge-sky-text)]">All Caught Up! </span>
                      <span className="text-[var(--text-secondary)] font-medium ml-1">
                        {(() => {
                          const unairedEps = episodes
                            .filter(e => !episodeAirChecker(e))
                            .sort((a, b) => a.seasonNumber - b.seasonNumber || a.episodeNumber - b.episodeNumber);
                          const nextEp = unairedEps.find(e => e.airDate || e.airstamp) || unairedEps[0];
                          if (!nextEp) {
                            return "You've watched every released episode. Awaiting new episodes or seasons to air!";
                          }
                          const cd = getEpisodeCountdown(nextEp.airDate, nextEp.airstamp, media?.networkTimezone);
                          return (
                            <>
                              Next up: <strong className="text-[var(--text-primary)]">S{nextEp.seasonNumber}E{nextEp.episodeNumber}</strong> dropping on{' '}
                              <strong className="text-[var(--badge-sky-text)]">{formatEpisodeAirDate(nextEp.airDate, nextEp.airstamp, userTz, media?.networkTimezone)}</strong>
                              {cd.label ? ` (${cd.label})` : null}
                            </>
                          );
                        })()}
                      </span>
                    </div>
                  </div>
                </div>
              ) : null}

              {/* 3. SEASON TABS & EPISODE CHECKLIST WITH TITLES */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-3">
                  <h3 className="text-sm font-bold text-[var(--text-primary)]">Episodes & Seasons</h3>
                  <span className="text-xs text-[var(--text-secondary)]">
                    Total: {episodes.length} episodes
                  </span>
                </div>

                {/* Season selector tabs */}
                {seasonNumbers.length > 0 ? (
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-2 mb-3 scrollbar-none">
                    {seasonNumbers.map(sNum => {
                      const bucket = episodesBySeason.get(sNum);
                      const seasonEps = bucket ? bucket.episodes : [];
                      const watched = bucket ? bucket.watchedCount : 0;
                      const isDone = seasonEps.length > 0 && watched === seasonEps.length;
                      const isSelected = activeSeason === sNum;

                      return (
                        <button
                          key={sNum}
                          type="button"
                          onClick={() => setSelectedSeason(sNum)}
                          className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all border ${
                            isSelected
                              ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--accent)] shadow-sm'
                              : 'bg-[var(--card-bg)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border-[var(--border-light)]'
                          }`}
                        >
                          <span>Season {sNum}</span>
                          <span
                            className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                              isDone
                                ? 'bg-[var(--badge-emerald-bg)] text-[var(--badge-emerald-text)]'
                                : isSelected
                                ? 'bg-black/15 text-[var(--accent-fg)]'
                                : 'bg-[var(--bg-tertiary)] text-[var(--text-secondary)]'
                            }`}
                          >
                            {watched}/{seasonEps.length}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="text-xs text-[var(--text-tertiary)] py-3">
                    No episode breakdowns loaded yet. You can click "Edit" to generate seasons and episodes.
                  </div>
                )}

                {/* Selected Season Header Actions */}
                {currentSeasonEpisodes.length > 0 && (() => {
                  const seasonRuntime = calculateSeasonRuntime(episodes, activeSeason, media.runtime);
                  return (
                    <div className="flex items-center justify-between bg-[var(--bg-primary)] px-3.5 py-2 rounded-xl border border-[var(--border-light)] mb-3">
                      <span className="text-xs font-semibold text-[var(--text-primary)]">
                        Season {activeSeason} ({currentSeasonWatchedCount}/{currentSeasonEpisodes.length} watched
                        {seasonRuntime > 0 ? ` • ${formatRuntime(seasonRuntime, runtimeDisplayFormat)}` : ''})
                      </span>

                      <button
                        type="button"
                        onClick={() => handleToggleSeason(activeSeason, !isSeasonFullyWatched)}
                        className={`text-xs px-2.5 py-1 rounded-lg font-medium transition-all ${
                          isSeasonFullyWatched
                            ? 'bg-[var(--bg-tertiary)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] border border-[var(--border-light)]'
                            : 'bg-[var(--badge-emerald-bg)] text-[var(--badge-emerald-text)] hover:bg-emerald-600 hover:text-white border border-[var(--badge-emerald-border)]'
                        }`}
                      >
                        {isSeasonFullyWatched ? 'Mark Season Unwatched' : 'Mark Season Watched'}
                      </button>
                    </div>
                  );
                })()}

                {/* Episode List with Titles & Checkboxes */}
                <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                  {currentSeasonEpisodes.map(ep => {
                    const isWatched = ep.isWatched === 1;
                    const isExpanded = !!expandedEpisodes[ep.id];
                    const isAired = episodeAirChecker(ep);
                    const isUndatedFuture = !ep.airDate && !ep.airstamp && !isAired;

                    return (
                      <div
                        key={ep.id}
                        className={`p-3 rounded-xl border transition-all ${
                          isWatched
                            ? 'bg-[var(--bg-tertiary)]/60 border-[var(--border-light)] opacity-80'
                            : 'bg-[var(--card-bg)] border-[var(--border-light)] hover:border-[var(--accent)]/50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3">
                          <label className="flex items-center gap-3 cursor-pointer flex-1 min-w-0">
                            <input
                              type="checkbox"
                              checked={isWatched}
                              onChange={() => handleToggleEpisode(ep)}
                              className="w-4 h-4 rounded bg-[var(--card-bg)] border-[var(--border-light)] accent-[var(--accent)] cursor-pointer"
                            />
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-xs font-bold font-mono text-[var(--text-secondary)]">
                                  E{String(ep.episodeNumber).padStart(2, '0')}
                                </span>
                                <span className={`text-xs font-semibold truncate ${isWatched ? 'line-through text-[var(--text-secondary)] opacity-60' : 'text-[var(--text-primary)]'}`}>
                                  {ep.title}
                                </span>
                              </div>
                              {(ep.airDate || isUndatedFuture || (ep.runtime && ep.runtime > 0)) && (
                                <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-[var(--text-secondary)]">
                                  {ep.airDate ? (
                                    <span>
                                      {isAired ? 'Aired: ' : 'Drops: '}
                                      {formatEpisodeAirDate(ep.airDate, ep.airstamp, userTz, media?.networkTimezone)}
                                    </span>
                                  ) : isUndatedFuture ? (
                                    <span className="text-[var(--text-secondary)] opacity-75 italic">Air date TBA</span>
                                  ) : null}
                                  {ep.runtime && ep.runtime > 0 ? (
                                    <span className="font-mono text-[var(--text-secondary)]">
                                      {(ep.airDate || isUndatedFuture) ? '• ' : ''}{ep.runtime}m
                                    </span>
                                  ) : null}
                                  {ep.airDate && !isAired && (
                                    <span className="px-1.5 py-0.2 rounded bg-[var(--badge-sky-bg)] text-[var(--badge-sky-text)] font-medium text-[10px] border border-[var(--badge-sky-border)]">
                                      {getEpisodeCountdown(ep.airDate, ep.airstamp, media?.networkTimezone).label}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          </label>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {/* Issue #14: Bulk Episode Strike-Off Button */}
                            <button
                              type="button"
                              onClick={() => handleMarkUpTo(ep)}
                              className="flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium bg-[var(--bg-tertiary)] hover:bg-[var(--accent)] text-[var(--text-secondary)] hover:text-[var(--accent-fg)] border border-[var(--border-light)] hover:border-[var(--accent)] transition-all active:scale-95 group/btn"
                              title={`Strike off / mark all episodes up to S${ep.seasonNumber}E${ep.episodeNumber} as watched`}
                            >
                              <CheckCheck className="w-3.5 h-3.5 text-[var(--accent-text)] group-hover/btn:text-[var(--accent-fg)] transition-colors" />
                              <span className="hidden sm:inline">Up to here</span>
                            </button>

                            {ep.overview && (
                              <button
                                type="button"
                                onClick={() => toggleExpand(ep.id)}
                                className="p-1 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
                                title="Toggle episode synopsis"
                              >
                                {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Expandable episode summary */}
                        {isExpanded && ep.overview && (
                          <div className="mt-2.5 pt-2 border-t border-[var(--border-light)] text-xs text-[var(--text-secondary)] leading-relaxed">
                            {ep.overview}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

              </div>
            </div>
          )}

          {/* User Notes Section */}
          <div className="pt-4 border-t border-[var(--border-light)]">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">My Notes & Thoughts</h3>
              {notesSavedNotice && (
                <span className="text-xs text-emerald-400 font-medium animate-fadeIn">
                  Saved!
                </span>
              )}
            </div>
            <textarea
              aria-label="Personal notes and review"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Add your personal review, where you left off, favorite character, or comments..."
              rows={3}
              className="w-full p-3 bg-[var(--input-bg)] border border-[var(--input-border)] rounded-xl text-xs text-[var(--text-primary)] placeholder-[var(--text-secondary)] focus:border-[var(--input-focus)] leading-relaxed"
            />
            <div className="flex justify-end mt-2">
              <button
                type="button"
                onClick={handleSaveNotes}
                disabled={isSavingNotes}
                className="px-3.5 py-1.5 rounded-lg bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] text-xs font-medium border border-[var(--border-light)] transition-all"
              >
                {isSavingNotes ? 'Saving...' : 'Save Notes'}
              </button>
            </div>
          </div>

        </div>
      </ModalDialog>
      )}
    </>
  );
}
