import React from 'react';
import {
  Search,
  SlidersHorizontal,
  Film,
  Tv,
  Play,
  CheckCircle,
  CheckCheck,
  Clock,
  XCircle,
  PauseCircle,
  X,
  Folder,
  FolderPlus,
  BookOpen,
  Headphones,
  LayoutGrid,
  List,
  Calendar,
  Pin,
  Gamepad2,
  type LucideIcon
} from 'lucide-react';
import type { CustomList, ViewMode, GridDensity, GridColumns, UpcomingFilter, BookFormatFilter } from '../types';
import { IconButton } from './ui/IconButton';
import { FormField } from './ui/FormField';
import { SelectField } from './ui/SelectField';

interface StatusTab {
  key: string;
  label: string;
  icon: LucideIcon | null;
}

const STATUS_TABS: StatusTab[] = [
  { key: 'all', label: 'All Items', icon: null },
  { key: 'watching', label: 'Watching', icon: Play },
  { key: 'caught_up', label: 'Caught Up', icon: CheckCheck },
  { key: 'plan_to_watch', label: 'Plan to Watch', icon: Clock },
  { key: 'completed', label: 'Completed', icon: CheckCircle },
  { key: 'on_hold', label: 'On Hold', icon: PauseCircle },
  { key: 'dropped', label: 'Dropped', icon: XCircle },
];

export interface FilterBarProps {
  statusFilter: string;
  onStatusChange: (status: string) => void;
  typeFilter: string;
  onTypeChange: (type: string) => void;
  bookFormatFilter?: BookFormatFilter;
  onBookFormatChange?: (format: BookFormatFilter) => void;
  bookCounts?: { all: number; reading: number; audiobook: number };
  listFilter?: string;
  onListChange?: (listName: string) => void;
  customLists?: CustomList[];
  onOpenListManager?: () => void;
  librarySearch: string;
  onLibrarySearchChange: (search: string) => void;
  sortBy: string;
  onSortChange: (sortBy: string) => void;
  itemCounts?: Record<string, number>;
  viewMode?: ViewMode;
  onViewModeChange?: (mode: ViewMode) => void;
  gridDensity?: GridDensity;
  onGridDensityChange?: (density: GridDensity) => void;
  gridColumns?: GridColumns;
  onGridColumnsChange?: (cols: GridColumns) => void;
  upcomingFilter?: UpcomingFilter;
  onUpcomingFilterChange?: (filter: UpcomingFilter) => void;
  upcomingDays?: number;
  showPinnedView?: boolean;
  onTogglePinnedView?: () => void;
  pinnedCount?: number;
  studioFilter?: string;
  onStudioChange?: (studio: string) => void;
  availableStudios?: string[];
  gamePlatformFilter?: string;
  onGamePlatformChange?: (platform: string) => void;
  availableGamePlatforms?: string[];
  gameModeFilter?: string;
  onGameModeChange?: (mode: string) => void;
  gamePlaytimeFilter?: string;
  onGamePlaytimeChange?: (playtime: string) => void;
}

export default function FilterBar({
  statusFilter,
  onStatusChange,
  typeFilter,
  onTypeChange,
  bookFormatFilter = 'all',
  onBookFormatChange,
  bookCounts,
  listFilter = 'all',
  onListChange,
  customLists = [],
  onOpenListManager,
  librarySearch,
  onLibrarySearchChange,
  sortBy,
  onSortChange,
  itemCounts = {},
  viewMode = 'grid',
  onViewModeChange,
  gridDensity = 'comfortable',
  onGridDensityChange,
  gridColumns = 'auto',
  onGridColumnsChange,
  upcomingFilter = 'show_all',
  onUpcomingFilterChange,
  upcomingDays = 7,
  showPinnedView = true,
  onTogglePinnedView,
  pinnedCount = 0,
  studioFilter = 'all',
  onStudioChange,
  availableStudios = [],
  gamePlatformFilter = 'all',
  onGamePlatformChange,
  availableGamePlatforms = [],
  gameModeFilter = 'all',
  onGameModeChange,
  gamePlaytimeFilter = 'all',
  onGamePlaytimeChange
}: FilterBarProps): React.JSX.Element {
  const isBookMode = typeFilter === 'book';
  const isTvMode = typeFilter === 'tv';
  const isMovieMode = typeFilter === 'movie';
  const isGameMode = typeFilter === 'game';

  let statusTabs: StatusTab[];
  if (isBookMode) {
    if (bookFormatFilter === 'audiobook') {
      statusTabs = [
        { key: 'all', label: 'All Audiobooks', icon: null },
        { key: 'watching', label: 'Listening', icon: Headphones },
        { key: 'plan_to_watch', label: 'Plan to Listen', icon: Clock },
        { key: 'completed', label: 'Finished', icon: CheckCircle },
        { key: 'on_hold', label: 'On Hold', icon: PauseCircle },
        { key: 'dropped', label: 'Did Not Finish', icon: XCircle },
      ];
    } else if (bookFormatFilter === 'reading') {
      statusTabs = [
        { key: 'all', label: 'All Print/E-Books', icon: null },
        { key: 'watching', label: 'Reading', icon: BookOpen },
        { key: 'plan_to_watch', label: 'Plan to Read', icon: Clock },
        { key: 'completed', label: 'Read', icon: CheckCircle },
        { key: 'on_hold', label: 'On Hold', icon: PauseCircle },
        { key: 'dropped', label: 'Did Not Finish', icon: XCircle },
      ];
    } else {
      statusTabs = [
        { key: 'all', label: 'All Books', icon: null },
        { key: 'watching', label: 'Reading / Listening', icon: BookOpen },
        { key: 'plan_to_watch', label: 'Plan to Read / Listen', icon: Clock },
        { key: 'completed', label: 'Finished / Read', icon: CheckCircle },
        { key: 'on_hold', label: 'On Hold', icon: PauseCircle },
        { key: 'dropped', label: 'Did Not Finish', icon: XCircle },
      ];
    }
  } else if (isTvMode) {
    statusTabs = [
      { key: 'all', label: 'All TV', icon: null },
      { key: 'watching', label: 'Watching', icon: Play },
      { key: 'caught_up', label: 'Caught Up', icon: CheckCheck },
      { key: 'plan_to_watch', label: 'Plan to Watch', icon: Clock },
      { key: 'completed', label: 'Completed', icon: CheckCircle },
      { key: 'on_hold', label: 'On Hold', icon: PauseCircle },
      { key: 'dropped', label: 'Dropped', icon: XCircle },
    ];
  } else if (isMovieMode) {
    statusTabs = [
      { key: 'all', label: 'All Movies', icon: null },
      { key: 'watching', label: 'Watching', icon: Play },
      { key: 'plan_to_watch', label: 'Plan to Watch', icon: Clock },
      { key: 'completed', label: 'Completed', icon: CheckCircle },
      { key: 'on_hold', label: 'On Hold', icon: PauseCircle },
      { key: 'dropped', label: 'Dropped', icon: XCircle },
    ];
  } else if (isGameMode) {
    statusTabs = [
      { key: 'all', label: 'All Games', icon: null },
      { key: 'watching', label: 'Playing', icon: Gamepad2 },
      { key: 'plan_to_watch', label: 'Plan to Play', icon: Clock },
      { key: 'completed', label: 'Completed', icon: CheckCircle },
      { key: 'on_hold', label: 'On Hold', icon: PauseCircle },
      { key: 'dropped', label: 'Dropped', icon: XCircle },
    ];
  } else {
    // Mixed media ("All Items")
    statusTabs = [
      { key: 'all', label: 'All Items', icon: null },
      { key: 'watching', label: 'Watching / Reading', icon: Play },
      { key: 'caught_up', label: 'Caught Up', icon: CheckCheck },
      { key: 'plan_to_watch', label: 'Plan to Watch / Read', icon: Clock },
      { key: 'completed', label: 'Completed / Read', icon: CheckCircle },
      { key: 'on_hold', label: 'On Hold', icon: PauseCircle },
      { key: 'dropped', label: 'Dropped', icon: XCircle },
    ];
  }

  return (
    <div className={`flex flex-col ${gridDensity === 'compact' ? 'gap-2 mb-3.5' : 'gap-3.5 mb-6'}`}>
      {/* Status Filter Tabs (Apple Segmented Pill Style) */}
      <div
        role="group"
        aria-label="Filter by status"
        className="flex flex-wrap items-center gap-1.5 min-w-0"
      >
        {statusTabs.map(tab => {
          const count = itemCounts[tab.key] ?? 0;
          const isActive = statusFilter === tab.key;
          const Icon = tab.icon;

          return (
            <button
              key={tab.key}
              type="button"
              aria-pressed={isActive}
              onClick={() => onStatusChange(tab.key)}
              className={`min-h-6 flex items-center gap-1.5 rounded-xl font-semibold whitespace-nowrap transition-all select-none border ${
                gridDensity === 'compact' ? 'px-2.5 py-1 text-[11px]' : 'px-3.5 py-1.5 text-xs'
              } ${
                isActive
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--accent)] shadow-md shadow-[var(--accent)]/20'
                  : 'bg-[var(--card-bg)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] border-[var(--border-light)]'
              }`}
            >
              {Icon && <Icon className={gridDensity === 'compact' ? 'w-3 h-3' : 'w-3.5 h-3.5'} />}
              <span>{tab.label}</span>
              <span
                className={`text-[11px] px-1.5 py-0.2 rounded-full font-mono ${
                  isActive ? 'bg-black/20 text-white' : 'bg-[var(--bg-tertiary)] text-[var(--text-secondary)]'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Row 2: Content Type, Folders, Search, and Sorting */}
      <div className="flex flex-col md:flex-row flex-wrap items-stretch md:items-center justify-between gap-2.5 min-w-0">
        {/* Left: Media Type capsule selector & Folder selector */}
        <div className="flex items-center gap-2 flex-wrap min-w-0">
          {/* Type Capsule Slider (App Directory Style) */}
          <div
            role="group"
            aria-label="Filter by media type"
            className="flex flex-wrap items-center gap-0.5 p-1 bg-[var(--bg-tertiary)] border border-[var(--border-light)] rounded-xl w-fit"
          >
            <button
              type="button"
              aria-pressed={typeFilter === 'all'}
              onClick={() => onTypeChange('all')}
              className={`min-h-6 px-3 py-1 rounded-lg text-xs font-semibold transition-all ${
                typeFilter === 'all'
                  ? 'bg-[var(--card-bg)] text-[var(--text-primary)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              All Types
            </button>
            <button
              type="button"
              aria-pressed={typeFilter === 'tv'}
              onClick={() => onTypeChange('tv')}
              className={`min-h-6 flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition-all ${
                typeFilter === 'tv'
                  ? 'bg-[var(--card-bg)] text-[var(--accent-text)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Tv className="w-3.5 h-3.5" aria-hidden="true" />
              <span>TV Shows</span>
            </button>
            <button
              type="button"
              aria-pressed={typeFilter === 'movie'}
              onClick={() => onTypeChange('movie')}
              className={`min-h-6 flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition-all ${
                typeFilter === 'movie'
                  ? 'bg-[var(--card-bg)] text-[var(--accent-text)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Film className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Movies</span>
            </button>
            <button
              type="button"
              aria-pressed={typeFilter === 'book'}
              onClick={() => onTypeChange('book')}
              className={`min-h-6 flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition-all ${
                typeFilter === 'book'
                  ? 'bg-[var(--card-bg)] text-[var(--accent-text)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Books</span>
            </button>
            <button
              type="button"
              aria-pressed={typeFilter === 'game'}
              onClick={() => onTypeChange('game')}
              className={`min-h-6 flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition-all ${
                typeFilter === 'game'
                  ? 'bg-[var(--card-bg)] text-[var(--accent-text)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Gamepad2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Games</span>
            </button>
          </div>

          {/* Sub-format filter for Books: All Books / Reading / Audiobooks (Issue #38) */}
          {isBookMode && onBookFormatChange && (
            <div
              role="group"
              aria-label="Filter by book format"
              className="flex flex-wrap items-center gap-0.5 p-1 bg-[var(--bg-tertiary)] border border-[var(--border-light)] rounded-xl w-fit"
            >
              <button
                type="button"
                aria-pressed={bookFormatFilter === 'all'}
                onClick={() => onBookFormatChange('all')}
                className={`min-h-6 flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  bookFormatFilter === 'all'
                    ? 'bg-[var(--card-bg)] text-[var(--accent-text)] shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span>All Books</span>
                {bookCounts?.all !== undefined && (
                  <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                    bookFormatFilter === 'all' ? 'bg-[var(--accent)]/15 text-[var(--accent-text)]' : 'bg-[var(--bg-primary)] text-[var(--text-tertiary)]'
                  }`}>
                    {bookCounts.all}
                  </span>
                )}
              </button>
              <button
                type="button"
                aria-pressed={bookFormatFilter === 'reading'}
                onClick={() => onBookFormatChange('reading')}
                className={`min-h-6 flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  bookFormatFilter === 'reading'
                    ? 'bg-[var(--card-bg)] text-[var(--accent-text)] shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Reading</span>
                {bookCounts?.reading !== undefined && (
                  <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                    bookFormatFilter === 'reading' ? 'bg-[var(--accent)]/15 text-[var(--accent-text)]' : 'bg-[var(--bg-primary)] text-[var(--text-tertiary)]'
                  }`}>
                    {bookCounts.reading}
                  </span>
                )}
              </button>
              <button
                type="button"
                aria-pressed={bookFormatFilter === 'audiobook'}
                onClick={() => onBookFormatChange('audiobook')}
                className={`min-h-6 flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  bookFormatFilter === 'audiobook'
                    ? 'bg-[var(--card-bg)] text-[var(--accent-text)] shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Headphones className="w-3.5 h-3.5" />
                <span>Audiobooks</span>
                {bookCounts?.audiobook !== undefined && (
                  <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                    bookFormatFilter === 'audiobook' ? 'bg-[var(--accent)]/15 text-[var(--accent-text)]' : 'bg-[var(--bg-primary)] text-[var(--text-tertiary)]'
                  }`}>
                    {bookCounts.audiobook}
                  </span>
                )}
              </button>
            </div>
          )}

          {/* Folder / Custom List Filter */}
          {onListChange && (
            <SelectField
              label="Filter by folder"
              srOnlyLabel
              wrapperClassName="flex items-center gap-1.5 bg-[var(--bg-tertiary)] border border-[var(--input-border)] rounded-xl px-2.5 py-1 text-xs focus-ring-within"
              leadingIcon={<Folder className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" aria-hidden="true" />}
              value={listFilter}
              onChange={(e) => {
                if (e.target.value === '__manage__') {
                  if (onOpenListManager) onOpenListManager();
                } else {
                  onListChange(e.target.value);
                }
              }}
              className="bg-transparent text-[var(--text-primary)] text-xs cursor-pointer"
            >
              <option value="all" className="bg-[var(--card-bg)]">All Folders</option>
              {customLists.map(l => (
                <option key={l.id} value={l.name} className="bg-[var(--card-bg)]">
                  📁 {l.name}
                </option>
              ))}
              <option value="__manage__" className="bg-[var(--card-bg)] text-[var(--accent-text)] font-semibold">
                ⚙️ Manage Folders...
              </option>
            </SelectField>
          )}

          {/* Pinned View Toggle Button (Issue #47) */}
          {onTogglePinnedView && (
            <button
              type="button"
              aria-pressed={showPinnedView}
              onClick={onTogglePinnedView}
              title="Show / hide pinned items at top of library"
              className={`min-h-6 flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                showPinnedView
                  ? 'bg-[var(--accent-bg)] border-[var(--accent)]/50 text-[var(--accent-text)] shadow-xs'
                  : 'bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] border-[var(--border-light)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Pin className={`w-3.5 h-3.5 ${showPinnedView ? 'fill-current text-[var(--accent-text)]' : ''}`} />
              <span>Pinned</span>
              {pinnedCount !== undefined && (
                <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono font-bold ${
                  showPinnedView
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                    : 'bg-[var(--bg-primary)] text-[var(--text-tertiary)]'
                }`}>
                  {pinnedCount}
                </span>
              )}
            </button>
          )}
        </div>

        {/* Right: Search in library & Sort dropdown */}
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <FormField label="Filter library" srOnlyLabel wrapperClassName="relative flex-1 sm:w-56 min-w-0">
            {(id) => (
              <>
                <Search className="w-3.5 h-3.5 text-[var(--text-secondary)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                <input
                  id={id}
                  type="text"
                  value={librarySearch}
                  onChange={(e) => onLibrarySearchChange(e.target.value)}
                  placeholder="Filter library..."
                  className="w-full pl-8 pr-8 py-1.5 bg-[var(--input-bg)] border border-[var(--input-border)] rounded-xl text-xs text-[var(--text-primary)] placeholder-[var(--text-secondary)] focus:border-[var(--input-focus)] transition-all"
                />
                {librarySearch && (
                  <IconButton
                    label="Clear library filter"
                    title="Clear filter"
                    onClick={() => onLibrarySearchChange('')}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-6 min-h-6 flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs rounded-full"
                  >
                    <X className="w-3 h-3" aria-hidden="true" />
                  </IconButton>
                )}
              </>
            )}
          </FormField>

          <SelectField
            label="Sort library by"
            srOnlyLabel
            wrapperClassName="flex items-center gap-1.5 bg-[var(--card-bg)] border border-[var(--input-border)] rounded-xl px-2.5 py-1 text-xs text-[var(--text-secondary)] focus-ring-within"
            leadingIcon={<SlidersHorizontal className="w-3.5 h-3.5 text-[var(--text-secondary)]" aria-hidden="true" />}
            value={sortBy}
            onChange={(e) => onSortChange(e.target.value)}
            className="bg-transparent text-[var(--text-primary)] text-xs cursor-pointer"
          >
            <option value="updated" className="bg-[var(--card-bg)]">Recently Updated</option>
            <option value="release_desc" className="bg-[var(--card-bg)]">Premiere Date (Newest)</option>
            <option value="release_asc" className="bg-[var(--card-bg)]">Premiere Date (Oldest)</option>
            <option value="last_aired_desc" className="bg-[var(--card-bg)]">Last Aired (Most Recent)</option>
            <option value="last_aired_asc" className="bg-[var(--card-bg)]">Last Aired (Oldest)</option>
            <option value="title" className="bg-[var(--card-bg)]">Title (A-Z)</option>
            <option value="rating" className="bg-[var(--card-bg)]">Highest Rating</option>
            <option value="progress" className="bg-[var(--card-bg)]">Watch Progress</option>
          </SelectField>

          {onStudioChange && availableStudios.length > 0 && (
            <SelectField
              label="Filter by studio or network"
              srOnlyLabel
              wrapperClassName="flex items-center gap-1.5 bg-[var(--card-bg)] border border-[var(--input-border)] rounded-xl px-2.5 py-1 text-xs text-[var(--text-secondary)] focus-ring-within max-w-[190px]"
              value={studioFilter}
              onChange={(e) => onStudioChange(e.target.value)}
              className="bg-transparent text-[var(--text-primary)] text-xs cursor-pointer truncate"
            >
              <option value="all" className="bg-[var(--card-bg)]">All Studios</option>
              {availableStudios.map((studio) => (
                <option key={studio} value={studio} className="bg-[var(--card-bg)]">
                  {studio}
                </option>
              ))}
            </SelectField>
          )}

          {isGameMode && onGamePlatformChange && availableGamePlatforms.length > 0 && (
            <SelectField
              label="Filter games by platform"
              srOnlyLabel
              wrapperClassName="flex items-center gap-1.5 bg-[var(--card-bg)] border border-[var(--input-border)] rounded-xl px-2.5 py-1 text-xs text-[var(--text-secondary)] focus-ring-within max-w-[180px]"
              value={gamePlatformFilter}
              onChange={(e) => onGamePlatformChange(e.target.value)}
              className="bg-transparent text-[var(--text-primary)] text-xs cursor-pointer truncate"
            >
              <option value="all" className="bg-[var(--card-bg)]">All Platforms</option>
              {availableGamePlatforms.map((plat) => (
                <option key={plat} value={plat} className="bg-[var(--card-bg)]">
                  {plat}
                </option>
              ))}
            </SelectField>
          )}

          {isGameMode && onGameModeChange && (
            <SelectField
              label="Filter games by play mode"
              srOnlyLabel
              wrapperClassName="flex items-center gap-1.5 bg-[var(--card-bg)] border border-[var(--input-border)] rounded-xl px-2.5 py-1 text-xs text-[var(--text-secondary)] focus-ring-within"
              value={gameModeFilter}
              onChange={(e) => onGameModeChange(e.target.value)}
              className="bg-transparent text-[var(--text-primary)] text-xs cursor-pointer"
            >
              <option value="all" className="bg-[var(--card-bg)]">All Modes</option>
              <option value="singleplayer" className="bg-[var(--card-bg)]">Single-player</option>
              <option value="coop" className="bg-[var(--card-bg)]">Co-op</option>
              <option value="multiplayer" className="bg-[var(--card-bg)]">Multiplayer</option>
            </SelectField>
          )}

          {isGameMode && onGamePlaytimeChange && (
            <SelectField
              label="Filter games by playtime length"
              srOnlyLabel
              wrapperClassName="flex items-center gap-1.5 bg-[var(--card-bg)] border border-[var(--input-border)] rounded-xl px-2.5 py-1 text-xs text-[var(--text-secondary)] focus-ring-within"
              value={gamePlaytimeFilter}
              onChange={(e) => onGamePlaytimeChange(e.target.value)}
              className="bg-transparent text-[var(--text-primary)] text-xs cursor-pointer"
            >
              <option value="all" className="bg-[var(--card-bg)]">Any Length</option>
              <option value="short" className="bg-[var(--card-bg)]">&lt; 10h</option>
              <option value="medium" className="bg-[var(--card-bg)]">10–30h</option>
              <option value="long" className="bg-[var(--card-bg)]">30–60h</option>
              <option value="epic" className="bg-[var(--card-bg)]">60h+</option>
            </SelectField>
          )}
        </div>
      </div>

      {/* Row 3: Upcoming Releases Timeline & Layout / View Controls */}
      <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center justify-between gap-2.5 pt-2 border-t border-[var(--border-light)]/50 min-w-0">
        {/* Left: 3-Tier Upcoming Releases Filter (Issue #40) */}
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {onUpcomingFilterChange && (
            <div
              role="group"
              aria-label="Release schedule filter"
              className="flex flex-wrap items-center gap-0.5 bg-[var(--card-bg)] border border-[var(--border-light)] rounded-xl p-0.5 text-xs"
            >
              <span className="text-[10px] font-semibold text-[var(--text-secondary)] px-2 hidden sm:inline">Schedule:</span>
              <button
                type="button"
                aria-pressed={upcomingFilter === 'show_all'}
                onClick={() => onUpcomingFilterChange('show_all')}
                className={`min-h-6 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all ${
                  upcomingFilter === 'show_all'
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
                title="Show all library items including future releases"
              >
                All Releases
              </button>
              <button
                type="button"
                aria-pressed={upcomingFilter === 'next_n_days'}
                onClick={() => onUpcomingFilterChange('next_n_days')}
                className={`min-h-6 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all ${
                  upcomingFilter === 'next_n_days'
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
                title={`Show upcoming items releasing in next ${upcomingDays} days`}
              >
                Next {upcomingDays}d
              </button>
              <button
                type="button"
                aria-pressed={upcomingFilter === 'hide_all'}
                onClick={() => onUpcomingFilterChange('hide_all')}
                className={`min-h-6 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all ${
                  upcomingFilter === 'hide_all'
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
                title="Hide all unreleased and upcoming titles"
              >
                Hide Upcoming
              </button>
            </div>
          )}
        </div>

        {/* Right: Grid Density, Columns Per Row & View Switcher */}
        <div className="flex items-center gap-2 flex-wrap justify-end min-w-0">
          {/* Grid Density Toggle (Comfortable vs Compact) */}
          {viewMode === 'grid' && onGridDensityChange && (
            <div
              role="group"
              aria-label="Grid density"
              className="flex flex-wrap items-center gap-0.5 bg-[var(--card-bg)] border border-[var(--border-light)] rounded-xl p-0.5 text-xs"
            >
              <button
                type="button"
                aria-pressed={gridDensity === 'comfortable'}
                onClick={() => onGridDensityChange('comfortable')}
                className={`min-h-6 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all ${
                  gridDensity === 'comfortable'
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
                title="Comfortable spacious view"
              >
                Comfortable
              </button>
              <button
                type="button"
                aria-pressed={gridDensity === 'compact'}
                onClick={() => onGridDensityChange('compact')}
                className={`min-h-6 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all ${
                  gridDensity === 'compact'
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
                title="Compact dense view (fits 12+ cards)"
              >
                Compact
              </button>
            </div>
          )}

          {/* Columns Per Row Selector (Issue #31) */}
          {viewMode === 'grid' && onGridColumnsChange && (
            <div
              role="group"
              aria-label="Grid columns per row"
              className="flex flex-wrap items-center gap-0.5 bg-[var(--card-bg)] border border-[var(--border-light)] rounded-xl p-0.5 text-xs"
            >
              <span className="text-[10px] font-semibold text-[var(--text-secondary)] px-1.5 hidden xs:inline">Cols:</span>
              {(['auto', '4', '5', '6', '7', '8'] as GridColumns[]).map((col) => (
                <button
                  key={col}
                  type="button"
                  aria-pressed={gridColumns === col}
                  onClick={() => onGridColumnsChange(col)}
                  className={`min-w-6 min-h-6 flex items-center justify-center px-2 py-1 rounded-lg text-[11px] font-semibold transition-all ${
                    gridColumns === col
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                  title={col === 'auto' ? 'Automatic responsive columns' : `${col} cards per row`}
                >
                  {col === 'auto' ? 'Auto' : col}
                </button>
              ))}
            </div>
          )}

          {/* View Mode Switcher (Grid vs List) */}
          {onViewModeChange && (
            <div
              role="group"
              aria-label="View mode"
              className="flex items-center gap-0.5 bg-[var(--card-bg)] border border-[var(--border-light)] rounded-xl p-0.5 text-xs"
            >
              <IconButton
                label="Grid View"
                onClick={() => onViewModeChange('grid')}
                aria-pressed={viewMode === 'grid'}
                className={`min-w-6 min-h-6 flex items-center justify-center p-1 rounded-lg transition-all ${
                  viewMode === 'grid'
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
              </IconButton>
              <IconButton
                label="Compact List View"
                onClick={() => onViewModeChange('list')}
                aria-pressed={viewMode === 'list'}
                className={`min-w-6 min-h-6 flex items-center justify-center p-1 rounded-lg transition-all ${
                  viewMode === 'list'
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <List className="w-3.5 h-3.5" aria-hidden="true" />
              </IconButton>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
