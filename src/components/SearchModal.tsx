import React, { useState, useEffect, useRef } from 'react';
import { Search, X, Film, Tv, Plus, Check, Loader2, Key, Eye, BookOpen, Star, Globe, ChevronDown, ChevronUp, Headphones, AlertCircle, Pin, Gamepad2 } from 'lucide-react';
import {
  searchMedia,
  fetchFullMediaDetails,
  getTmdbApiKey,
  getIgdbProxyConfig,
  SEARCH_INCLUDE_IGDB_IN_ALL_SETTING_KEY,
  fetchOpenLibraryEditions,
  fetchBookEditionByIsbn
} from '../services/api';
import { saveMediaItem, computeAutoStatus, getAllMedia, getSetting, setSetting, toggleMediaPinned, db } from '../db';
import { createEpisodeAirChecker } from '../utils/timezone';
import { isMediaMatch } from '../utils/mediaMatch';
import { formatAudioDuration, isAudiobookItem } from '../utils/audioDuration';
import type { MediaItem, MediaSearchResult, MediaStatus, WatchedStatus, BookSearchProvider, AudiobookSearchProvider, GameSearchProvider, BookEdition, FallbackNotice } from '../types';
import { ModalDialog } from './ModalDialog';
import { IconButton } from './ui/IconButton';

export interface SearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  onItemAdded?: (item: Partial<MediaItem>) => void;
  onSelectExisting?: (item: MediaItem) => void;
  onOpenSettings?: () => void;
  initialQuery?: string;
  initialTypeTab?: 'all' | 'tv' | 'movie' | 'book' | 'audiobook' | 'game';
}

export default function SearchModal({
  isOpen,
  onClose,
  onItemAdded,
  onSelectExisting,
  onOpenSettings,
  initialQuery = '',
  initialTypeTab = 'all'
}: SearchModalProps): React.JSX.Element | null {
  const [query, setQuery] = useState<string>('');
  const [results, setResults] = useState<MediaSearchResult[]>([]);
  const [existingItems, setExistingItems] = useState<MediaItem[]>([]);
  const [searchTypeTab, setSearchTypeTab] = useState<'all' | 'tv' | 'movie' | 'book' | 'audiobook' | 'game'>('all');
  const [bookProvider, setBookProvider] = useState<BookSearchProvider>('openlibrary');
  const [audiobookProvider, setAudiobookProvider] = useState<AudiobookSearchProvider>('itunes');
  const [gameProvider, setGameProvider] = useState<GameSearchProvider>('igdb');
  const [includeIgdbInAll, setIncludeIgdbInAll] = useState<boolean>(false);
  const [hasIgdbProxy, setHasIgdbProxy] = useState<boolean>(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [fallbackNotice, setFallbackNotice] = useState<FallbackNotice | null>(null);
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const [isSearchingBooks, setIsSearchingBooks] = useState<boolean>(false);
  const [addingId, setAddingId] = useState<string | number | null>(null);
  const [addedIds, setAddedIds] = useState<Set<string | number>>(new Set());
  const [pinOnAdd, setPinOnAdd] = useState<boolean>(false);
  const [pinningId, setPinningId] = useState<string | null>(null);
  const [hasTmdbKey, setHasTmdbKey] = useState<boolean>(false);
  const [expandedWorkId, setExpandedWorkId] = useState<string | null>(null);
  const [editionsCache, setEditionsCache] = useState<Record<string, BookEdition[]>>({});
  const [loadingEditionsWorkId, setLoadingEditionsWorkId] = useState<string | null>(null);
  const [editionFilters, setEditionFilters] = useState<Record<string, string>>({});
  const [isLookingUpIsbnWorkId, setIsLookingUpIsbnWorkId] = useState<string | null>(null);
  const [isbnLookupNoticeWorkId, setIsbnLookupNoticeWorkId] = useState<Record<string, { type: 'success' | 'error'; text: string } | null>>({});
  const inputRef = useRef<HTMLInputElement>(null);

  // Check TMDB key status, book provider setting, and load existing library on open
  useEffect(() => {
    if (isOpen) {
      getTmdbApiKey().then(key => setHasTmdbKey(!!key));
      getIgdbProxyConfig().then(cfg => {
        const configured = Boolean(cfg.proxyUrl);
        setHasIgdbProxy(configured);
        setGameProvider(configured ? 'igdb' : 'cheapshark');
      });
      getSetting<boolean>(SEARCH_INCLUDE_IGDB_IN_ALL_SETTING_KEY, false).then(enabled => {
        setIncludeIgdbInAll(Boolean(enabled));
      });
      getAllMedia().then(items => setExistingItems(items));
      getSetting<BookSearchProvider>('default_book_provider', 'openlibrary').then(p => {
        if (p) setBookProvider(p);
      });
      if (initialQuery && initialQuery.trim()) {
        setQuery(initialQuery.trim());
      }
      if (initialTypeTab) {
        setSearchTypeTab(initialTypeTab);
      }
      setTimeout(() => inputRef.current?.focus(), 50);
    } else {
      setQuery('');
      setResults([]);
      setExpandedWorkId(null);
      setFallbackNotice(null);
      setSearchError(null);
      setPinOnAdd(false);
    }
  }, [isOpen, initialQuery, initialTypeTab]);

  // Debounced search with asynchronous streaming
  useEffect(() => {
    setFallbackNotice(null);
    setSearchError(null);
    if (!query.trim()) {
      setResults([]);
      setIsSearching(false);
      setIsSearchingBooks(false);
      return;
    }

    setIsSearching(true);
    if (searchTypeTab === 'all' || searchTypeTab === 'book' || searchTypeTab === 'audiobook') {
      setIsSearchingBooks(true);
    } else {
      setIsSearchingBooks(false);
    }

    const timeoutId = setTimeout(async () => {
      try {
        const res = await searchMedia(query, {
          typeFilter: searchTypeTab,
          bookProvider,
          audiobookProvider,
          gameProvider,
          includeGames: includeIgdbInAll,
          onFallbackNotice: (notice) => {
            setFallbackNotice(notice);
          },
          onPartialResults: (partial) => {
            // Instant video results arrived — display immediately!
            if (searchTypeTab === 'all' || searchTypeTab === 'tv' || searchTypeTab === 'movie') {
              setResults(partial);
              setIsSearching(false);
            }
          }
        });
        setResults(res);
      } catch (err) {
        console.error('Search error:', err);
        setResults([]);
        setSearchError(err instanceof Error ? err.message : String(err));
      } finally {
        setIsSearching(false);
        setIsSearchingBooks(false);
      }
    }, 350);

    return () => clearTimeout(timeoutId);
  }, [query, searchTypeTab, bookProvider, audiobookProvider, gameProvider, includeIgdbInAll]);

  const handleToggleIncludeIgdbInAll = async () => {
    const next = !includeIgdbInAll;
    setIncludeIgdbInAll(next);
    await setSetting(SEARCH_INCLUDE_IGDB_IN_ALL_SETTING_KEY, next);
  };

  // Toggle nested editions view for an Open Library book (Issue #25)
  const handleToggleEditions = async (item: MediaSearchResult) => {
    const workId = item.workId || String(item.externalId);
    if (expandedWorkId === workId) {
      setExpandedWorkId(null);
      return;
    }

    setExpandedWorkId(workId);
    if (!editionsCache[workId]) {
      setLoadingEditionsWorkId(workId);
      try {
        const editions = await fetchOpenLibraryEditions(workId, 25);
        setEditionsCache(prev => ({ ...prev, [workId]: editions }));
      } catch (err) {
        console.error('Failed to fetch editions:', err);
      } finally {
        setLoadingEditionsWorkId(null);
      }
    }
  };

  // Lookup specific edition by ISBN for an Open Library book work (Issue #25)
  const handleLookupIsbnForWork = async (item: MediaSearchResult) => {
    const workId = item.workId || String(item.externalId);
    const filterQuery = (editionFilters[workId] || '').trim();
    if (!filterQuery) return;

    const cleanDigits = filterQuery.replace(/[^0-9X]/gi, '').toUpperCase();
    const isKey = /^OL\d+M$/i.test(filterQuery) || /^\/books\/OL\d+M$/i.test(filterQuery);
    if (!isKey && cleanDigits.length !== 10 && cleanDigits.length !== 13) {
      setIsbnLookupNoticeWorkId(prev => ({
        ...prev,
        [workId]: { type: 'error', text: 'Enter a valid 10 or 13-digit ISBN (or Open Library edition ID).' }
      }));
      return;
    }

    setIsLookingUpIsbnWorkId(workId);
    setIsbnLookupNoticeWorkId(prev => ({ ...prev, [workId]: null }));

    try {
      const existingInCache = (editionsCache[workId] || []).find(ed =>
        (ed.isbn && ed.isbn.replace(/[^0-9X]/gi, '').toUpperCase() === cleanDigits) ||
        (ed.isbn10 && ed.isbn10.replace(/[^0-9X]/gi, '').toUpperCase() === cleanDigits) ||
        (ed.isbn13 && ed.isbn13.replace(/[^0-9X]/gi, '').toUpperCase() === cleanDigits) ||
        (ed.id && ed.id.toLowerCase() === filterQuery.toLowerCase())
      );

      if (existingInCache) {
        setIsbnLookupNoticeWorkId(prev => ({
          ...prev,
          [workId]: { type: 'success', text: `Edition already in list: "${existingInCache.title}"` }
        }));
        return;
      }

      const fetched = await fetchBookEditionByIsbn(filterQuery);
      if (fetched) {
        setEditionsCache(prev => ({
          ...prev,
          [workId]: [fetched, ...(prev[workId] || []).filter(x => x.id !== fetched.id)]
        }));
        setIsbnLookupNoticeWorkId(prev => ({
          ...prev,
          [workId]: {
            type: 'success',
            text: `Found edition: "${fetched.title}" (${fetched.totalPages ? `${fetched.totalPages} pages` : 'pages unlisted'})`
          }
        }));
      } else {
        setIsbnLookupNoticeWorkId(prev => ({
          ...prev,
          [workId]: { type: 'error', text: `No edition found for "${filterQuery}" on Open Library or Google Books.` }
        }));
      }
    } catch {
      setIsbnLookupNoticeWorkId(prev => ({
        ...prev,
        [workId]: { type: 'error', text: 'Failed to lookup ISBN. Please check your connection.' }
      }));
    } finally {
      setIsLookingUpIsbnWorkId(null);
    }
  };

  // Add a specific book edition to library (Issue #25, #38)
  const handleAddEdition = async (parentItem: MediaSearchResult, edition: BookEdition, initialStatus: MediaStatus = 'plan_to_watch') => {
    const editionSearchItem: MediaSearchResult = {
      ...parentItem,
      externalId: edition.id || parentItem.externalId,
      workId: parentItem.workId || String(parentItem.externalId),
      editionCount: parentItem.editionCount,
      totalPages: edition.totalPages || parentItem.totalPages,
      totalDurationSeconds: edition.totalDurationSeconds || parentItem.totalDurationSeconds,
      narrator: edition.narrator || parentItem.narrator,
      isbn: edition.isbn || parentItem.isbn,
      publisher: edition.publishers?.[0] || parentItem.publisher,
      year: edition.year || parentItem.year,
      bookFormat: edition.physicalFormat || parentItem.bookFormat,
      posterUrl: edition.coverUrl || parentItem.posterUrl,
      backdropUrl: edition.coverUrl || parentItem.posterUrl
    };
    await handleAddMedia(editionSearchItem, initialStatus);
  };

  // Add item to library
  const handleAddMedia = async (item: MediaSearchResult, initialStatus: MediaStatus = 'plan_to_watch') => {
    setAddingId(item.externalId);
    try {
      // Fetch full metadata including all seasons and episodes with titles
      const { status: _rawStatus, ...mediaDetailsInput } = item;
      const fullData = await fetchFullMediaDetails(mediaDetailsInput);
      
      let episodesToSave = fullData.episodes || [];
      let finalStatus: MediaStatus = initialStatus;
      let currentSeason = fullData.media.currentSeason || 1;
      let currentEpisode = fullData.media.currentEpisode || 0;

      if (initialStatus === 'completed') {
        if (fullData.media.type === 'tv' && episodesToSave.length > 0) {
          const now = new Date().toISOString();
          const networkTz = fullData.media.networkTimezone || 'America/New_York';
          const checkAired = createEpisodeAirChecker(episodesToSave, networkTz);

          // Mark all currently aired episodes as watched
          episodesToSave = episodesToSave.map(ep => {
            const aired = checkAired(ep);
            return {
              ...ep,
              isWatched: (aired ? 1 : 0) as WatchedStatus,
              watchedAt: aired ? now : null
            };
          });

          // Calculate current pointer from the latest aired episode
          const airedEpisodes = episodesToSave.filter(e => checkAired(e));
          const sortedAired = airedEpisodes.slice().sort((a, b) => b.seasonNumber - a.seasonNumber || b.episodeNumber - a.episodeNumber);
          if (sortedAired.length > 0) {
            currentSeason = sortedAired[0].seasonNumber;
            currentEpisode = sortedAired[0].episodeNumber;
          }

          // Smart status: 'completed' if ended, 'caught_up' if ongoing/returning with future un-aired episodes
          finalStatus = computeAutoStatus('watching', episodesToSave, fullData.media.airStatus, 'tv', networkTz, checkAired);
        } else if (fullData.media.type === 'book') {
          const totalPages = item.totalPages || fullData.media.totalPages || 0;
          const totalChapters = item.totalChapters || fullData.media.totalChapters || 0;
          const progressMode = fullData.media.progressMode || 'pages';
          finalStatus = 'completed';
          fullData.media.currentPage = totalPages;
          fullData.media.currentChapter = totalChapters;
          fullData.media.watchedEpisodesCount = progressMode === 'chapters' ? totalChapters : totalPages;
        } else if (fullData.media.type === 'game') {
          finalStatus = 'completed';
          fullData.media.completionPercent = 100;
          fullData.media.watchedEpisodesCount = 1;
        } else {
          finalStatus = 'completed';
        }
      }

      const defaultSelectedPlatform =
        fullData.media.type === 'game' &&
        !fullData.media.selectedPlatform &&
        Array.isArray(fullData.media.platforms) &&
        fullData.media.platforms.length === 1
          ? fullData.media.platforms[0]
          : fullData.media.selectedPlatform;

      const mediaToSave: Partial<MediaItem> = {
        ...fullData.media,
        ...(item.bookFormat ? { bookFormat: item.bookFormat } : {}),
        ...(item.workId ? { workId: item.workId } : {}),
        ...(item.editionId ? { editionId: item.editionId } : {}),
        ...(item.publisher ? { publisher: item.publisher } : {}),
        ...(item.isbn ? { isbn: item.isbn } : {}),
        ...(item.totalPages ? { totalPages: item.totalPages } : {}),
        ...(defaultSelectedPlatform ? { selectedPlatform: defaultSelectedPlatform } : {}),
        ...(item.posterUrl
          ? {
              posterUrl: item.posterUrl,
              backdropUrl: item.backdropUrl || fullData.media.backdropUrl || item.posterUrl
            }
          : {}),
        ...(pinOnAdd ? { isPinned: true, pinnedAt: new Date().toISOString() } : {}),
        status: finalStatus,
        currentSeason,
        currentEpisode
      };

      const savedMedia = await saveMediaItem(mediaToSave, episodesToSave);
      setAddedIds(prev => new Set(prev).add(item.externalId));
      setExistingItems(prev => [...prev.filter(x => x.id !== savedMedia.id), savedMedia]);
      if (onItemAdded) onItemAdded(savedMedia);
    } catch (err) {
      console.error('Failed to add media:', err);
      alert('Failed to retrieve full series details. Please check your connection.');
    } finally {
      setAddingId(null);
    }
  };

  // Quick-pin or unpin an existing library item directly from search results
  const handleToggleExistingPin = async (existingItem: MediaItem) => {
    setPinningId(existingItem.id);
    try {
      const nextPinned = await toggleMediaPinned(existingItem.id);
      const updatedItem: MediaItem = {
        ...existingItem,
        isPinned: nextPinned,
        pinnedAt: nextPinned ? new Date().toISOString() : undefined
      };
      setExistingItems(prev => prev.map(x => (x.id === existingItem.id ? updatedItem : x)));
      if (onItemAdded) onItemAdded(updatedItem);
    } catch (err) {
      console.error('Failed to toggle pin:', err);
    } finally {
      setPinningId(null);
    }
  };

  if (!isOpen) return null;

  return (
    <ModalDialog
      isOpen={isOpen}
      onClose={onClose}
      ariaLabel="Search movies, TV shows, books, and games"
      initialFocusRef={inputRef}
      backdropClassName="fixed inset-0 z-50 flex items-start justify-center pt-10 sm:pt-20 px-3 bg-black/65 backdrop-blur-md overflow-y-auto animate-fadeIn"
      panelClassName="relative w-full max-w-2xl bg-[var(--card-bg)] border border-[var(--border-light)] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
    >
      {/* Search Header */}
      <div className="p-4 border-b border-[var(--border-light)] bg-[var(--bg-primary)] flex items-center gap-3 focus-ring-within">
        <Search className="w-5 h-5 text-[var(--accent-text)] shrink-0" aria-hidden="true" />
        <input
          ref={inputRef}
          type="text"
          aria-label="Search movies, TV shows, books, or games"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Type a title (e.g. Breaking Bad, Dune, Elden Ring)..."
          className="flex-1 bg-transparent text-sm sm:text-base text-[var(--text-primary)] placeholder-[var(--text-secondary)]"
        />
        {query && (
          <IconButton
            label="Clear search query"
            onMouseDown={(e) => {
              // Prevent button click from stealing focus away from input
              e.preventDefault();
            }}
            onClick={() => {
              setQuery('');
              inputRef.current?.focus();
            }}
            className="p-1 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </IconButton>
        )}
        <IconButton
          label="Close search modal"
          title="Press ESC to exit"
          onClick={onClose}
          className="flex items-center justify-center px-2 py-1 rounded-lg bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-all text-xs font-mono border border-[var(--border-light)] cursor-pointer select-none"
        >
          <kbd className="text-[10px] font-semibold tracking-wider uppercase">ESC</kbd>
        </IconButton>
      </div>

        {/* Provider Indicator Banner */}
        <div className="px-4 py-2 bg-[var(--bg-secondary)] border-b border-[var(--border-light)] flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
          <div className="flex items-center gap-1.5 min-w-0">
            {searchTypeTab === 'game' ? (
              gameProvider === 'cheapshark' ? (
                <>
                  <span className="w-2 h-2 rounded-full shrink-0 bg-sky-400" />
                  <span className="truncate">
                    CheapShark (Free, No Key • PC-only &amp; minimal metadata) Active
                  </span>
                </>
              ) : (
                <>
                  <span className={`w-2 h-2 rounded-full shrink-0 ${hasIgdbProxy ? 'bg-emerald-400' : 'bg-amber-400'}`} />
                  <span className="truncate">
                    {hasIgdbProxy
                      ? 'IGDB (All Platforms — rich metadata via Worker) Active'
                      : 'IGDB Worker Not Configured — switch to CheapShark (PC) or set URL in Settings'}
                  </span>
                </>
              )
            ) : (
              <>
                <span className={`w-2 h-2 rounded-full shrink-0 ${hasTmdbKey ? 'bg-emerald-400' : 'bg-amber-400'}`} />
                <span className="truncate">
                  {hasTmdbKey
                    ? 'TMDB (Movies/TV) & Open Library (Books)'
                    : 'TVMaze, iTunes & Open Library (Books)'}
                  {searchTypeTab === 'all'
                    ? includeIgdbInAll
                      ? hasIgdbProxy
                        ? ' + Games (IGDB) Active'
                        : ' + Games (CheapShark • PC) Active'
                      : ' Active • Games off in All'
                    : ' Active'}
                </span>
              </>
            )}
          </div>

          {searchTypeTab === 'game' ? (
            <div className="flex items-center gap-2 shrink-0">
              {gameProvider === 'igdb' && !hasIgdbProxy && (
                <button
                  type="button"
                  onClick={() => setGameProvider('cheapshark')}
                  className="text-sky-400 hover:brightness-110 font-semibold flex items-center gap-1 hover:underline cursor-pointer"
                >
                  <span>Use CheapShark (PC)</span>
                </button>
              )}
              {!hasIgdbProxy && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    if (onOpenSettings) onOpenSettings();
                  }}
                  className="text-[var(--accent-text)] hover:brightness-110 font-semibold flex items-center gap-1 hover:underline cursor-pointer"
                >
                  <Gamepad2 className="w-3 h-3" />
                  <span>{gameProvider === 'cheapshark' ? 'Setup IGDB' : 'Configure IGDB'}</span>
                </button>
              )}
            </div>
          ) : (
            !hasTmdbKey && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  if (onOpenSettings) onOpenSettings();
                }}
                className="text-[var(--accent-text)] hover:brightness-110 font-semibold flex items-center gap-1 hover:underline shrink-0 cursor-pointer"
              >
                <Key className="w-3 h-3" />
                <span>Add TMDB Key</span>
              </button>
            )
          )}
        </div>

        {/* Media Type Tabs & Book / Audiobook Provider Selector */}
        <div className="px-4 py-2 bg-[var(--bg-primary)] border-b border-[var(--border-light)] flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 flex-wrap">
            {[
              { key: 'all', label: 'All Types' },
              { key: 'tv', label: 'TV Series' },
              { key: 'movie', label: 'Movies' },
              { key: 'book', label: 'Books' },
              { key: 'audiobook', label: '🎧 Audiobooks' },
              { key: 'game', label: 'Games' }
            ].map(tab => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setSearchTypeTab(tab.key as 'all' | 'tv' | 'movie' | 'book' | 'audiobook' | 'game')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${
                  searchTypeTab === tab.key
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm'
                    : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-light)]'
                }`}
              >
                {tab.key === 'game' && <Gamepad2 className="w-3.5 h-3.5" aria-hidden="true" />}
                <span>{tab.label}</span>
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Opt-in Include Games in All Types switch (Issue #75 / #78 — protects IGDB/Worker rate limits) */}
            {searchTypeTab === 'all' && (
              <button
                type="button"
                role="switch"
                aria-checked={includeIgdbInAll}
                onClick={handleToggleIncludeIgdbInAll}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer border ${
                  includeIgdbInAll
                    ? 'bg-violet-500/15 text-violet-300 border-violet-500/40 shadow-sm'
                    : 'bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border-[var(--border-light)]'
                }`}
                title="When ON, All Types search also queries video games (IGDB if configured, otherwise free PC-only CheapShark). Off by default so Movie/TV/Book searches don't use IGDB rate limits."
              >
                <Gamepad2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Include Games in All</span>
                <span className="text-[10px] opacity-75 font-normal">
                  ({hasIgdbProxy ? 'IGDB' : 'CheapShark • PC'})
                </span>
                <span
                  aria-hidden="true"
                  className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
                    includeIgdbInAll ? 'bg-violet-500' : 'bg-[var(--bg-tertiary)] border border-[var(--border-light)]'
                  }`}
                >
                  <span
                    className={`inline-block h-2.5 w-2.5 transform rounded-full bg-white transition-transform ${
                      includeIgdbInAll ? 'translate-x-3.5' : 'translate-x-0.5'
                    }`}
                  />
                </span>
              </button>
            )}

            {/* Pin on Add toggle (Issue #67) */}
            <button
              type="button"
              aria-pressed={pinOnAdd}
              onClick={() => setPinOnAdd(prev => !prev)}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer active:scale-95 ${
                pinOnAdd
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)] border border-[var(--accent)] shadow-sm'
                  : 'bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-light)]'
              }`}
              title={
                pinOnAdd
                  ? 'Items added from this search will be pinned to the top of your library'
                  : 'Pin newly added items to the top of your library'
              }
            >
              <Pin className={`w-3.5 h-3.5 ${pinOnAdd ? 'fill-current' : ''}`} />
              <span>{pinOnAdd ? 'Pinned on add' : 'Pin on add'}</span>
            </button>

            {searchTypeTab === 'book' && (
              <div className="flex items-center gap-1 text-xs bg-[var(--card-bg)] px-2 py-0.5 rounded-lg border border-[var(--border-light)]">
                <span className="text-[10px] text-[var(--text-secondary)] font-medium">Source:</span>
                <button
                  type="button"
                  onClick={() => setBookProvider('openlibrary')}
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold transition-all cursor-pointer ${
                    bookProvider === 'openlibrary'
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                  title="Open Library (Default - Structured Works & Editions)"
                >
                  Open Library (Default)
                </button>
                <button
                  type="button"
                  onClick={() => setBookProvider('googlebooks')}
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold transition-all cursor-pointer ${
                    bookProvider === 'googlebooks'
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                  title="Google Books (Alternative Book Search)"
                >
                  Google Books
                </button>
                <button
                  type="button"
                  onClick={() => setBookProvider('applebooks')}
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold transition-all cursor-pointer ${
                    bookProvider === 'applebooks'
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                  title="Apple Books (Digital eBooks - Zero Keys Required)"
                >
                  Apple Books (eBooks)
                </button>
              </div>
            )}

            {searchTypeTab === 'audiobook' && (
              <div className="flex items-center gap-1 text-xs bg-[var(--card-bg)] px-2 py-0.5 rounded-lg border border-[var(--border-light)]">
                <span className="text-[10px] text-[var(--text-secondary)] font-medium">Source:</span>
                <button
                  type="button"
                  onClick={() => setAudiobookProvider('itunes')}
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold transition-all cursor-pointer flex items-center gap-1 ${
                    audiobookProvider === 'itunes'
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                  title="Apple Books / iTunes (Default - Global Audiobooks Catalog)"
                >
                  <span>Apple Books / iTunes (Default)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAudiobookProvider('openlibrary')}
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold transition-all cursor-pointer flex items-center gap-1 ${
                    audiobookProvider === 'openlibrary'
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                  title="Open Library (Audio Editions & Records)"
                >
                  <span>Open Library</span>
                </button>
              </div>
            )}

            {searchTypeTab === 'game' && (
              <div className="flex items-center gap-1 text-xs bg-[var(--card-bg)] px-2 py-0.5 rounded-lg border border-[var(--border-light)] flex-wrap">
                <span className="text-[10px] text-[var(--text-secondary)] font-medium">Source:</span>
                <button
                  type="button"
                  onClick={() => setGameProvider('igdb')}
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold transition-all cursor-pointer ${
                    gameProvider === 'igdb'
                      ? 'bg-violet-600 text-white shadow-xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                  title="IGDB via Cloudflare Worker — all platforms, full covers, franchises & playtime"
                >
                  IGDB (All Platforms)
                </button>
                <button
                  type="button"
                  onClick={() => setGameProvider('cheapshark')}
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold transition-all cursor-pointer ${
                    gameProvider === 'cheapshark'
                      ? 'bg-sky-600 text-white shadow-xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                  title="CheapShark — free, zero API key, no Worker required (PC-only & minimal metadata)"
                >
                  CheapShark (Free • PC Only)
                </button>
              </div>
            )}

            {isSearchingBooks && (
              <div className="flex items-center gap-1.5 text-[11px] text-[var(--accent-text)] font-medium">
                <Loader2 className="w-3 h-3 animate-spin" />
                <span>{searchTypeTab === 'audiobook' ? 'Fetching audiobooks...' : 'Fetching books...'}</span>
              </div>
            )}
          </div>
        </div>

        {/* Helpful note when Include Games in All is enabled without IGDB Worker */}
        {searchTypeTab === 'all' && includeIgdbInAll && !hasIgdbProxy && (
          <div className="mx-4 mt-2.5 p-2.5 rounded-xl border bg-sky-500/10 border-sky-500/30 text-sky-200 flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <Gamepad2 className="w-4 h-4 text-sky-400 shrink-0" aria-hidden="true" />
              <span className="truncate">
                Searching games via free <strong>CheapShark</strong> (PC-only &amp; minimal metadata). Add your IGDB Worker in Settings for console games &amp; rich metadata.
              </span>
            </div>
            {onOpenSettings && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenSettings();
                }}
                className="px-2.5 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-200 font-semibold shrink-0 cursor-pointer"
              >
                Setup IGDB
              </button>
            )}
          </div>
        )}

        {/* Search Error Banner (e.g. IGDB Worker missing or unreachable) */}
        {searchError && (
          <div className="mx-4 mt-2.5 p-3 rounded-xl border bg-rose-500/10 border-rose-500/30 text-rose-200 flex items-start gap-2.5 text-xs animate-fadeIn">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="flex-1 min-w-0 space-y-1.5">
              <div className="font-bold">Search Error</div>
              <div className="text-[11px] opacity-90 leading-relaxed">{searchError}</div>
              {searchTypeTab === 'game' && gameProvider === 'igdb' && (
                <div className="flex items-center gap-2 flex-wrap pt-0.5">
                  <button
                    type="button"
                    onClick={() => setGameProvider('cheapshark')}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-600 hover:brightness-110 text-white font-semibold text-[11px] cursor-pointer"
                  >
                    <Gamepad2 className="w-3 h-3" aria-hidden="true" />
                    <span>Search CheapShark (Free • PC Only) instead</span>
                  </button>
                  {onOpenSettings && !hasIgdbProxy && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenSettings();
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--accent)] hover:brightness-110 text-[var(--accent-fg)] font-semibold text-[11px] cursor-pointer"
                    >
                      <Gamepad2 className="w-3 h-3" aria-hidden="true" />
                      <span>Configure IGDB in Settings</span>
                    </button>
                  )}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => setSearchError(null)}
              className="p-1 opacity-70 hover:opacity-100 transition-opacity cursor-pointer shrink-0"
              title="Dismiss"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Automatic Fallback Notice Banner */}
        {fallbackNotice && (
          <div className={`mx-4 mt-2.5 p-3 rounded-xl border flex items-start gap-2.5 text-xs animate-fadeIn ${
            fallbackNotice.provider === 'googlebooks'
              ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
              : 'bg-sky-500/10 border-sky-500/30 text-sky-200'
          }`}>
            <AlertCircle className={`w-4 h-4 shrink-0 mt-0.5 ${
              fallbackNotice.provider === 'googlebooks' ? 'text-amber-400' : 'text-sky-400'
            }`} />
            <div className="flex-1 min-w-0">
              <div className="font-bold flex items-center gap-1.5 flex-wrap">
                <span>{fallbackNotice.provider === 'googlebooks' ? 'Google Books Rate Limit Reached' : 'Apple Books / iTunes Notice'}</span>
                <span className="text-[10px] opacity-75 font-mono">({fallbackNotice.reason})</span>
              </div>
              <div className="text-[11px] opacity-90 mt-0.5 leading-relaxed">
                {fallbackNotice.provider === 'googlebooks' ? (
                  <>
                    Automatically showing results from <strong>Open Library</strong> so your search is uninterrupted. Add a personal Google Books API key in Settings to increase daily rate limits.
                  </>
                ) : (
                  <>
                    Apple Books / iTunes returned no results or is restricted on this network. Showing verified audiobooks from <strong>Open Library</strong> instead.
                  </>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setFallbackNotice(null)}
              className="p-1 opacity-70 hover:opacity-100 transition-opacity cursor-pointer shrink-0"
              title="Dismiss"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Search Results List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {isSearching && results.length === 0 && (
            <div className="flex flex-col items-center justify-center py-12 text-[var(--text-secondary)] gap-2">
              <Loader2 className="w-6 h-6 animate-spin text-[var(--accent-text)]" />
              <span className="text-xs">Searching for titles...</span>
            </div>
          )}

          {!isSearching && !isSearchingBooks && !searchError && results.length === 0 && query.trim().length > 0 && (
            <div className="flex flex-col items-center justify-center py-12 text-center px-4 gap-2">
              <p className="text-[var(--text-secondary)] text-sm">
                No results found {searchTypeTab === 'game' ? `on ${gameProvider === 'cheapshark' ? 'CheapShark (PC-only)' : 'IGDB'} ` : searchTypeTab === 'book' ? `on ${bookProvider === 'applebooks' ? 'Apple Books (eBooks)' : bookProvider === 'googlebooks' ? 'Google Books' : 'Open Library'} ` : searchTypeTab === 'audiobook' ? `on ${audiobookProvider === 'itunes' ? 'Apple Books / iTunes' : 'Open Library'} ` : ''}for "{query}".
              </p>
              {searchTypeTab === 'game' && gameProvider === 'igdb' && (
                <button
                  type="button"
                  onClick={() => setGameProvider('cheapshark')}
                  className="mt-1 flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-sky-500/15 hover:bg-sky-600 text-sky-300 hover:text-white border border-sky-500/30 text-xs font-semibold transition-all shadow-xs active:scale-95 cursor-pointer"
                >
                  <Gamepad2 className="w-3.5 h-3.5" />
                  <span>Search CheapShark (Free • PC Only) instead?</span>
                </button>
              )}
              {searchTypeTab === 'book' && bookProvider !== 'openlibrary' && (
                <button
                  type="button"
                  onClick={() => setBookProvider('openlibrary')}
                  className="mt-1 flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-[var(--accent)]/15 hover:bg-[var(--accent)] text-[var(--accent-text)] hover:text-[var(--accent-fg)] border border-[var(--accent)]/30 text-xs font-semibold transition-all shadow-xs active:scale-95 cursor-pointer"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>Search Open Library instead?</span>
                </button>
              )}
              {searchTypeTab === 'book' && bookProvider !== 'applebooks' && (
                <button
                  type="button"
                  onClick={() => setBookProvider('applebooks')}
                  className="mt-1 flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-[var(--accent)]/15 hover:bg-[var(--accent)] text-[var(--accent-text)] hover:text-[var(--accent-fg)] border border-[var(--accent)]/30 text-xs font-semibold transition-all shadow-xs active:scale-95 cursor-pointer"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>Search Apple Books (eBooks) instead?</span>
                </button>
              )}
              {searchTypeTab === 'audiobook' && audiobookProvider === 'itunes' && (
                <button
                  type="button"
                  onClick={() => setAudiobookProvider('openlibrary')}
                  className="mt-1 flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-[var(--accent)]/15 hover:bg-[var(--accent)] text-[var(--accent-text)] hover:text-[var(--accent-fg)] border border-[var(--accent)]/30 text-xs font-semibold transition-all shadow-xs active:scale-95 cursor-pointer"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>Search Open Library Audiobooks instead?</span>
                </button>
              )}
            </div>
          )}

          {results.length === 0 && query.trim().length === 0 && (
            <div className="text-center py-12 text-[var(--text-secondary)] text-xs space-y-1">
              <p>Search by title to pull in movies, TV shows, books, and games with metadata automatically.</p>
              {searchTypeTab === 'all' && !includeIgdbInAll && (
                <p className="text-[11px] opacity-80">
                  Tip: <strong>Include Games in All</strong> is off by default so searching Movies, TV, or Books doesn&apos;t hit your IGDB quota. Use the <strong>Games</strong> tab anytime to search games directly.
                </p>
              )}
              {searchTypeTab === 'game' && (
                <p className="text-[11px] opacity-80">
                  {gameProvider === 'cheapshark'
                    ? 'CheapShark is free with no key required, but it is PC-only and has minimal metadata. Switch to IGDB above for consoles, genres & playtime.'
                    : 'IGDB covers all platforms with vertical box art, franchises & playtime via your Cloudflare Worker. Switch to CheapShark above for free PC-only search.'}
                </p>
              )}
            </div>
          )}

          {results.map(item => {
            const isTv = item.type === 'tv';
            const isBook = item.type === 'book';
            const isGame = item.type === 'game';
            const isAudio = (item.type === 'book' || (item as any).type === 'audiobook') &&
              item.bookFormat !== 'E-book' &&
              !String(item.externalId).startsWith('itunes_ebook_') &&
              (
                isAudiobookItem(item as any) ||
                item.bookFormat === 'Audiobook' ||
                item.bookFormat === 'Audio CD' ||
                item.bookFormat === 'Audio Cassette' ||
                item.bookFormat === 'MP3 CD' ||
                String(item.externalId).startsWith('itunes_audio_') ||
                searchTypeTab === 'audiobook'
              );
            const isAdding = addingId === item.externalId;
            const existingMatch = existingItems.find(libItem => isMediaMatch(item, libItem));
            const workId = item.workId || String(item.externalId);
            const isExpanded = expandedWorkId === workId;
            const currentEditions = editionsCache[workId] || [];
            const isLoadingEditions = loadingEditionsWorkId === workId;
            const workFilter = (editionFilters[workId] || '').trim().toLowerCase();
            const cleanFilter = workFilter.replace(/[^0-9x]/gi, '');
            const filteredEditions = currentEditions.filter(ed => {
              if (isAudio) {
                const isEdAudio = /audio|cd|cassette|spoken|sound|mp3|player/i.test(ed.physicalFormat || '') ||
                                  /audiobook|audio\s*cd/i.test(ed.title || '') ||
                                  (Number(ed.totalDurationSeconds) > 0) ||
                                  !!ed.narrator;
                if (!isEdAudio && !workFilter) return false;
              }
              if (!workFilter) return true;
              const matchTitle = ed.title?.toLowerCase().includes(workFilter);
              const matchPublisher = ed.publishers?.some(p => p.toLowerCase().includes(workFilter));
              const matchYear = ed.year?.includes(workFilter);
              const matchFormat = ed.physicalFormat?.toLowerCase().includes(workFilter);
              const matchIsbn = cleanFilter && (
                (ed.isbn && ed.isbn.replace(/[^0-9x]/gi, '').toLowerCase().includes(cleanFilter)) ||
                (ed.isbn10 && ed.isbn10.replace(/[^0-9x]/gi, '').toLowerCase().includes(cleanFilter)) ||
                (ed.isbn13 && ed.isbn13.replace(/[^0-9x]/gi, '').toLowerCase().includes(cleanFilter))
              );
              const matchId = ed.id?.toLowerCase().includes(workFilter);
              return matchTitle || matchPublisher || matchYear || matchFormat || matchIsbn || matchId;
            });

            return (
              <div
                key={`${item.source}_${item.externalId}`}
                className="p-3 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-light)] hover:border-[var(--accent)] transition-all group"
              >
                <div className="flex items-center gap-3.5">
                  {/* Poster Thumbnail */}
                  <div className={`w-12 sm:w-14 ${isAudio ? 'aspect-square' : 'aspect-[2/3]'} rounded-lg overflow-hidden bg-[var(--card-bg)] shrink-0 border border-[var(--border-light)]`}>
                    {item.posterUrl ? (
                      <img src={item.posterUrl} alt={item.title} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-[var(--text-secondary)]">
                        {isAudio ? <Headphones className="w-5 h-5" /> : isGame ? <Gamepad2 className="w-5 h-5 text-violet-400" /> : isBook ? <BookOpen className="w-5 h-5" /> : isTv ? <Tv className="w-5 h-5" /> : <Film className="w-5 h-5" />}
                      </div>
                    )}
                  </div>

                  {/* Info */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-0.5 flex-wrap">
                      <span className="font-bold text-sm text-[var(--text-primary)] group-hover:text-[var(--accent-text)] transition-colors truncate">
                        {item.title}
                      </span>
                      <span className="text-xs text-[var(--text-secondary)] font-mono">
                        ({item.year || 'N/A'})
                      </span>
                      <span className={`text-[10px] px-1.5 py-0.2 rounded font-semibold flex items-center gap-1 ${
                        isGame
                          ? 'bg-violet-500/20 text-violet-300 border border-violet-500/30'
                          : 'bg-[var(--bg-tertiary)] text-[var(--text-secondary)]'
                      }`}>
                        {isAudio ? (
                          <>
                            <Headphones className="w-2.5 h-2.5" />
                            <span>{item.bookFormat || 'Audiobook'}</span>
                          </>
                        ) : isGame ? (
                          <>
                            <Gamepad2 className="w-2.5 h-2.5" />
                            <span>Game</span>
                          </>
                        ) : (
                          isBook ? 'Book' : isTv ? 'TV' : 'Movie'
                        )}
                      </span>
                      {isGame && item.source === 'igdb' && (
                        <span className="text-[10px] px-1.5 py-0.2 rounded font-semibold bg-violet-500/10 text-violet-300 border border-violet-500/25">
                          IGDB
                        </span>
                      )}
                      {isGame && item.source === 'cheapshark' && (
                        <span
                          className="text-[10px] px-1.5 py-0.2 rounded font-semibold bg-sky-500/15 text-sky-300 border border-sky-500/30"
                          title="Free zero-key PC catalog with minimal metadata"
                        >
                          CheapShark • PC Only
                        </span>
                      )}
                      {item.source === 'openlibrary' && searchTypeTab === 'book' && bookProvider === 'googlebooks' && (
                        <span className="text-[10px] px-1.5 py-0.2 rounded font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                          Open Library Fallback
                        </span>
                      )}
                      {item.source === 'openlibrary' && searchTypeTab === 'audiobook' && (
                        <span className="text-[10px] px-1.5 py-0.2 rounded font-semibold bg-sky-500/20 text-sky-300 border border-sky-500/30 flex items-center gap-1">
                          <BookOpen className="w-2.5 h-2.5" />
                          <span>Open Library Audio</span>
                        </span>
                      )}
                      {item.source === 'itunes' && !isAudio && (
                        <span className="text-[10px] px-1.5 py-0.2 rounded font-semibold bg-purple-500/15 text-purple-300 border border-purple-500/30 flex items-center gap-1">
                          Apple Books (eBook)
                        </span>
                      )}
                      {item.source === 'itunes' && isAudio && (
                        <span className="text-[10px] px-1.5 py-0.2 rounded font-semibold bg-purple-500/15 text-purple-300 border border-purple-500/30 flex items-center gap-1">
                          Apple Books Audio
                        </span>
                      )}
                      {item.totalDurationSeconds ? (
                        <span className="text-[10px] text-[var(--text-secondary)] font-mono">
                          {formatAudioDuration(item.totalDurationSeconds)}
                        </span>
                      ) : null}
                      {item.narrator ? (
                        <span className="text-[10px] text-[var(--text-secondary)] truncate max-w-xs">
                          • Narrated by {item.narrator}
                        </span>
                      ) : null}
                      {item.communityRating && (
                        <span className="flex items-center gap-1 px-1.5 py-0.2 rounded bg-[var(--bg-secondary)] border border-[var(--border-light)] text-[10px] font-bold text-[#ffd60a]" title={`Community Rating: ${item.communityRating} / 10${item.communityRatingCount ? ` (${item.communityRatingCount.toLocaleString()} votes)` : ''}`}>
                          <Star className="w-2.5 h-2.5 fill-[#ffd60a] text-[#ffd60a]" />
                          <span>{item.communityRating}</span>
                        </span>
                      )}
                    </div>

                    {isGame && (item.developer || (item.platforms && item.platforms.length > 0)) && (
                      <div className="flex items-center gap-1.5 flex-wrap mb-1">
                        {item.developer && (
                          <span className="text-[11px] font-medium text-[var(--text-secondary)] truncate max-w-[180px]">
                            {item.developer}
                          </span>
                        )}
                        {item.platforms && item.platforms.slice(0, 3).map(platform => (
                          <span
                            key={platform}
                            className="text-[9px] px-1.5 py-0.5 rounded bg-[var(--bg-tertiary)] text-[var(--text-secondary)] border border-[var(--border-light)] truncate max-w-[120px]"
                          >
                            {platform}
                          </span>
                        ))}
                        {item.platforms && item.platforms.length > 3 && (
                          <span className="text-[9px] text-[var(--text-secondary)] font-mono">
                            +{item.platforms.length - 3}
                          </span>
                        )}
                      </div>
                    )}

                    {item.overview && (
                      <p className="text-xs text-[var(--text-secondary)] line-clamp-2 leading-relaxed">
                        {item.overview}
                      </p>
                    )}
                  </div>

                  {/* Add Actions or In Library Button */}
                  <div className="flex items-center gap-2 shrink-0">
                    {existingMatch ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleToggleExistingPin(existingMatch)}
                          disabled={pinningId === existingMatch.id}
                          aria-pressed={Boolean(existingMatch.isPinned)}
                          aria-label={existingMatch.isPinned ? 'Unpin from top of library' : 'Pin to top of library'}
                          title={existingMatch.isPinned ? 'Pinned in library — click to unpin' : 'Pin to top of library'}
                          className={`p-1.5 rounded-lg border text-xs transition-all active:scale-95 disabled:opacity-50 cursor-pointer ${
                            existingMatch.isPinned
                              ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--accent)] shadow-sm'
                              : 'bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border-[var(--border-light)]'
                          }`}
                        >
                          <Pin className={`w-3.5 h-3.5 ${existingMatch.isPinned ? 'fill-current' : ''}`} />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            if (item.source === 'tmdb' && !existingMatch.tmdbId) {
                              await db.media.update(existingMatch.id, {
                                tmdbId: item.externalId,
                                ...(item.imdbId && !existingMatch.imdbId ? { imdbId: item.imdbId } : {}),
                                updatedAt: new Date().toISOString()
                              }).catch(() => {});
                              existingMatch.tmdbId = item.externalId;
                              if (item.imdbId && !existingMatch.imdbId) existingMatch.imdbId = item.imdbId;
                            }
                            if (item.source === 'igdb' && !existingMatch.igdbId) {
                              await db.media.update(existingMatch.id, {
                                igdbId: item.externalId,
                                updatedAt: new Date().toISOString()
                              }).catch(() => {});
                              existingMatch.igdbId = item.externalId;
                            }
                            if (onSelectExisting) onSelectExisting(existingMatch);
                            onClose();
                          }}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-950/80 hover:bg-emerald-900 text-emerald-400 hover:text-emerald-300 border border-emerald-800/60 text-xs font-bold transition-all active:scale-95 shadow-sm"
                          title="Already in library - click to open details"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>In Library</span>
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleAddMedia(item, 'watching')}
                          disabled={isAdding}
                          className="px-2.5 py-1.5 rounded-lg bg-[var(--accent)] hover:brightness-110 text-[var(--accent-fg)] text-xs font-semibold transition-all active:scale-95 disabled:opacity-50 flex items-center gap-1 shadow-sm"
                          title={isGame ? "Add to Currently Playing" : isAudio ? "Add to Currently Listening" : isBook ? "Add as Currently Reading" : "Add directly to Watching"}
                        >
                          {isAdding ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Plus className="w-3.5 h-3.5" />
                          )}
                          <span className="hidden sm:inline">{isGame ? 'Playing' : isAudio ? 'Listening' : isBook ? 'Reading' : 'Watching'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleAddMedia(item, 'plan_to_watch')}
                          disabled={isAdding}
                          className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] text-xs font-medium border border-[var(--border-light)] transition-all active:scale-95 disabled:opacity-50"
                          title={isGame ? "Add to Plan to Play" : isAudio ? "Add to Plan to Listen" : isBook ? "Add to Want to Read" : "Add to Plan to Watch"}
                        >
                          <span className="hidden sm:inline">{isGame ? 'Plan to Play' : isAudio ? 'Plan to Listen' : isBook ? 'Want to Read' : 'Watchlist'}</span>
                          <span className="sm:hidden">+</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleAddMedia(item, 'completed')}
                          disabled={isAdding}
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600 text-emerald-400 hover:text-white border border-emerald-500/40 text-xs font-semibold transition-all active:scale-95 disabled:opacity-50 flex items-center gap-1 shadow-sm"
                          title={isGame ? "Add as Completed" : isAudio ? "Add as Listened" : isBook ? "Add as Read" : "Add as Watched (Completed if ended, Caught Up if ongoing)"}
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">{isGame ? 'Completed' : isAudio ? 'Listened' : isBook ? 'Read' : 'Watched'}</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Nested Editions Accordion (Issue #25) */}
                {isBook && item.source === 'openlibrary' && (
                  <div className="mt-2.5 pt-2 border-t border-[var(--border-light)]/50">
                    <button
                      type="button"
                      onClick={() => handleToggleEditions(item)}
                      className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--accent-text)] hover:underline cursor-pointer"
                    >
                      <BookOpen className="w-3 h-3" />
                      <span>
                        {isExpanded
                          ? 'Hide Editions'
                          : `View Editions ${item.editionCount ? `(${item.editionCount} available)` : ''}`}
                      </span>
                      {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                    </button>

                    {isExpanded && (
                      <div className="mt-2.5 space-y-2">
                        {/* ISBN Search & Direct Lookup Bar */}
                        <div className="space-y-1.5 pt-0.5">
                          <div className="flex items-center gap-1.5">
                            <div className="relative flex-1">
                              <Search className="w-3 h-3 absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-400" />
                              <input
                                type="text"
                                aria-label={`Filter editions or lookup ISBN for ${item.title}`}
                                value={editionFilters[workId] || ''}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setEditionFilters(prev => ({ ...prev, [workId]: val }));
                                  setIsbnLookupNoticeWorkId(prev => ({ ...prev, [workId]: null }));
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleLookupIsbnForWork(item);
                                  }
                                }}
                                placeholder="Filter editions or lookup ISBN (e.g. 9780441172719)..."
                                className="w-full pl-7 pr-6 py-1 text-xs bg-[var(--bg-secondary)] border border-[var(--input-border)] rounded-lg text-[var(--text-primary)] placeholder-[var(--text-secondary)] focus:border-[var(--accent)]"
                              />
                              {editionFilters[workId] && (
                                <IconButton
                                  label="Clear edition filter"
                                  onClick={() => {
                                    setEditionFilters(prev => ({ ...prev, [workId]: '' }));
                                    setIsbnLookupNoticeWorkId(prev => ({ ...prev, [workId]: null }));
                                  }}
                                  className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-200 text-xs cursor-pointer"
                                >
                                  ✕
                                </IconButton>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => handleLookupIsbnForWork(item)}
                              disabled={isLookingUpIsbnWorkId === workId || !(editionFilters[workId] || '').trim()}
                              className="px-2.5 py-1 rounded-lg bg-[var(--accent)] hover:brightness-110 text-[var(--accent-fg)] text-[10px] font-semibold transition-all disabled:opacity-40 flex items-center gap-1 shrink-0 cursor-pointer shadow-xs"
                              title="Directly fetch edition by ISBN if not in initial list"
                            >
                              {isLookingUpIsbnWorkId === workId ? <Loader2 className="w-3 h-3 animate-spin" /> : <Search className="w-3 h-3" />}
                              <span>Lookup ISBN</span>
                            </button>
                          </div>

                          {isbnLookupNoticeWorkId[workId] && (
                            <p className={`text-[10px] flex items-center gap-1 ${
                              isbnLookupNoticeWorkId[workId]?.type === 'success' ? 'text-emerald-400' : 'text-amber-400'
                            }`}>
                              <span>{isbnLookupNoticeWorkId[workId]?.type === 'success' ? '✓' : '⚠'}</span>
                              <span>{isbnLookupNoticeWorkId[workId]?.text}</span>
                            </p>
                          )}
                        </div>

                        {isLoadingEditions && (
                          <div className="flex items-center gap-2 py-3 text-xs text-[var(--text-secondary)]">
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent-text)]" />
                            <span>Fetching editions from Open Library...</span>
                          </div>
                        )}

                        {!isLoadingEditions && filteredEditions.length === 0 && (
                          <div className="text-xs text-[var(--text-secondary)] py-1 space-y-0.5">
                            <p>{workFilter ? 'No editions match your filter.' : 'No alternate editions found. You can add the primary edition above.'}</p>
                            {workFilter && (
                              <p className="text-[10px] text-zinc-400">
                                Tip: Click "Lookup ISBN" above to fetch this specific edition directly from Open Library or Google Books.
                              </p>
                            )}
                          </div>
                        )}

                        {!isLoadingEditions && filteredEditions.length > 0 && (
                          <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                            {filteredEditions.map(ed => (
                              <div
                                key={ed.id}
                                className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-light)] hover:border-[var(--accent)]/40 transition-all text-xs"
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <div className="w-8 aspect-[2/3] rounded bg-zinc-800 overflow-hidden shrink-0 border border-[var(--border-light)]">
                                    {ed.coverUrl ? (
                                      <img src={ed.coverUrl} alt={ed.title} className="w-full h-full object-cover" />
                                    ) : (
                                      <div className="w-full h-full flex items-center justify-center text-[var(--text-tertiary)]">
                                        {ed.physicalFormat === 'Audiobook' ? <Headphones className="w-3.5 h-3.5" /> : <BookOpen className="w-3.5 h-3.5" />}
                                      </div>
                                    )}
                                  </div>
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span className="font-semibold text-[var(--text-primary)] truncate max-w-[200px] sm:max-w-xs">
                                        {ed.title}
                                      </span>
                                      <span className="text-[10px] px-1.5 py-0.2 rounded font-semibold bg-[var(--accent)]/15 text-[var(--accent-text)] capitalize flex items-center gap-1">
                                        {ed.physicalFormat === 'Audiobook' && <Headphones className="w-2.5 h-2.5" />}
                                        {ed.physicalFormat || 'Edition'}
                                      </span>
                                    </div>
                                    <div className="text-[11px] text-[var(--text-secondary)] flex items-center gap-2 flex-wrap mt-0.5 font-mono">
                                      {ed.totalDurationSeconds ? <span>{formatAudioDuration(ed.totalDurationSeconds)}</span> : ed.totalPages ? <span>{ed.totalPages} pages</span> : null}
                                      {ed.narrator ? <span>• Narrated by {ed.narrator}</span> : null}
                                      {ed.publishers?.[0] ? <span>• {ed.publishers[0]}</span> : null}
                                      {ed.year ? <span>({ed.year})</span> : null}
                                      {ed.isbn ? <span>ISBN: {ed.isbn}</span> : null}
                                    </div>
                                  </div>
                                </div>

                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    disabled={addingId === (ed.id || ed.key)}
                                    onClick={() => handleAddEdition(item, ed, 'watching')}
                                    className="px-2 py-1 rounded bg-[var(--accent)] hover:brightness-110 text-[var(--accent-fg)] text-[10px] font-bold transition-all disabled:opacity-50 cursor-pointer"
                                    title={ed.physicalFormat === 'Audiobook' ? "Add this edition to Currently Listening" : "Add this edition as Currently Reading"}
                                  >
                                    {addingId === (ed.id || ed.key) ? (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    ) : (
                                      ed.physicalFormat === 'Audiobook' ? 'Listening' : 'Reading'
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={addingId === (ed.id || ed.key)}
                                    onClick={() => handleAddEdition(item, ed, 'plan_to_watch')}
                                    className="px-2 py-1 rounded bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] text-[10px] font-medium border border-[var(--border-light)] transition-all disabled:opacity-50 cursor-pointer"
                                    title={ed.physicalFormat === 'Audiobook' ? "Add this edition to Plan to Listen" : "Add this edition to Want to Read"}
                                  >
                                    +
                                  </button>
                                  <button
                                    type="button"
                                    disabled={addingId === (ed.id || ed.key)}
                                    onClick={() => handleAddEdition(item, ed, 'completed')}
                                    aria-label={`Add ${ed.title} edition as Read`}
                                    className="p-1 rounded bg-emerald-600/20 hover:bg-emerald-600 text-emerald-400 hover:text-white border border-emerald-500/30 text-[10px] font-bold transition-all disabled:opacity-50 cursor-pointer"
                                    title="Add this edition as Read"
                                  >
                                    <Check className="w-3 h-3" aria-hidden="true" />
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
    </ModalDialog>
  );
}
