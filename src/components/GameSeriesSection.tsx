import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Sparkles,
  RefreshCw,
  Gamepad2,
  Star,
  Plus,
  Check,
  Eye,
  PlayCircle,
  Network,
  Layers,
  ChevronDown,
  ChevronUp,
  ArrowRight
} from 'lucide-react';
import type { IGDBFranchiseDetail, MediaItem, MediaSearchResult, MediaStatus } from '../types';
import { fetchIGDBFranchise, syncGameMetadata } from '../services/api';
import { getAllMedia, saveMediaItem, updateMediaStatus } from '../db/index';
import {
  createMediaItemFromIGDBGame,
  getGameSeriesWithLibraryStatus,
  getNextSeriesGame,
  type GameSeriesChildStatus,
  type GameSeriesSlotStatus
} from '../utils/gameSeries';

export interface GameSeriesSectionProps {
  media: MediaItem;
  isOpen?: boolean;
  compact?: boolean;
  onUpdated?: () => void;
  onUpdate?: (updated: MediaItem) => void;
  onOpenInCanvas?: (media: MediaItem) => void;
  onClose?: () => void;
  onNotice?: (notice: { success: boolean; message: string }) => void;
}

function getStatusPillClasses(status: MediaStatus | null): string {
  if (status === 'completed') {
    return 'bg-[var(--badge-emerald-bg)] text-[var(--badge-emerald-text)] border-[var(--badge-emerald-border)]';
  }
  if (status === 'watching') {
    return 'bg-[var(--badge-amber-bg)] text-[var(--badge-amber-text)] border-[var(--badge-amber-border)]';
  }
  return 'bg-[var(--accent-bg)] text-[var(--accent-text)] border-[var(--accent)]/30';
}

function getGameStatusLabel(status: MediaStatus | null): string {
  switch (status) {
    case 'completed':
      return 'Completed';
    case 'watching':
      return 'Playing';
    case 'on_hold':
      return 'On Hold';
    case 'dropped':
      return 'Dropped';
    default:
      return 'Plan to Play';
  }
}

export const GameSeriesSection: React.FC<GameSeriesSectionProps> = ({
  media,
  isOpen = true,
  compact = false,
  onUpdated,
  onUpdate,
  onOpenInCanvas,
  onClose,
  onNotice
}) => {
  const availableTargets = useMemo(() => {
    const list: Array<{ kind: 'collection' | 'franchise'; id: string | number; name: string }> = [];
    const seen = new Set<string>();
    const addTarget = (kind: 'collection' | 'franchise', id: string | number | null | undefined, name?: string | null) => {
      if (id == null || String(id).trim() === '') return;
      const key = `${kind}_${String(id)}`;
      if (seen.has(key)) return;
      seen.add(key);
      list.push({
        kind,
        id,
        name: (name && name.trim()) || (kind === 'collection' ? 'Game Series' : 'Franchise')
      });
    };

    if (Array.isArray(media.gameCollections) && media.gameCollections.length > 0) {
      for (const col of media.gameCollections) addTarget('collection', col.id, col.name);
    } else if (media.gameCollectionId != null && String(media.gameCollectionId).trim() !== '') {
      addTarget('collection', media.gameCollectionId, media.gameCollectionName);
    }

    if (Array.isArray(media.gameFranchises) && media.gameFranchises.length > 0) {
      for (const fr of media.gameFranchises) addTarget('franchise', fr.id, fr.name);
    } else if (media.gameFranchiseId != null && String(media.gameFranchiseId).trim() !== '') {
      addTarget('franchise', media.gameFranchiseId, media.gameFranchiseName);
    }

    return list;
  }, [
    media.gameCollections,
    media.gameCollectionId,
    media.gameCollectionName,
    media.gameFranchises,
    media.gameFranchiseId,
    media.gameFranchiseName
  ]);

  const [activeTarget, setActiveTarget] = useState<{ kind: 'collection' | 'franchise'; id: string | number; label?: string } | null>(null);
  const [seriesDetail, setSeriesDetail] = useState<IGDBFranchiseDetail | null>(null);
  const [libraryGames, setLibraryGames] = useState<MediaItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<'mainline' | 'bundles'>('mainline');
  const [expandedSlotId, setExpandedSlotId] = useState<number | null>(null);
  const [addingGameId, setAddingGameId] = useState<number | null>(null);
  const currentCardRef = useRef<HTMLDivElement | null>(null);

  // Determine default group target (prefer first collection over franchise)
  useEffect(() => {
    if (!isOpen || media.type !== 'game') {
      setSeriesDetail(null);
      setActiveTarget(null);
      return;
    }
    if (availableTargets.length > 0) {
      const primary = availableTargets[0];
      setActiveTarget({
        kind: primary.kind,
        id: primary.id,
        label: primary.name
      });
    } else {
      setActiveTarget(null);
    }
    setActiveTab('mainline');
    setExpandedSlotId(null);
  }, [media.id, media.type, isOpen, availableTargets]);

  // Load series data & library games
  useEffect(() => {
    if (!isOpen || media.type !== 'game' || !activeTarget) {
      setSeriesDetail(null);
      return;
    }

    let cancelled = false;
    setIsLoading(true);

    (async () => {
      try {
        const [detail, allMedia] = await Promise.all([
          fetchIGDBFranchise(activeTarget.id, activeTarget.kind),
          getAllMedia()
        ]);
        if (cancelled) return;
        setSeriesDetail(detail);
        setLibraryGames(allMedia.filter(m => m.type === 'game'));
      } catch (err) {
        if (!cancelled) {
          console.warn('Failed to load IGDB game series:', err);
          setSeriesDetail(null);
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeTarget?.kind, activeTarget?.id, media.id, isOpen]);

  const seriesSummary = useMemo(() => {
    if (!seriesDetail?.games?.length) return null;
    return getGameSeriesWithLibraryStatus(seriesDetail.games, media, libraryGames);
  }, [seriesDetail, media, libraryGames]);

  const nextSeriesGame = useMemo(() => {
    if (!seriesDetail?.games?.length) return null;
    return getNextSeriesGame(media, seriesDetail.games, libraryGames);
  }, [seriesDetail, media, libraryGames]);

  const expandedSlot: GameSeriesSlotStatus | null = useMemo(() => {
    if (expandedSlotId == null || !seriesSummary) return null;
    return seriesSummary.mainline.find(s => Number(s.game.igdbId ?? s.game.externalId) === expandedSlotId) || null;
  }, [expandedSlotId, seriesSummary]);

  const currentSlotIndex = useMemo(() => {
    if (!seriesSummary) return -1;
    return seriesSummary.mainline.findIndex(s => s.isCurrent);
  }, [seriesSummary]);

  // Smoothly scroll the current game card into view when loading a series
  useEffect(() => {
    if (isLoading || activeTab !== 'mainline' || currentSlotIndex < 0) return;
    const timer = setTimeout(() => {
      currentCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
    }, 80);
    return () => clearTimeout(timer);
  }, [isLoading, activeTab, currentSlotIndex, seriesDetail?.id, seriesDetail?.kind]);

  if (media.type !== 'game') return null;
  if (!activeTarget && !media.gameCollectionName && !media.gameFranchiseName) return null;
  if (!isLoading && (!seriesDetail || seriesDetail.games.length === 0)) return null;

  const refreshLibraryGames = async () => {
    const all = await getAllMedia();
    setLibraryGames(all.filter(m => m.type === 'game'));
  };

  const handleAddGame = async (game: MediaSearchResult, initialStatus: MediaStatus = 'plan_to_watch') => {
    const gid = Number(game.igdbId ?? game.externalId);
    setAddingGameId(gid);
    try {
      const payload = createMediaItemFromIGDBGame(
        game,
        seriesDetail ? { id: seriesDetail.id, name: seriesDetail.name, kind: seriesDetail.kind } : undefined,
        initialStatus
      );
      const saved = await saveMediaItem(payload, []);
      onNotice?.({
        success: true,
        message: `Added "${game.title}" to ${getGameStatusLabel(initialStatus)}!`
      });
      onUpdated?.();
      await refreshLibraryGames();
      // Silently hydrate rich metadata in background
      syncGameMetadata(saved).then(() => {
        onUpdated?.();
      }).catch(() => {});
    } catch (err) {
      onNotice?.({
        success: false,
        message: `Failed to add "${game.title}": ${err instanceof Error ? err.message : String(err)}`
      });
    } finally {
      setAddingGameId(null);
    }
  };

  const handleMarkCompleted = async (target: MediaItem, title: string) => {
    await updateMediaStatus(target.id, 'completed');
    onNotice?.({ success: true, message: `Marked "${title}" as Completed!` });
    onUpdated?.();
    await refreshLibraryGames();
  };

  const renderChildRow = (child: GameSeriesChildStatus) => {
    const cid = Number(child.game.igdbId ?? child.game.externalId);
    const badgeColor =
      child.relation === 'remake' || child.relation === 'remaster'
        ? 'bg-[var(--badge-purple-bg)] text-[var(--badge-purple-text)] border-[var(--badge-purple-border)]'
        : child.relation === 'expansion' || child.relation === 'standalone_expansion'
          ? 'bg-[var(--badge-sky-bg)] text-[var(--badge-sky-text)] border-[var(--badge-sky-border)]'
          : child.relation === 'dlc'
            ? 'bg-[var(--badge-amber-bg)] text-[var(--badge-amber-text)] border-[var(--badge-amber-border)]'
            : 'bg-[var(--bg-tertiary)] text-[var(--text-secondary)] border-[var(--border-light)]';

    return (
      <div
        key={`${child.relation}_${cid}`}
        className="flex items-center justify-between gap-2.5 p-2 rounded-lg bg-[var(--card-bg)] border border-[var(--border-light)]"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {child.game.posterUrl ? (
            <img
              src={child.game.posterUrl}
              alt={child.game.title}
              className="w-8 h-11 rounded object-cover shrink-0 bg-[var(--bg-tertiary)]"
              loading="lazy"
            />
          ) : (
            <div className="w-8 h-11 rounded bg-[var(--bg-tertiary)] flex items-center justify-center shrink-0 text-[var(--text-tertiary)]">
              <Gamepad2 className="w-4 h-4 opacity-50" />
            </div>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className={`text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border ${badgeColor}`}>
                {child.relationLabel}
              </span>
              {child.game.year && child.game.year !== 'N/A' && (
                <span className="text-[10px] text-[var(--text-tertiary)] font-mono">{child.game.year}</span>
              )}
            </div>
            <div className="text-xs font-semibold text-[var(--text-primary)] truncate mt-0.5" title={child.game.title}>
              {child.game.title}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {child.isCurrent ? (
            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-[var(--badge-purple-bg)] text-[var(--badge-purple-text)] border border-[var(--badge-purple-border)]">
              Viewing
            </span>
          ) : child.isInLibrary && child.libraryItem ? (
            <>
              <button
                type="button"
                onClick={() => onUpdate?.(child.libraryItem!)}
                className={`text-[10px] font-bold px-2 py-1 rounded border cursor-pointer ${getStatusPillClasses(child.status)}`}
              >
                {getGameStatusLabel(child.status)}
              </button>
              {child.status !== 'completed' && (
                <button
                  type="button"
                  onClick={() => handleMarkCompleted(child.libraryItem!, child.game.title)}
                  aria-label={`Mark ${child.game.title} as completed`}
                  title="Mark Completed"
                  className="p-1 rounded bg-[var(--badge-emerald-bg)] hover:bg-emerald-600 text-[var(--badge-emerald-text)] hover:text-white border border-[var(--badge-emerald-border)] cursor-pointer"
                >
                  <Check className="w-3 h-3" />
                </button>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={addingGameId === cid}
                onClick={() => handleAddGame(child.game, 'plan_to_watch')}
                className="flex items-center gap-1 px-2 py-1 rounded bg-[var(--accent)]/15 hover:bg-[var(--accent)] text-[var(--accent-text)] hover:text-[var(--accent-fg)] border border-[var(--accent)]/30 text-[10px] font-bold cursor-pointer disabled:opacity-50"
              >
                {addingGameId === cid ? <RefreshCw className="w-2.5 h-2.5 animate-spin" /> : <Plus className="w-2.5 h-2.5" />}
                <span>Add</span>
              </button>
              <button
                type="button"
                disabled={addingGameId === cid}
                onClick={() => handleAddGame(child.game, 'completed')}
                aria-label={`Add ${child.game.title} as completed`}
                title="Add as Completed"
                className="p-1 rounded bg-emerald-600/20 hover:bg-emerald-600 text-emerald-400 hover:text-white border border-emerald-500/30 cursor-pointer disabled:opacity-50"
              >
                <Check className="w-3 h-3" />
              </button>
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className={compact ? 'space-y-3 mx-4 mb-4' : 'space-y-3'}>
      {/* Next Game in Series Banner */}
      {nextSeriesGame && (
        <div className="p-3.5 rounded-xl bg-gradient-to-r from-violet-500/15 via-[var(--bg-primary)] to-[var(--accent-bg)] border border-violet-500/30 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-16 rounded-lg overflow-hidden bg-[var(--bg-tertiary)] border border-[var(--border-light)] shrink-0">
              {nextSeriesGame.game.posterUrl ? (
                <img
                  src={nextSeriesGame.game.posterUrl}
                  alt={nextSeriesGame.game.title}
                  className="w-full h-full object-cover"
                  loading="lazy"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-[var(--text-tertiary)]">
                  <Gamepad2 className="w-5 h-5 opacity-50" />
                </div>
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[var(--badge-purple-text)]">
                <ArrowRight className="w-3 h-3" aria-hidden="true" />
                <span>
                  Next in Series ({nextSeriesGame.nextIndex + 1} of {nextSeriesGame.totalMainline})
                </span>
              </div>
              <div className="text-sm font-bold text-[var(--text-primary)] truncate">
                {nextSeriesGame.game.title}
              </div>
              <div className="text-[11px] text-[var(--text-secondary)] flex items-center gap-2 flex-wrap">
                <span>{nextSeriesGame.game.year && nextSeriesGame.game.year !== 'N/A' ? nextSeriesGame.game.year : 'TBA'}</span>
                {nextSeriesGame.matchedViaVariantLabel && (
                  <span className="px-1.5 py-0.2 rounded bg-[var(--badge-purple-bg)] text-[var(--badge-purple-text)] border border-[var(--badge-purple-border)] text-[9px] font-bold">
                    {nextSeriesGame.matchedViaVariantLabel} in library
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0 w-full sm:w-auto flex-wrap">
            {nextSeriesGame.isAlreadyInLibrary && nextSeriesGame.libraryItem ? (
              <>
                {nextSeriesGame.libraryStatus !== 'completed' && (
                  <button
                    type="button"
                    onClick={() => handleMarkCompleted(nextSeriesGame.libraryItem!, nextSeriesGame.game.title)}
                    className="flex-1 sm:flex-initial flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Complete</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onUpdate?.(nextSeriesGame.libraryItem!)}
                  className="flex-1 sm:flex-initial flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-bold text-xs cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>View</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={addingGameId === Number(nextSeriesGame.game.igdbId ?? nextSeriesGame.game.externalId)}
                  onClick={() => handleAddGame(nextSeriesGame.game, 'plan_to_watch')}
                  className="flex-1 sm:flex-initial flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-light)] font-semibold text-xs cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Plan to Play</span>
                </button>
                <button
                  type="button"
                  disabled={addingGameId === Number(nextSeriesGame.game.igdbId ?? nextSeriesGame.game.externalId)}
                  onClick={() => handleAddGame(nextSeriesGame.game, 'watching')}
                  className="flex-1 sm:flex-initial flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--accent)] hover:brightness-110 text-[var(--accent-fg)] font-bold text-xs cursor-pointer disabled:opacity-50"
                >
                  <PlayCircle className="w-3.5 h-3.5" />
                  <span>Playing</span>
                </button>
                <button
                  type="button"
                  disabled={addingGameId === Number(nextSeriesGame.game.igdbId ?? nextSeriesGame.game.externalId)}
                  onClick={() => handleAddGame(nextSeriesGame.game, 'completed')}
                  className="flex-1 sm:flex-initial flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs cursor-pointer disabled:opacity-50"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Completed</span>
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Main Game Series Carousel Card */}
      <div className="p-4 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-light)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[var(--badge-purple-bg)] text-[var(--badge-purple-text)] flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-xs sm:text-sm font-bold text-[var(--badge-purple-text)] flex items-center gap-1.5 truncate">
                <span className="truncate">{seriesDetail?.name || activeTarget?.label || 'Game Series'}</span>
                {seriesSummary && (
                  <span className="text-[10px] text-[var(--text-secondary)] font-normal shrink-0">
                    ({seriesSummary.completedMainlineCount}/{seriesSummary.totalMainlineCount} played)
                  </span>
                )}
              </h3>
              <p className="text-[10px] text-[var(--text-secondary)]">
                IGDB {seriesDetail?.kind === 'franchise' ? 'Franchise Universe' : 'Game Series'} • Remasters & DLCs nested
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {onOpenInCanvas && (
              <button
                type="button"
                onClick={() => {
                  onOpenInCanvas(media);
                  onClose?.();
                }}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white font-bold text-[11px] cursor-pointer"
              >
                <Network className="w-3.5 h-3.5" />
                <span>Canvas</span>
              </button>
            )}
          </div>
        </div>

        {/* Multi-Collection / Multi-Franchise Switcher */}
        {availableTargets.length > 1 && (
          <div className="flex items-center gap-1.5 flex-wrap text-[10px]">
            <span className="text-[var(--text-tertiary)] font-semibold">Switch list:</span>
            {availableTargets.map(target => {
              const isSelected =
                activeTarget?.kind === target.kind && String(activeTarget?.id) === String(target.id);
              return (
                <button
                  key={`${target.kind}_${target.id}`}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => {
                    setActiveTarget({ kind: target.kind, id: target.id, label: target.name });
                    setActiveTab('mainline');
                    setExpandedSlotId(null);
                  }}
                  className={`px-2 py-0.5 rounded-full border font-semibold cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-[var(--badge-purple-bg)] text-[var(--badge-purple-text)] border-[var(--badge-purple-border)]'
                      : 'bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border-[var(--border-light)]'
                  }`}
                >
                  {target.kind === 'collection' ? 'Series: ' : 'Franchise: '}
                  {target.name}
                </button>
              );
            })}
          </div>
        )}

        {/* Tab switcher: Mainline vs Bundles & Other + Jump to current */}
        {seriesSummary && (seriesSummary.bundlesAndOther.length > 0 || (seriesSummary.totalMainlineCount > 6 && currentSlotIndex >= 0)) && (
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 flex-wrap">
              {seriesSummary.bundlesAndOther.length > 0 && (
                <>
                  <button
                    type="button"
                    aria-pressed={activeTab === 'mainline'}
                    onClick={() => setActiveTab('mainline')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                      activeTab === 'mainline'
                        ? 'bg-[var(--badge-purple-bg)] text-[var(--badge-purple-text)] border-[var(--badge-purple-border)]'
                        : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] border-[var(--border-light)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Mainline ({seriesSummary.totalMainlineCount})
                  </button>
                  <button
                    type="button"
                    aria-pressed={activeTab === 'bundles'}
                    onClick={() => setActiveTab('bundles')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                      activeTab === 'bundles'
                        ? 'bg-[var(--badge-purple-bg)] text-[var(--badge-purple-text)] border-[var(--badge-purple-border)]'
                        : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] border-[var(--border-light)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Bundles &amp; Other ({seriesSummary.bundlesAndOther.length})
                  </button>
                </>
              )}
            </div>

            {activeTab === 'mainline' && seriesSummary.totalMainlineCount > 6 && currentSlotIndex >= 0 && (
              <button
                type="button"
                onClick={() =>
                  currentCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' })
                }
                className="px-2.5 py-1 rounded-lg text-[11px] font-semibold border bg-[var(--badge-purple-bg)] text-[var(--badge-purple-text)] border-[var(--badge-purple-border)] hover:brightness-95 cursor-pointer"
              >
                Jump to #{currentSlotIndex + 1}
              </button>
            )}
          </div>
        )}

        {/* Linked sub-series / parent-series collection pills */}
        {seriesDetail?.relatedCollections && seriesDetail.relatedCollections.length > 0 && (
          <div className="flex items-center gap-1.5 flex-wrap text-[10px]">
            <span className="text-[var(--text-tertiary)] font-semibold">Related series:</span>
            {seriesDetail.relatedCollections.map(rc => (
              <button
                key={`${rc.relation}_${rc.id}`}
                type="button"
                onClick={() => setActiveTarget({ kind: 'collection', id: rc.id, label: rc.name })}
                className="px-2 py-0.5 rounded-full bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-light)] font-medium cursor-pointer"
              >
                {rc.relation === 'parent' ? '↑ ' : '↳ '}
                {rc.name}
              </button>
            ))}
          </div>
        )}

        {isLoading ? (
          <div className="flex items-center justify-center py-6 text-[var(--text-secondary)] text-xs">
            <RefreshCw className="w-4 h-4 animate-spin mr-2 text-[var(--badge-purple-text)]" />
            <span>Loading game series sequence...</span>
          </div>
        ) : seriesSummary && activeTab === 'mainline' ? (
          <>
            <div className="flex gap-3 overflow-x-auto pb-2 pt-1 scrollbar-thin">
              {seriesSummary.mainline.map(slot => {
                const gid = Number(slot.game.igdbId ?? slot.game.externalId);
                const childCount = slot.variants.length + slot.addons.length;
                const isExpanded = expandedSlotId === gid;
                const yearLabel = slot.game.year && slot.game.year !== 'N/A' ? slot.game.year : 'TBA';
                const primaryVariantLabel = slot.variants[0]?.relationLabel || (slot.addons.length > 0 ? 'DLC' : null);

                return (
                  <div
                    key={gid}
                    ref={slot.isCurrent ? currentCardRef : undefined}
                    className={`group relative flex flex-col w-32 sm:w-36 shrink-0 rounded-xl overflow-hidden bg-[var(--card-bg)] border transition-all ${
                      slot.isCurrent
                        ? 'border-purple-500 ring-2 ring-purple-500/40 shadow-lg shadow-purple-500/10'
                        : isExpanded
                          ? 'border-violet-400'
                          : 'border-[var(--border-light)] hover:border-[var(--accent)]/60'
                    }`}
                  >
                    <div
                      className={`relative aspect-[3/4] w-full bg-[var(--bg-tertiary)] overflow-hidden ${
                        !slot.isCurrent && slot.isInLibrary && slot.libraryItem ? 'cursor-pointer' : ''
                      }`}
                      onClick={() => {
                        if (!slot.isCurrent && slot.isInLibrary && slot.libraryItem) {
                          onUpdate?.(slot.libraryItem);
                        }
                      }}
                    >
                      {slot.game.posterUrl ? (
                        <img
                          src={slot.game.posterUrl}
                          alt={slot.game.title}
                          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                          loading="lazy"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-[var(--text-tertiary)]">
                          <Gamepad2 className="w-8 h-8 opacity-40" />
                        </div>
                      )}

                      <div className="absolute top-1.5 left-1.5">
                        <span className="px-1.5 py-0.5 rounded bg-black/70 backdrop-blur-xs text-[9px] font-bold text-white border border-white/10">
                          #{slot.index + 1}
                        </span>
                      </div>

                      <div className="absolute top-1.5 right-1.5">
                        <span className="px-1.5 py-0.5 rounded bg-black/70 backdrop-blur-xs text-[9px] font-medium text-zinc-200 border border-white/10">
                          {yearLabel}
                        </span>
                      </div>

                      {slot.game.communityRating ? (
                        <div className="absolute bottom-1.5 left-1.5">
                          <span className="flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-black/75 backdrop-blur-xs text-[9px] font-bold text-[#ffd60a] border border-white/10">
                            <Star className="w-2 h-2 fill-[#ffd60a]" />
                            {slot.game.communityRating.toFixed(1)}
                          </span>
                        </div>
                      ) : null}
                    </div>

                    <div className="p-2 flex flex-col flex-1 justify-between gap-1.5">
                      <h5 className="text-[11px] font-bold text-[var(--text-primary)] line-clamp-2 leading-tight" title={slot.game.title}>
                        {slot.game.title}
                      </h5>

                      <div className="space-y-1">
                        {slot.isCurrent ? (
                          <span className="block text-center text-[9px] font-bold py-0.5 px-1 rounded bg-[var(--badge-purple-bg)] text-[var(--badge-purple-text)] border border-[var(--badge-purple-border)] truncate">
                            {slot.currentVariantLabel ? `Viewing (${slot.currentVariantLabel})` : 'Viewing Now'}
                          </span>
                        ) : slot.isInLibrary && slot.libraryItem ? (
                          <div className="flex items-center justify-between gap-1">
                            <button
                              type="button"
                              onClick={() => onUpdate?.(slot.libraryItem!)}
                              className={`text-[9px] font-bold py-0.5 px-1.5 rounded border truncate cursor-pointer ${getStatusPillClasses(slot.status)}`}
                              title={slot.matchedViaVariant ? `Matched via ${slot.matchedViaVariant.relationLabel}: ${slot.matchedViaVariant.game.title}` : undefined}
                            >
                              {getGameStatusLabel(slot.status)}
                              {slot.matchedViaVariant ? ` · ${slot.matchedViaVariant.relationLabel}` : ''}
                            </button>
                            {slot.status !== 'completed' ? (
                              <button
                                type="button"
                                onClick={() => handleMarkCompleted(slot.libraryItem!, slot.game.title)}
                                aria-label={`Mark ${slot.game.title} as completed`}
                                title="Mark Completed"
                                className="p-1 rounded bg-[var(--badge-emerald-bg)] hover:bg-emerald-600 text-[var(--badge-emerald-text)] hover:text-white border border-[var(--badge-emerald-border)] cursor-pointer shrink-0"
                              >
                                <Check className="w-2.5 h-2.5" />
                              </button>
                            ) : (
                              <Eye className="w-3 h-3 text-[var(--text-tertiary)] shrink-0" />
                            )}
                          </div>
                        ) : (
                          <div className="flex items-center gap-1 w-full">
                            <button
                              type="button"
                              disabled={addingGameId === gid}
                              onClick={() => handleAddGame(slot.game, 'plan_to_watch')}
                              className="flex items-center justify-center gap-1 flex-1 py-1 px-1 rounded-lg bg-[var(--accent)]/20 hover:bg-[var(--accent)] text-[var(--accent-text)] hover:text-[var(--accent-fg)] border border-[var(--accent)]/30 text-[10px] font-bold cursor-pointer disabled:opacity-50"
                              title="Add to Plan to Play"
                            >
                              {addingGameId === gid ? <RefreshCw className="w-2.5 h-2.5 animate-spin" /> : <Plus className="w-2.5 h-2.5" />}
                              <span>Add</span>
                            </button>
                            <button
                              type="button"
                              disabled={addingGameId === gid}
                              onClick={() => handleAddGame(slot.game, 'completed')}
                              aria-label={`Add ${slot.game.title} as completed`}
                              title="Add and mark Completed"
                              className="flex items-center justify-center p-1 rounded-lg bg-emerald-600/25 hover:bg-emerald-600 text-emerald-400 hover:text-white border border-emerald-500/30 cursor-pointer disabled:opacity-50"
                            >
                              <Check className="w-2.5 h-2.5" />
                            </button>
                          </div>
                        )}

                        {childCount > 0 && (
                          <button
                            type="button"
                            aria-expanded={isExpanded}
                            onClick={() => setExpandedSlotId(isExpanded ? null : gid)}
                            className={`w-full flex items-center justify-between gap-1 px-1.5 py-0.5 rounded-md text-[9px] font-bold border cursor-pointer transition-colors ${
                              isExpanded
                                ? 'bg-purple-600 text-white border-purple-500'
                                : 'bg-[var(--badge-purple-bg)] hover:brightness-95 text-[var(--badge-purple-text)] border-[var(--badge-purple-border)]'
                            }`}
                          >
                            <span className="flex items-center gap-1 truncate">
                              <Layers className="w-2.5 h-2.5 shrink-0" />
                              <span className="truncate">
                                {childCount === 1
                                  ? primaryVariantLabel
                                  : `${primaryVariantLabel} +${childCount - 1}`}
                              </span>
                            </span>
                            {isExpanded ? <ChevronUp className="w-2.5 h-2.5 shrink-0" /> : <ChevronDown className="w-2.5 h-2.5 shrink-0" />}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Expandable Inline Drawer for Nested Remasters, Editions & DLCs */}
            {expandedSlot && (
              <div className="p-3 rounded-xl bg-[var(--bg-secondary)] border border-violet-500/30 space-y-2.5 animate-in fade-in duration-150">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-bold text-[var(--text-primary)] truncate">
                    Versions &amp; Add-ons for {expandedSlot.game.title}
                  </div>
                  <button
                    type="button"
                    onClick={() => setExpandedSlotId(null)}
                    className="text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    Close
                  </button>
                </div>

                {expandedSlot.variants.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--badge-purple-text)]">
                      Remasters, Remakes &amp; Editions
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {expandedSlot.variants.map(renderChildRow)}
                    </div>
                  </div>
                )}

                {expandedSlot.addons.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--badge-sky-text)]">
                      Expansions &amp; DLCs
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {expandedSlot.addons.map(renderChildRow)}
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        ) : seriesSummary ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {seriesSummary.bundlesAndOther.map(entry => {
              const gid = Number(entry.game.igdbId ?? entry.game.externalId);
              return (
                <div
                  key={gid}
                  className="flex items-center justify-between gap-2.5 p-2 rounded-lg bg-[var(--card-bg)] border border-[var(--border-light)]"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {entry.game.posterUrl ? (
                      <img
                        src={entry.game.posterUrl}
                        alt={entry.game.title}
                        className="w-8 h-11 rounded object-cover shrink-0 bg-[var(--bg-tertiary)]"
                        loading="lazy"
                      />
                    ) : (
                      <div className="w-8 h-11 rounded bg-[var(--bg-tertiary)] flex items-center justify-center shrink-0 text-[var(--text-tertiary)]">
                        <Gamepad2 className="w-4 h-4 opacity-50" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[var(--text-primary)] truncate" title={entry.game.title}>
                        {entry.game.title}
                      </div>
                      <div className="text-[10px] text-[var(--text-secondary)]">
                        {entry.game.gameType ? entry.game.gameType.replace(/_/g, ' ') : 'Bundle / Other'}
                        {entry.game.year && entry.game.year !== 'N/A' ? ` • ${entry.game.year}` : ''}
                      </div>
                    </div>
                  </div>
                  {entry.isInLibrary && entry.libraryItem ? (
                    <button
                      type="button"
                      onClick={() => onUpdate?.(entry.libraryItem!)}
                      className={`text-[10px] font-bold px-2 py-1 rounded border shrink-0 cursor-pointer ${getStatusPillClasses(entry.status)}`}
                    >
                      {getGameStatusLabel(entry.status)}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={addingGameId === gid}
                      onClick={() => handleAddGame(entry.game, 'plan_to_watch')}
                      className="flex items-center gap-1 px-2 py-1 rounded bg-[var(--accent)]/15 hover:bg-[var(--accent)] text-[var(--accent-text)] hover:text-[var(--accent-fg)] border border-[var(--accent)]/30 text-[10px] font-bold shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      <Plus className="w-2.5 h-2.5" />
                      <span>Add</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        ) : null}
      </div>
    </div>
  );
};
