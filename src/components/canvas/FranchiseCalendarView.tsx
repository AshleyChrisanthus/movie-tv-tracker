import React, { useMemo, useState, useEffect } from 'react';
import {
  CalendarDays,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Search,
  Film,
  Tv,
  BookOpen,
  Gamepad2,
  Check,
  GitMerge,
  Sparkles,
  Plus,
  Star
} from 'lucide-react';
import {
  groupCanvasNodesByYearAndMonth,
  buildMonthGrid,
  findDefaultCalendarFocus,
  getSeasonBadgePalette,
  MONTH_NAMES,
  type CalendarMediaEntry
} from '../../utils/canvasCalendar';
import type { CanvasNode, CanvasNodeData } from '../../types';

export interface FranchiseCalendarViewProps {
  nodes: CanvasNode[];
  boardName: string;
  onInspectNode: (data: CanvasNodeData) => void;
  onOpenQuickAdd: () => void;
}

type CalendarSubMode = 'month' | 'timeline';
type CalendarFilter = 'all' | 'movie' | 'tv' | 'game' | 'crossover' | 'unwatched';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const statusBadgeStyles: Record<string, { label: string; cls: string }> = {
  completed: { label: 'Watched', cls: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30' },
  caught_up: { label: 'Caught Up', cls: 'bg-indigo-500/15 text-indigo-400 border-indigo-500/30' },
  watching: { label: 'Watching', cls: 'bg-blue-500/15 text-blue-400 border-blue-500/30' },
  plan_to_watch: { label: 'Plan to Watch', cls: 'bg-amber-500/15 text-amber-400 border-amber-500/30' },
  on_hold: { label: 'On Hold', cls: 'bg-orange-500/15 text-orange-400 border-orange-500/30' },
  dropped: { label: 'Dropped', cls: 'bg-rose-500/15 text-rose-400 border-rose-500/30' }
};

function isWatchedStatus(status?: string): boolean {
  return status === 'completed' || status === 'caught_up';
}

export const FranchiseCalendarView: React.FC<FranchiseCalendarViewProps> = ({
  nodes,
  boardName,
  onInspectNode,
  onOpenQuickAdd
}) => {
  const [subMode, setSubMode] = useState<CalendarSubMode>('month');
  const [filter, setFilter] = useState<CalendarFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTimelineYear, setSelectedTimelineYear] = useState<number | 'all'>('all');
  const [showUndated, setShowUndated] = useState(true);

  // Filter media nodes
  const filteredNodes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return nodes.filter((node) => {
      if (!node || !node.data) return false;
      if (node.type === 'groupNode' || node.data.type === 'group' || node.data.type === 'note') {
        return false;
      }

      if (filter === 'movie' && node.data.type !== 'movie') return false;
      if (filter === 'tv' && node.data.type !== 'tv') return false;
      if (filter === 'game' && node.data.type !== 'game') return false;
      if (filter === 'crossover') {
        const universes = Array.isArray(node.data.universes) ? node.data.universes : [];
        if (!node.data.isCrossover && universes.length < 2) return false;
      }
      if (filter === 'unwatched' && isWatchedStatus(node.data.status)) return false;

      if (q) {
        const haystack = [
          node.data.title || '',
          node.data.seriesTitle || '',
          node.data.seasonName || '',
          typeof node.data.seasonNumber === 'number' && node.data.seasonNumber > 0
            ? `s${node.data.seasonNumber} season ${node.data.seasonNumber}`
            : ''
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [nodes, filter, searchQuery]);

  const timeline = useMemo(() => groupCanvasNodesByYearAndMonth(filteredNodes), [filteredNodes]);

  const defaultFocus = useMemo(() => findDefaultCalendarFocus(timeline), [timeline]);
  const [focusedYear, setFocusedYear] = useState<number>(defaultFocus.year);
  const [focusedMonth, setFocusedMonth] = useState<number>(defaultFocus.month);

  // Re-focus when board or filtered dataset changes and current focus has no items or board switched
  useEffect(() => {
    setFocusedYear(defaultFocus.year);
    setFocusedMonth(defaultFocus.month);
    setSelectedTimelineYear('all');
  }, [boardName, defaultFocus.year, defaultFocus.month]);

  const currentYearBucket = useMemo(
    () => timeline.years.find((y) => y.year === focusedYear) || null,
    [timeline.years, focusedYear]
  );

  const focusedMonthItems = useMemo<CalendarMediaEntry[]>(() => {
    if (!currentYearBucket) return [];
    return currentYearBucket.months.find((m) => m.month === focusedMonth)?.items || [];
  }, [currentYearBucket, focusedMonth]);

  const monthGridCells = useMemo(
    () => buildMonthGrid(focusedYear, focusedMonth, focusedMonthItems),
    [focusedYear, focusedMonth, focusedMonthItems]
  );

  const visibleTimelineYears = useMemo(() => {
    if (selectedTimelineYear === 'all') return timeline.years;
    return timeline.years.filter((y) => y.year === selectedTimelineYear);
  }, [timeline.years, selectedTimelineYear]);

  const handleStepMonth = (delta: number) => {
    let m = focusedMonth + delta;
    let y = focusedYear;
    if (m < 0) {
      m = 11;
      y -= 1;
    } else if (m > 11) {
      m = 0;
      y += 1;
    }
    setFocusedYear(y);
    setFocusedMonth(m);
  };

  const handleJumpFirst = () => {
    if (timeline.years.length === 0) return;
    const firstY = timeline.years[0];
    setFocusedYear(firstY.year);
    setFocusedMonth(firstY.months[0].month);
  };

  const handleJumpLatest = () => {
    if (timeline.years.length === 0) return;
    const lastY = timeline.years[timeline.years.length - 1];
    setFocusedYear(lastY.year);
    setFocusedMonth(lastY.months[lastY.months.length - 1].month);
  };

  const totalMediaCount = timeline.totalDated + timeline.totalUndated;

  if (nodes.length === 0) {
    return (
      <div className="flex-1 min-h-0 flex flex-col items-center justify-center p-6 text-center">
        <div className="w-16 h-16 rounded-3xl bg-[var(--accent)]/10 border border-[var(--accent)]/20 flex items-center justify-center text-[var(--accent-text)] mb-4">
          <CalendarDays className="w-8 h-8" />
        </div>
        <h3 className="text-lg font-bold text-[var(--text-primary)] mb-1">
          No Releases on This Board Yet
        </h3>
        <p className="text-xs text-[var(--text-secondary)] max-w-md mb-6 leading-relaxed">
          Import a Franchise JSON (such as the complete MCU board) or add movies and TV shows to plot every release on the calendar.
        </p>
        <button
          type="button"
          onClick={onOpenQuickAdd}
          className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--accent)] hover:brightness-110 text-[var(--accent-fg)] text-xs font-bold shadow-lg shadow-[var(--accent)]/30 transition-all active:scale-95"
        >
          <Plus className="w-4 h-4" />
          <span>Add Media or Import Series</span>
        </button>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-4 py-4 md:px-6">
      <div className="max-w-7xl mx-auto space-y-4">
        {/* Calendar Sub-Toolbar */}
        <div className="rui-card p-3 rounded-2xl bg-[var(--bg-secondary)]/85 border border-[var(--border-light)] backdrop-blur-md flex flex-wrap items-center justify-between gap-3">
          {/* Sub-mode Switcher: Month Calendar vs Year Timeline */}
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center p-1 rounded-xl bg-[var(--bg-tertiary)] border border-[var(--border-light)]">
              <button
                type="button"
                onClick={() => setSubMode('month')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                  subMode === 'month'
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <CalendarDays className="w-3.5 h-3.5" />
                <span>Month Calendar</span>
              </button>
              <button
                type="button"
                onClick={() => setSubMode('timeline')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                  subMode === 'timeline'
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <CalendarRange className="w-3.5 h-3.5" />
                <span>Year Timeline</span>
              </button>
            </div>

            <span className="text-[11px] font-semibold text-[var(--text-secondary)] px-2">
              {timeline.totalDated} dated{timeline.totalUndated > 0 ? ` • ${timeline.totalUndated} TBA` : ''}
            </span>
          </div>

          {/* Filter Pills + Search */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 flex-wrap">
              {(
                [
                  ['all', 'All'],
                  ['movie', 'Movies'],
                  ['tv', 'TV Shows'],
                  ['game', 'Games'],
                  ['crossover', 'Crossovers'],
                  ['unwatched', 'Unwatched']
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all ${
                    filter === key
                      ? 'bg-[var(--accent)]/15 text-[var(--accent-text)] border-[var(--accent)]/40'
                      : 'bg-[var(--bg-tertiary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border-[var(--border-light)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-2 text-[var(--text-tertiary)] pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter titles..."
                className="pl-8 pr-3 py-1 rounded-xl bg-[var(--input-bg)] border border-[var(--input-border)] focus:border-[var(--accent)] text-xs text-[var(--text-primary)] w-40 sm:w-48"
              />
            </div>
          </div>
        </div>

        {/* Empty filter result */}
        {totalMediaCount === 0 && (
          <div className="p-8 rounded-2xl bg-[var(--bg-secondary)]/70 border border-[var(--border-light)] text-center text-xs text-[var(--text-secondary)]">
            No items match your current filter on this board.
          </div>
        )}

        {/* MODE 1: Classic 7-Column Month Calendar */}
        {subMode === 'month' && totalMediaCount > 0 && (
          <div className="rui-card p-4 rounded-3xl bg-[var(--bg-secondary)]/85 border border-[var(--border-light)] backdrop-blur-md space-y-4">
            {/* Month & Year Navigator */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleStepMonth(-1)}
                  className="p-2 rounded-xl bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] border border-[var(--border-light)] text-[var(--text-primary)] transition-colors"
                  title="Previous Month"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>

                <select
                  value={focusedMonth}
                  onChange={(e) => setFocusedMonth(Number(e.target.value))}
                  aria-label="Select Month"
                  className="px-3 py-1.5 rounded-xl bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] border border-[var(--border-light)] text-xs font-bold text-[var(--text-primary)] cursor-pointer"
                >
                  {MONTH_NAMES.map((name, idx) => (
                    <option key={name} value={idx}>
                      {name}
                    </option>
                  ))}
                </select>

                {timeline.years.length > 0 ? (
                  <select
                    value={focusedYear}
                    onChange={(e) => {
                      const nextYear = Number(e.target.value);
                      setFocusedYear(nextYear);
                      const yb = timeline.years.find((y) => y.year === nextYear);
                      if (yb && !yb.months.some((m) => m.month === focusedMonth)) {
                        setFocusedMonth(yb.months[0].month);
                      }
                    }}
                    aria-label="Select Year"
                    className="px-3 py-1.5 rounded-xl bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] border border-[var(--border-light)] text-xs font-bold text-[var(--text-primary)] cursor-pointer"
                  >
                    {!timeline.years.some((y) => y.year === focusedYear) && (
                      <option value={focusedYear}>{focusedYear}</option>
                    )}
                    {timeline.years.map((y) => (
                      <option key={y.year} value={y.year}>
                        {y.year} ({y.count})
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="text-sm font-bold text-[var(--text-primary)] px-2">{focusedYear}</span>
                )}

                <button
                  type="button"
                  onClick={() => handleStepMonth(1)}
                  className="p-2 rounded-xl bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] border border-[var(--border-light)] text-[var(--text-primary)] transition-colors"
                  title="Next Month"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleJumpFirst}
                  disabled={timeline.years.length === 0}
                  className="px-2.5 py-1.5 rounded-xl bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] disabled:opacity-40 border border-[var(--border-light)] text-[11px] font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
                >
                  First ({timeline.minYear ?? '—'})
                </button>
                <button
                  type="button"
                  onClick={handleJumpLatest}
                  disabled={timeline.years.length === 0}
                  className="px-2.5 py-1.5 rounded-xl bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] disabled:opacity-40 border border-[var(--border-light)] text-[11px] font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
                >
                  Latest ({timeline.maxYear ?? '—'})
                </button>
              </div>
            </div>

            {/* Active Months in Focused Year Strip */}
            {currentYearBucket && (
              <div className="flex items-center gap-1.5 flex-wrap pb-1">
                <span className="text-[11px] font-bold text-[var(--text-secondary)] mr-1">
                  {focusedYear} releases:
                </span>
                {currentYearBucket.months.map((m) => (
                  <button
                    key={m.month}
                    type="button"
                    onClick={() => setFocusedMonth(m.month)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-all ${
                      m.month === focusedMonth
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--accent)] shadow-xs'
                        : 'bg-[var(--bg-tertiary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border-[var(--border-light)]'
                    }`}
                  >
                    {m.shortMonthName} ({m.items.length})
                  </button>
                ))}
              </div>
            )}

            {/* 7-Column Calendar Grid */}
            <div className="overflow-x-auto">
              <div className="min-w-[640px]">
                <div className="grid grid-cols-7 gap-1.5 mb-1.5">
                  {WEEKDAYS.map((wd) => (
                    <div
                      key={wd}
                      className="text-center text-[11px] font-bold uppercase tracking-wider text-[var(--text-tertiary)] py-1"
                    >
                      {wd}
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-7 gap-1.5">
                  {monthGridCells.map((cell, idx) => (
                    <div
                      key={cell.dateIso || `empty_${idx}`}
                      className={`min-h-[104px] rounded-2xl p-1.5 border flex flex-col gap-1 transition-colors ${
                        cell.isCurrentMonth
                          ? cell.items.length > 0
                            ? 'bg-[var(--card-bg)] border-[var(--accent)]/35'
                            : 'bg-[var(--bg-primary)]/45 border-[var(--border-light)]/70'
                          : 'bg-transparent border-transparent opacity-30'
                      }`}
                    >
                      {cell.day !== null && (
                        <div className="flex items-center justify-between px-1">
                          <span
                            className={`text-[11px] font-bold ${
                              cell.items.length > 0 ? 'text-[var(--accent-text)]' : 'text-[var(--text-tertiary)]'
                            }`}
                          >
                            {cell.day}
                          </span>
                          {cell.items.length > 1 && (
                            <span className="text-[10px] font-bold px-1.5 rounded-full bg-[var(--accent)]/15 text-[var(--accent-text)]">
                              {cell.items.length}
                            </span>
                          )}
                        </div>
                      )}

                      <div className="space-y-1">
                        {cell.items.map(({ node, date, seasonNumber, seasonLabel }) => {
                          const watched = isWatchedStatus(node.data.status);
                          const universes = Array.isArray(node.data.universes) ? node.data.universes : [];
                          const isCrossover = Boolean(node.data.isCrossover || universes.length > 1);
                          const isTv = node.data.type === 'tv';
                          const isGame = node.data.type === 'game';
                          const seasonPalette = seasonNumber ? getSeasonBadgePalette(seasonNumber) : null;

                          return (
                            <button
                              key={node.id}
                              type="button"
                              onClick={() => onInspectNode(node.data)}
                              title={`${node.data.title} (${date.approximate ? `${date.year} approx` : date.iso})`}
                              className={`w-full text-left p-1 rounded-xl border flex items-center gap-1.5 transition-all hover:scale-[1.02] cursor-pointer ${
                                isCrossover
                                  ? 'bg-fuchsia-500/10 border-fuchsia-400/50 hover:border-fuchsia-400'
                                  : isGame
                                  ? 'bg-violet-500/10 border-violet-500/30 hover:border-violet-400'
                                  : isTv
                                  ? 'bg-indigo-500/10 border-indigo-500/30 hover:border-indigo-400'
                                  : 'bg-[var(--bg-tertiary)] border-[var(--border-light)] hover:border-[var(--accent)]'
                              }`}
                            >
                              {node.data.posterUrl ? (
                                <img
                                  src={node.data.posterUrl}
                                  alt=""
                                  className="w-6 h-9 rounded-md object-cover shrink-0 bg-[var(--bg-primary)]"
                                  loading="lazy"
                                />
                              ) : (
                                <div className="w-6 h-9 rounded-md bg-[var(--bg-primary)] flex items-center justify-center shrink-0 text-[var(--text-tertiary)]">
                                  {isGame ? <Gamepad2 className="w-3 h-3 text-violet-400" /> : isTv ? <Tv className="w-3 h-3" /> : <Film className="w-3 h-3" />}
                                </div>
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="text-[10px] font-bold text-[var(--text-primary)] leading-tight line-clamp-2">
                                  {node.data.title}
                                </div>
                                <div className="flex items-center gap-1 mt-0.5 text-[9px] font-semibold text-[var(--text-secondary)]">
                                  {seasonLabel && seasonPalette ? (
                                    <span className={`px-1 py-0 rounded border text-[8px] font-extrabold ${seasonPalette.bg} ${seasonPalette.text} ${seasonPalette.border}`}>
                                      {seasonLabel}
                                    </span>
                                  ) : (
                                    <span>{isTv ? 'TV' : 'Movie'}</span>
                                  )}
                                  {date.approximate && <span>• ~</span>}
                                  {watched && <Check className="w-2.5 h-2.5 text-emerald-400 shrink-0" />}
                                  {isCrossover && <GitMerge className="w-2.5 h-2.5 text-fuchsia-300 shrink-0" />}
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* MODE 2: Multi-Year Release Timeline */}
        {subMode === 'timeline' && timeline.years.length > 0 && (
          <div className="space-y-4">
            {/* Year Jump Pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
              <button
                type="button"
                onClick={() => setSelectedTimelineYear('all')}
                className={`px-3 py-1.5 rounded-full text-xs font-bold border shrink-0 transition-all ${
                  selectedTimelineYear === 'all'
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--accent)]'
                    : 'bg-[var(--bg-secondary)]/85 text-[var(--text-secondary)] hover:text-[var(--text-primary)] border-[var(--border-light)]'
                }`}
              >
                All Years ({timeline.totalDated})
              </button>
              {timeline.years.map((y) => (
                <button
                  key={y.year}
                  type="button"
                  onClick={() => setSelectedTimelineYear(y.year)}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold border shrink-0 transition-all ${
                    selectedTimelineYear === y.year
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--accent)]'
                      : 'bg-[var(--bg-secondary)]/85 text-[var(--text-secondary)] hover:text-[var(--text-primary)] border-[var(--border-light)]'
                  }`}
                >
                  {y.year} <span className="opacity-75">({y.count})</span>
                </button>
              ))}
            </div>

            {/* Grouped Year -> Month Cards */}
            {visibleTimelineYears.map((yearBucket) => (
              <div
                key={yearBucket.year}
                className="rui-card p-4 rounded-3xl bg-[var(--bg-secondary)]/85 border border-[var(--border-light)] backdrop-blur-md space-y-4"
              >
                <div className="flex items-center justify-between border-b border-[var(--border-light)] pb-2.5">
                  <div className="flex items-center gap-2.5">
                    <span className="text-lg font-extrabold text-[var(--text-primary)]">{yearBucket.year}</span>
                    <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-[var(--accent)]/15 text-[var(--accent-text)]">
                      {yearBucket.count} {yearBucket.count === 1 ? 'release' : 'releases'}
                    </span>
                  </div>
                  <span className="text-xs font-semibold text-[var(--text-secondary)]">
                    {yearBucket.watchedCount}/{yearBucket.count} watched
                  </span>
                </div>

                <div className="space-y-3">
                  {yearBucket.months.map((monthBucket) => (
                    <div key={`${yearBucket.year}_${monthBucket.month}`} className="space-y-2">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setFocusedYear(yearBucket.year);
                            setFocusedMonth(monthBucket.month);
                            setSubMode('month');
                          }}
                          className="text-xs font-bold uppercase tracking-wider text-[var(--accent-text)] hover:underline"
                          title="Open this month in calendar grid"
                        >
                          {monthBucket.monthName}
                        </button>
                        <span className="text-[11px] text-[var(--text-tertiary)]">({monthBucket.items.length})</span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                        {monthBucket.items.map(({ node, date, seasonNumber, seasonLabel }) => {
                          const isTv = node.data.type === 'tv';
                          const isBook = node.data.type === 'book';
                          const isGame = node.data.type === 'game';
                          const universes = Array.isArray(node.data.universes) ? node.data.universes : [];
                          const isCrossover = Boolean(node.data.isCrossover || universes.length > 1);
                          const rawStatusInfo = node.data.status ? statusBadgeStyles[node.data.status] : null;
                          const statusInfo = rawStatusInfo && isGame
                            ? {
                                ...rawStatusInfo,
                                label:
                                  node.data.status === 'watching'
                                    ? 'Playing'
                                    : node.data.status === 'plan_to_watch'
                                      ? 'Plan to Play'
                                      : node.data.status === 'completed'
                                        ? 'Completed'
                                        : rawStatusInfo.label
                              }
                            : rawStatusInfo;
                          const seasonPalette = seasonNumber ? getSeasonBadgePalette(seasonNumber) : null;
                          const ratingValue =
                            node.data.rating && node.data.rating > 0
                              ? node.data.rating
                              : node.data.communityRating;

                          return (
                            <button
                              key={node.id}
                              type="button"
                              onClick={() => onInspectNode(node.data)}
                              className={`text-left p-2.5 rounded-2xl border flex items-center gap-3 transition-all hover:scale-[1.01] cursor-pointer ${
                                isCrossover
                                  ? 'bg-fuchsia-500/10 border-fuchsia-400/50'
                                  : 'bg-[var(--card-bg)] border-[var(--border-light)] hover:border-[var(--accent)]/60'
                              }`}
                            >
                              <div className="w-12 h-[72px] rounded-xl overflow-hidden bg-[var(--bg-tertiary)] shrink-0 border border-[var(--border-light)] relative">
                                {node.data.posterUrl ? (
                                  <img
                                    src={node.data.posterUrl}
                                    alt={node.data.title}
                                    className="w-full h-full object-cover"
                                    loading="lazy"
                                  />
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center text-[var(--text-tertiary)]">
                                    {isGame ? <Gamepad2 className="w-5 h-5 text-violet-400" /> : isTv ? <Tv className="w-5 h-5" /> : isBook ? <BookOpen className="w-5 h-5" /> : <Film className="w-5 h-5" />}
                                  </div>
                                )}
                              </div>

                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex items-center justify-between gap-2 text-[10px] font-bold text-[var(--text-secondary)]">
                                  <span className="flex items-center gap-1.5">
                                    <span>
                                      {date.approximate ? `~${yearBucket.year}` : `${monthBucket.shortMonthName} ${date.day}`} • {isTv ? 'TV' : isBook ? 'Book' : 'Movie'}
                                    </span>
                                    {seasonLabel && seasonPalette && (
                                      <span className={`px-1.5 py-0 rounded border text-[9px] font-extrabold ${seasonPalette.bg} ${seasonPalette.text} ${seasonPalette.border}`}>
                                        {seasonLabel}
                                      </span>
                                    )}
                                  </span>
                                  {ratingValue && ratingValue > 0 ? (
                                    <span className="flex items-center gap-0.5 text-amber-400">
                                      <Star className="w-2.5 h-2.5 fill-amber-400" />
                                      {ratingValue.toFixed(1)}
                                    </span>
                                  ) : null}
                                </div>

                                <div className="text-xs font-bold text-[var(--text-primary)] line-clamp-2 leading-snug">
                                  {node.data.title}
                                </div>

                                <div className="flex items-center gap-1.5 flex-wrap">
                                  {statusInfo && (
                                    <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-md border ${statusInfo.cls}`}>
                                      {statusInfo.label}
                                    </span>
                                  )}
                                  {isCrossover && (
                                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-fuchsia-500/15 border border-fuchsia-500/30 text-fuchsia-300 inline-flex items-center gap-1">
                                      <GitMerge className="w-2.5 h-2.5" />
                                      Bridge
                                    </span>
                                  )}
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Undated / TBA Section */}
        {timeline.undated.length > 0 && (
          <div className="rui-card p-4 rounded-3xl bg-[var(--bg-secondary)]/85 border border-[var(--border-light)] backdrop-blur-md">
            <button
              type="button"
              onClick={() => setShowUndated((prev) => !prev)}
              className="w-full flex items-center justify-between text-left"
            >
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[var(--accent-text)]" />
                <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">
                  Undated / TBA ({timeline.undated.length})
                </span>
              </div>
              {showUndated ? (
                <ChevronUp className="w-4 h-4 text-[var(--text-secondary)]" />
              ) : (
                <ChevronDown className="w-4 h-4 text-[var(--text-secondary)]" />
              )}
            </button>

            {showUndated && (
              <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                {timeline.undated.map((node) => {
                  const sNum =
                    typeof node.data.seasonNumber === 'number' && node.data.seasonNumber > 0
                      ? node.data.seasonNumber
                      : null;
                  const sPalette = sNum ? getSeasonBadgePalette(sNum) : null;
                  return (
                    <button
                      key={node.id}
                      type="button"
                      onClick={() => onInspectNode(node.data)}
                      className="text-left p-2.5 rounded-2xl bg-[var(--card-bg)] border border-[var(--border-light)] hover:border-[var(--accent)] flex items-center gap-2.5 transition-all cursor-pointer"
                    >
                      <div className="w-9 h-12 rounded-lg bg-[var(--bg-tertiary)] overflow-hidden shrink-0 flex items-center justify-center text-[var(--text-tertiary)]">
                        {node.data.posterUrl ? (
                          <img src={node.data.posterUrl} alt="" className="w-full h-full object-cover" loading="lazy" />
                        ) : node.data.type === 'game' ? (
                          <Gamepad2 className="w-4 h-4 text-violet-400" />
                        ) : node.data.type === 'tv' ? (
                          <Tv className="w-4 h-4" />
                        ) : (
                          <Film className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-[var(--text-primary)] truncate">{node.data.title}</div>
                        <div className="flex items-center gap-1.5 text-[10px] font-semibold text-[var(--text-secondary)]">
                          <span>{node.data.type === 'game' ? 'Game' : node.data.type === 'tv' ? 'TV' : 'Movie'} • TBA</span>
                          {sNum && sPalette && (
                            <span className={`px-1 py-0 rounded border text-[9px] font-extrabold ${sPalette.bg} ${sPalette.text} ${sPalette.border}`}>
                              S{sNum}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
