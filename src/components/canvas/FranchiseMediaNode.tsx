import React, { memo, useContext, useState, useRef, useEffect } from 'react';
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import {
  Film,
  Tv,
  BookOpen,
  Star,
  Globe,
  Trash2,
  ExternalLink,
  GitMerge,
  Link2,
  Crosshair,
  Gamepad2
} from 'lucide-react';
import { CanvasNodeActionsContext } from './CanvasNodeActionsContext';
import { CompactIconButton } from '../ui/CompactIconButton';
import { getSeasonBadgePalette } from '../../utils/canvasCalendar';
import type { CanvasNodeData } from '../../types';

export type FranchiseMediaNodeType = Node<
  CanvasNodeData & {
    onInspect?: (data: CanvasNodeData) => void;
    onDelete?: (nodeId: string) => void;
  },
  'mediaNode'
>;

export type FranchiseMediaNodeProps = NodeProps<FranchiseMediaNodeType>;

const STATUS_STYLES: Record<string, { label: string; className: string }> = {
  completed: {
    label: 'Watched',
    className:
      'bg-[var(--badge-emerald-bg)] text-[var(--badge-emerald-text)] border-[var(--badge-emerald-border)]'
  },
  watching: {
    label: 'Watching',
    className:
      'bg-[var(--badge-amber-bg)] text-[var(--badge-amber-text)] border-[var(--badge-amber-border)]'
  },
  caught_up: {
    label: 'Caught Up',
    className:
      'bg-[var(--badge-sky-bg)] text-[var(--badge-sky-text)] border-[var(--badge-sky-border)]'
  },
  plan_to_watch: {
    label: 'Plan to Watch',
    className:
      'bg-[var(--accent-bg)] text-[var(--accent-text)] border-[var(--accent)]/30'
  },
  on_hold: {
    label: 'On Hold',
    className:
      'bg-[var(--badge-orange-bg)] text-[var(--badge-orange-text)] border-[var(--badge-orange-border)]'
  },
  dropped: {
    label: 'Dropped',
    className:
      'bg-[var(--badge-red-bg)] text-[var(--badge-red-text)] border-[var(--badge-red-border)]'
  }
};

export const FranchiseMediaNode = memo(({ id, data, selected }: FranchiseMediaNodeProps) => {
  const actions = useContext(CanvasNodeActionsContext);
  const onInspect = data.onInspect || actions.onInspect;
  const onDelete = data.onDelete || actions.onDelete;
  const onConnectFromNode = actions.onConnectFromNode;
  const onJumpToCanvas = actions.onJumpToCanvas;
  const onEnterFocusView = actions.onEnterFocusView;
  const activeFocusViewId = actions.activeFocusViewId ?? null;
  const linkedBoards = actions.getLinkedBoardsForNode ? actions.getLinkedBoardsForNode(data) : [];
  const nodeFocusViews = actions.getFocusViewsForNode ? actions.getFocusViewsForNode(id) : [];

  const [isBridgePopoverOpen, setIsBridgePopoverOpen] = useState(false);
  const bridgeRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isBridgePopoverOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (bridgeRef.current && !bridgeRef.current.contains(e.target as globalThis.Node | null)) {
        setIsBridgePopoverOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setIsBridgePopoverOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isBridgePopoverOpen]);

  const isMovie = data.type === 'movie';
  const isTv = data.type === 'tv';
  const isBook = data.type === 'book';
  const isGame = data.type === 'game';
  const isFocusContextNeighbor = Boolean(data.__focusContextNeighbor);

  const baseStatusInfo = data.status ? STATUS_STYLES[data.status] : null;
  const statusInfo = baseStatusInfo && isGame
    ? {
        ...baseStatusInfo,
        label:
          data.status === 'watching'
            ? 'Playing'
            : data.status === 'plan_to_watch'
              ? 'Plan to Play'
              : data.status === 'completed'
                ? 'Completed'
                : baseStatusInfo.label
      }
    : baseStatusInfo;
  const gameHours = Number(data.hoursPlayed) || 0;
  const gameCompletion = Math.min(100, Math.max(0, Math.round(Number(data.completionPercent) || 0)));
  const gamePlatform = data.selectedPlatform || data.platforms?.[0] || '';
  const userRating =
    typeof data.rating === 'number' && data.rating > 0 ? data.rating : null;
  const communityRating =
    typeof data.communityRating === 'number' && data.communityRating > 0
      ? data.communityRating
      : null;

  const totalEpisodes = typeof data.totalEpisodes === 'number' ? data.totalEpisodes : 0;
  const watchedEpisodes = typeof data.watchedEpisodesCount === 'number' ? data.watchedEpisodesCount : 0;
  const progressPercent =
    isTv && totalEpisodes > 0 ? Math.min(100, Math.round((watchedEpisodes / totalEpisodes) * 100)) : 0;
  const isCompleted = isTv ? totalEpisodes > 0 && watchedEpisodes >= totalEpisodes : data.status === 'completed';

  const universes = Array.isArray(data.universes)
    ? data.universes.filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
    : [];
  const isCrossover = Boolean(data.isCrossover || universes.length > 1 || linkedBoards.length > 0);
  const seasonNumber =
    typeof data.seasonNumber === 'number' && data.seasonNumber > 0 ? data.seasonNumber : null;
  const seasonPalette = seasonNumber ? getSeasonBadgePalette(seasonNumber) : null;

  return (
    <div className={`group relative w-[204px] select-none overflow-visible ${isFocusContextNeighbor ? 'opacity-85' : ''}`}>
      {/* Handles on 4 sides (24px target size, visible on hover, focus-within, or selected) */}
      <Handle
        type="target"
        position={Position.Left}
        id="left-target"
        aria-hidden="true"
        className={`!w-6 !h-6 !z-30 !bg-[var(--accent)] !border-2 !border-[var(--bg-primary)] opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 ${selected ? '!opacity-100' : ''} transition-opacity`}
      />
      <Handle
        type="source"
        position={Position.Right}
        id="right-source"
        aria-hidden="true"
        className={`!w-6 !h-6 !z-30 !bg-[var(--accent)] !border-2 !border-[var(--bg-primary)] opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 ${selected ? '!opacity-100' : ''} transition-opacity`}
      />
      <Handle
        type="target"
        position={Position.Top}
        id="top-target"
        aria-hidden="true"
        className={`!w-6 !h-6 !z-30 !bg-[var(--accent)] !border-2 !border-[var(--bg-primary)] opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 ${selected ? '!opacity-100' : ''} transition-opacity`}
      />
      <Handle
        type="source"
        position={Position.Bottom}
        id="bottom-source"
        aria-hidden="true"
        className={`!w-6 !h-6 !z-30 !bg-[var(--accent)] !border-2 !border-[var(--bg-primary)] opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 ${selected ? '!opacity-100' : ''} transition-opacity`}
      />

      {/* Library MediaCard-style portrait shell */}
      <div
        className={`franchise-media-node-shell flex flex-col rounded-2xl bg-[var(--card-bg)] border transition-all duration-200 shadow-xl ${
          selected
            ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/35 scale-[1.02]'
            : isFocusContextNeighbor
            ? 'border-dashed border-[var(--input-border)] hover:border-[var(--accent)]/70'
            : isCrossover
            ? 'border-fuchsia-400/60 ring-1 ring-fuchsia-400/20 hover:border-fuchsia-400'
            : 'border-[var(--border-light)] hover:border-[var(--accent)]'
        }`}
      >
        {/* Full-bleed Portrait Poster */}
        <div className="relative w-full aspect-[3/4] rounded-t-[15px] overflow-hidden bg-[var(--bg-primary)]">
          {data.posterUrl ? (
            <img
              src={data.posterUrl}
              alt={data.title}
              className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
              loading="lazy"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center bg-[var(--bg-secondary)] text-[var(--text-tertiary)] p-3 text-center">
              {isMovie && <Film className="w-8 h-8 mb-1.5 opacity-40" aria-hidden="true" />}
              {isTv && <Tv className="w-8 h-8 mb-1.5 opacity-40" aria-hidden="true" />}
              {isBook && <BookOpen className="w-8 h-8 mb-1.5 opacity-40" aria-hidden="true" />}
              {isGame && <Gamepad2 className="w-8 h-8 mb-1.5 opacity-40 text-violet-400" aria-hidden="true" />}
              <span className="text-[11px] font-medium text-[var(--text-secondary)] line-clamp-2">
                {data.title}
              </span>
            </div>
          )}

          {/* Top-left: Media Type Pill (matching MediaCard) */}
          <div className="absolute top-2 left-2 pointer-events-none">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-black/65 backdrop-blur-md border border-white/10 text-[10px] font-semibold text-white">
              {isGame ? (
                <Gamepad2 className="w-2.5 h-2.5 text-violet-300" aria-hidden="true" />
              ) : isTv ? (
                <Tv className="w-2.5 h-2.5 text-sky-300" aria-hidden="true" />
              ) : isBook ? (
                <BookOpen className="w-2.5 h-2.5 text-amber-300" aria-hidden="true" />
              ) : (
                <Film className="w-2.5 h-2.5 text-sky-300" aria-hidden="true" />
              )}
              <span>{isGame ? 'Game' : isMovie ? 'Movie' : isTv ? 'TV' : isBook ? 'Book' : 'Media'}</span>
            </span>
          </div>

          {/* Top-right: Quick Actions (Connect, Inspect, Delete) */}
          <div
            className={`absolute top-2 right-2 flex items-center gap-1 transition-opacity ${
              selected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
            }`}
          >
            {onConnectFromNode && (
              <CompactIconButton
                label={`Connect ${data.title} to another node`}
                title="Connect to another node"
                onClick={(e) => {
                  e.stopPropagation();
                  onConnectFromNode(id);
                }}
                className="nodrag nopan bg-black/65 backdrop-blur-md hover:bg-[var(--accent)] text-white hover:text-[var(--accent-fg)] border border-white/15"
              >
                <Link2 className="w-3 h-3" aria-hidden="true" />
              </CompactIconButton>
            )}
            <CompactIconButton
              label={`Inspect ${data.title} in Library`}
              title="Inspect / Edit in Library"
              onClick={(e) => {
                e.stopPropagation();
                onInspect?.(data);
              }}
              className="nodrag nopan bg-black/65 backdrop-blur-md hover:bg-[var(--accent)] text-white hover:text-[var(--accent-fg)] border border-white/15"
            >
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </CompactIconButton>
            {onDelete && (
              <CompactIconButton
                label={`Remove ${data.title} from board`}
                title="Remove from board"
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete(id);
                }}
                className="nodrag nopan bg-black/65 backdrop-blur-md hover:bg-rose-500 text-white border border-white/15"
              >
                <Trash2 className="w-3 h-3" aria-hidden="true" />
              </CompactIconButton>
            )}
          </div>

          {/* Bottom-left: Season Badge (for per-season TV nodes) */}
          {seasonNumber && seasonPalette && (
            <div
              className={`absolute bottom-2 left-2 px-1.5 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wider border backdrop-blur-md bg-black/75 ${seasonPalette.text} ${seasonPalette.border}`}
              title={data.seasonName || `Season ${seasonNumber}`}
            >
              S{seasonNumber}
            </div>
          )}

          {/* Bottom-right: Context neighbor pill when displayed in Focus View */}
          {isFocusContextNeighbor && (
            <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded-md bg-black/70 backdrop-blur-md border border-white/15 text-[9px] font-bold uppercase tracking-wider text-white/90">
              Crossover
            </span>
          )}
        </div>

        {/* Card Body (matching MediaCard metadata hierarchy) */}
        <div className="p-2.5 flex flex-col gap-1.5">
          <h4
            className="text-xs font-semibold text-[var(--text-primary)] leading-snug line-clamp-2 group-hover:text-[var(--accent-text)] transition-colors"
            title={data.title}
          >
            {data.title}
          </h4>

          {/* Line 2: Year (left) + Status badge (right) */}
          <div className="flex items-center justify-between gap-1.5 text-[11px] text-[var(--text-secondary)]">
            <span className="truncate font-medium">{data.year || 'N/A'}</span>
            {statusInfo ? (
              <span
                className={`text-[9px] font-medium px-1.5 py-0.5 rounded-md border shrink-0 ${statusInfo.className}`}
              >
                {statusInfo.label}
              </span>
            ) : (
              <span className="text-[9px] text-[var(--text-tertiary)] shrink-0">Unlisted</span>
            )}
          </div>

          {/* Game platform & compact progress row */}
          {isGame && (gamePlatform || gameHours > 0 || gameCompletion > 0) && (
            <div className="flex items-center justify-between gap-1 text-[10px]">
              {gamePlatform ? (
                <span className="px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-500/30 font-medium truncate max-w-[110px]">
                  {gamePlatform}
                </span>
              ) : (
                <span />
              )}
              {(gameHours > 0 || gameCompletion > 0) && (
                <span className="font-mono text-[var(--text-secondary)] shrink-0">
                  {gameHours > 0 ? `${gameHours}h` : ''}{gameHours > 0 && gameCompletion > 0 ? ' • ' : ''}{gameCompletion > 0 ? `${gameCompletion}%` : ''}
                </span>
              )}
            </div>
          )}

          {/* Ratings Row (matching MediaCard user + community badges) */}
          {(userRating !== null || communityRating !== null) && (
            <div className="flex items-center justify-end gap-1.5">
              {userRating !== null && (
                <span
                  className="inline-flex items-center gap-0.5 px-1.5 py-0 rounded-md bg-[var(--accent)]/15 border border-[var(--accent)]/30 text-[10px] font-bold text-[#ffd60a]"
                  title={`My Rating: ${userRating.toFixed(1)}`}
                >
                  <Star className="w-2.5 h-2.5 fill-[#ffd60a] text-[#ffd60a]" aria-hidden="true" />
                  <span>{userRating.toFixed(1)}</span>
                </span>
              )}
              {communityRating !== null && (
                <span
                  className="inline-flex items-center gap-0.5 px-1.5 py-0 rounded-md bg-[var(--bg-tertiary)] border border-[var(--border-light)] text-[10px] font-medium text-[var(--text-secondary)]"
                  title={`Community Rating: ${communityRating.toFixed(1)}`}
                >
                  <Globe className="w-2.5 h-2.5 text-sky-400" aria-hidden="true" />
                  <span className="font-bold text-[var(--text-primary)]">{communityRating.toFixed(1)}</span>
                </span>
              )}
            </div>
          )}

          {/* TV Progress Slim Track */}
          {isTv && totalEpisodes > 0 && (
            <div className="pt-1.5 border-t border-[var(--border-light)]/70 space-y-1">
              <div className="flex items-center justify-between text-[10px] text-[var(--text-secondary)] font-medium">
                <span>Episodes</span>
                <span className="font-mono text-[var(--text-primary)]">
                  {watchedEpisodes}/{totalEpisodes} ({progressPercent}%)
                </span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-[var(--bg-tertiary)] overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    isCompleted
                      ? 'bg-emerald-500'
                      : data.status === 'caught_up'
                      ? 'bg-sky-500'
                      : 'bg-gradient-to-r from-[var(--accent)] to-[#30d158]'
                  }`}
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>
          )}

          {/* Bridge & Focus Indicators Row */}
          {(isCrossover || nodeFocusViews.length > 0) && (
            <div className="pt-1.5 border-t border-[var(--border-light)]/70 flex items-center justify-between gap-1 flex-wrap">
              {isCrossover && (
                <div ref={bridgeRef} className="relative inline-block max-w-full">
                  {linkedBoards.length > 0 && onJumpToCanvas ? (
                    <>
                      <button
                        type="button"
                        aria-haspopup="menu"
                        aria-expanded={isBridgePopoverOpen}
                        onClick={(e) => {
                          e.stopPropagation();
                          setIsBridgePopoverOpen((prev) => !prev);
                        }}
                        className="nodrag nopan inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-fuchsia-500/15 hover:bg-fuchsia-500/25 border border-fuchsia-500/30 text-[var(--badge-purple-text)] text-[9px] font-bold uppercase tracking-wide max-w-full transition-colors cursor-pointer"
                        title={`Also on ${linkedBoards.length} other board${linkedBoards.length === 1 ? '' : 's'} — click to jump`}
                      >
                        <GitMerge className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                        <span className="truncate">Bridge • {linkedBoards.length + 1}</span>
                      </button>

                      {isBridgePopoverOpen && (
                        <div
                          role="menu"
                          aria-label={`Other boards containing ${data.title}`}
                          onClick={(e) => e.stopPropagation()}
                          className="nodrag nopan absolute left-0 top-full mt-1.5 z-50 w-56 rounded-xl bg-[var(--modal-bg)] border border-fuchsia-500/40 shadow-2xl p-1.5 space-y-1"
                        >
                          <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--badge-purple-text)]">
                            Also on {linkedBoards.length} other board{linkedBoards.length === 1 ? '' : 's'}
                          </div>
                          <div className="max-h-44 overflow-y-auto space-y-0.5">
                            {linkedBoards.map((board) => (
                              <button
                                key={board.canvasId}
                                type="button"
                                role="menuitem"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setIsBridgePopoverOpen(false);
                                  onJumpToCanvas(board.canvasId);
                                }}
                                className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-[var(--bg-hover)] transition-colors"
                              >
                                <div className="text-[11px] font-bold text-[var(--text-primary)] truncate">
                                  {board.canvasName}
                                </div>
                                <div className="text-[10px] text-[var(--text-tertiary)] truncate">
                                  {board.locationLabel}
                                </div>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </>
                  ) : (
                    <div
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-fuchsia-500/15 border border-fuchsia-500/30 text-[var(--badge-purple-text)] text-[9px] font-bold uppercase tracking-wide max-w-full"
                      title={universes.length > 0 ? `Bridges: ${universes.join(' ↔ ')}` : 'Crossover Bridge Node'}
                    >
                      <GitMerge className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">
                        {universes.length > 1 ? `Bridge • ${universes.length}` : 'Crossover'}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {nodeFocusViews.length > 0 && (
                <span
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[var(--bg-tertiary)] border border-[var(--border-light)] text-[9px] font-bold text-[var(--text-secondary)] shrink-0"
                  title={`In ${nodeFocusViews.length} focus view${nodeFocusViews.length === 1 ? '' : 's'}: ${nodeFocusViews.map((v) => v.name).join(', ')}`}
                >
                  <Crosshair className="w-2.5 h-2.5 text-[var(--accent-text)]" aria-hidden="true" />
                  <span>{nodeFocusViews.length}</span>
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Hover / Focus-Within Floating Focus View Switcher */}
      {nodeFocusViews.length > 0 && onEnterFocusView && (
        <div
          className="nodrag nopan absolute left-0 right-0 top-full pt-1.5 z-40 opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto group-focus-within:opacity-100 group-focus-within:pointer-events-auto transition-opacity duration-150"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="rounded-xl bg-[var(--modal-bg)]/95 backdrop-blur-md border border-[var(--border-light)] shadow-2xl p-1.5 space-y-1">
            <div className="px-1.5 text-[9px] font-bold uppercase tracking-wider text-[var(--text-tertiary)] flex items-center gap-1">
              <Crosshair className="w-2.5 h-2.5 text-[var(--accent-text)]" aria-hidden="true" />
              <span>Focus views</span>
            </div>
            <div className="flex flex-wrap gap-1">
              {nodeFocusViews.map((view) => {
                const isActive = view.id === activeFocusViewId;
                return (
                  <button
                    key={view.id}
                    type="button"
                    aria-pressed={isActive}
                    onClick={(e) => {
                      e.stopPropagation();
                      onEnterFocusView(view.id);
                    }}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold border transition-all cursor-pointer max-w-full ${
                      isActive
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--accent)]'
                        : 'bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border-[var(--border-light)]'
                    }`}
                    title={isActive ? `Currently viewing ${view.name}` : `Focus into ${view.name}`}
                  >
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: isActive ? 'currentColor' : (view.color || 'var(--accent)') }}
                      aria-hidden="true"
                    />
                    <span className="truncate">{view.name}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
});

FranchiseMediaNode.displayName = 'FranchiseMediaNode';
