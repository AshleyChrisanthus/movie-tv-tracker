import React, { useEffect, useMemo, useState } from 'react';
import {
  Clock,
  ExternalLink,
  Play,
  Star,
  Gamepad2,
  Plus,
  Check,
  Image as ImageIcon,
  X,
  Users,
  Sparkles,
  Calendar
} from 'lucide-react';
import type {
  GamePlaytimeTarget,
  GameRelatedEntry,
  GameSimilarEntry,
  MediaItem
} from '../types';
import { getAllMedia, saveMediaItem } from '../db/index';
import { updateGameExtras } from '../db/gameSeriesCache';
import { syncGameMetadata } from '../services/api';
import { GAME_RELATION_LABELS } from '../utils/gameSeries';

export interface GameRichDetailsSectionProps {
  media: MediaItem;
  compact?: boolean;
  onUpdated?: () => void;
  onUpdate?: (updated: MediaItem) => void;
  onNotice?: (notice: { success: boolean; message: string }) => void;
}

export const GameRichDetailsSection: React.FC<GameRichDetailsSectionProps> = ({
  media,
  compact = false,
  onUpdated,
  onUpdate,
  onNotice
}) => {
  const [libraryGames, setLibraryGames] = useState<MediaItem[]>([]);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [addingId, setAddingId] = useState<number | null>(null);

  useEffect(() => {
    if (media.type !== 'game') return;
    let active = true;
    getAllMedia().then(all => {
      if (active) setLibraryGames(all.filter(m => m.type === 'game'));
    }).catch(() => {});
    return () => { active = false; };
  }, [media.id, media.type]);

  useEffect(() => {
    if (!lightboxUrl) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxUrl(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxUrl]);

  const completedDlcSet = useMemo(() => new Set(media.completedDlcIds || []), [media.completedDlcIds]);

  const libraryByIgdbId = useMemo(() => {
    const map = new Map<string, MediaItem>();
    for (const g of libraryGames) {
      const gid = g.igdbId ?? (g.source === 'igdb' ? g.externalId : null);
      if (gid != null) map.set(String(gid), g);
    }
    return map;
  }, [libraryGames]);

  if (media.type !== 'game') return null;

  const hasThreeTierPlaytime =
    Boolean(media.playtimeMainHours) ||
    Boolean(media.playtimeMainExtrasHours) ||
    Boolean(media.playtimeCompletionistHours);

  const activeTarget: GamePlaytimeTarget = media.playtimeTarget || 'main_extras';
  const currentHoursPlayed = Number(media.hoursPlayed) || 0;

  const dlcAndExpansions = (media.relatedGames || []).filter(
    r => r.relation === 'dlc' || r.relation === 'expansion' || r.relation === 'standalone_expansion'
  );
  const alternateVersions = (media.relatedGames || []).filter(
    r => r.relation === 'remake' || r.relation === 'remaster' || r.relation === 'expanded_game' || r.relation === 'port' || r.relation === 'edition'
  );
  const galleryImages = Array.from(new Set([...(media.screenshots || []), ...(media.artworks || [])])).slice(0, 10);

  const mp = media.multiplayerInfo;
  const mpBadges: string[] = [];
  if (mp?.onlineCoop) mpBadges.push(mp.maxOnlineCoopPlayers ? `Online Co-op (${mp.maxOnlineCoopPlayers})` : 'Online Co-op');
  if (mp?.offlineCoop) mpBadges.push(mp.maxOfflineCoopPlayers ? `Couch Co-op (${mp.maxOfflineCoopPlayers})` : 'Couch Co-op');
  if (mp?.campaignCoop) mpBadges.push('Campaign Co-op');
  if (mp?.splitscreen) mpBadges.push('Split-screen');
  if (mp?.lanCoop) mpBadges.push('LAN Co-op');
  if (mp?.maxOnlinePlayers && !mp.onlineCoop) mpBadges.push(`Online (${mp.maxOnlinePlayers})`);

  const handleSelectPlaytimeTarget = async (target: GamePlaytimeTarget, hours: number | null | undefined) => {
    const updated = await updateGameExtras(media.id, {
      playtimeTarget: target,
      ...(hours && hours > 0 ? { estimatedPlaytimeHours: hours } : {})
    });
    if (updated) {
      onUpdate?.(updated);
      onUpdated?.();
    }
  };

  const handleToggleDlcCompleted = async (dlcId: number) => {
    const next = new Set(completedDlcSet);
    if (next.has(dlcId)) next.delete(dlcId);
    else next.add(dlcId);
    const updated = await updateGameExtras(media.id, { completedDlcIds: Array.from(next) });
    if (updated) {
      onUpdate?.(updated);
      onUpdated?.();
    }
  };

  const handleAddRelatedOrSimilar = async (entry: GameRelatedEntry | GameSimilarEntry) => {
    setAddingId(entry.id);
    try {
      const saved = await saveMediaItem(
        {
          type: 'game',
          source: 'igdb',
          externalId: entry.id,
          igdbId: entry.id,
          title: entry.title,
          year: entry.year ?? 'N/A',
          releaseDate: entry.releaseDate || '',
          posterUrl: entry.posterUrl || null,
          communityRating: entry.communityRating ?? null,
          status: 'plan_to_watch',
          hoursPlayed: 0,
          completionPercent: 0,
          totalSeasons: 0,
          totalEpisodes: 1,
          watchedEpisodesCount: 0,
          ...('platforms' in entry && entry.platforms ? { platforms: entry.platforms } : {}),
          ...('genres' in entry && entry.genres ? { genres: entry.genres } : {}),
          ...('relation' in entry ? { gameType: entry.gameType } : {})
        },
        []
      );
      onNotice?.({ success: true, message: `Added "${entry.title}" to Plan to Play!` });
      onUpdated?.();
      const all = await getAllMedia();
      setLibraryGames(all.filter(m => m.type === 'game'));
      syncGameMetadata(saved).then(() => onUpdated?.()).catch(() => {});
    } catch (err) {
      onNotice?.({
        success: false,
        message: `Failed to add "${entry.title}": ${err instanceof Error ? err.message : String(err)}`
      });
    } finally {
      setAddingId(null);
    }
  };

  const hasOriginBanner = Boolean(media.versionParentName || media.parentGameName);
  const hasRatingsSplit = Boolean(media.criticRating != null || media.playerRating != null);
  const hasStoreOrTrailers = Boolean(media.storeLinks?.length || media.trailers?.length);
  const hasGameplayMeta = Boolean(
    media.gameModes?.length ||
      mpBadges.length ||
      media.playerPerspectives?.length ||
      media.themes?.length ||
      media.gameEngines?.length ||
      media.certification
  );

  if (
    !hasOriginBanner &&
    !hasThreeTierPlaytime &&
    dlcAndExpansions.length === 0 &&
    alternateVersions.length === 0 &&
    !hasRatingsSplit &&
    !hasStoreOrTrailers &&
    !hasGameplayMeta &&
    !(media.platformReleaseDates && media.platformReleaseDates.length > 1) &&
    galleryImages.length === 0 &&
    !(media.similarGames && media.similarGames.length > 0)
  ) {
    return null;
  }

  return (
    <div className={compact ? 'space-y-3 mx-4 mb-4' : 'space-y-3'}>
      {/* Origin Banner if viewing a remaster/edition/DLC */}
      {hasOriginBanner && (
        <div className="px-3 py-2 rounded-xl bg-[var(--badge-purple-bg)] border border-[var(--badge-purple-border)] text-xs text-[var(--badge-purple-text)] flex items-center gap-2 flex-wrap">
          <Sparkles className="w-3.5 h-3.5 shrink-0" />
          <span>
            <strong className="font-bold">
              {media.gameType ? GAME_RELATION_LABELS[media.gameType] : 'Version'}
            </strong>{' '}
            of{' '}
            <strong className="font-bold text-[var(--text-primary)]">
              {media.versionParentName || media.parentGameName}
            </strong>
            {media.versionTitle ? ` (${media.versionTitle})` : ''}
          </span>
        </div>
      )}

      {/* 3-Tier Playtime ("How Long to Beat") */}
      {hasThreeTierPlaytime && (
        <div className="p-3.5 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-light)] space-y-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--text-primary)]">
              <Clock className="w-3.5 h-3.5 text-violet-400" />
              <span>How Long to Beat</span>
            </div>
            {media.estimatedPlaytimeHours && media.estimatedPlaytimeHours > 0 && currentHoursPlayed > 0 && (
              <span className="text-[11px] font-mono text-[var(--text-secondary)]">
                {Math.max(0, Math.round((media.estimatedPlaytimeHours - currentHoursPlayed) * 10) / 10)}h remaining
              </span>
            )}
          </div>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { key: 'main' as const, label: 'Main Story', hours: media.playtimeMainHours },
                { key: 'main_extras' as const, label: 'Main + Sides', hours: media.playtimeMainExtrasHours },
                { key: 'completionist' as const, label: '100%', hours: media.playtimeCompletionistHours }
              ]
            ).map(tier => {
              const isSelected = activeTarget === tier.key && tier.hours != null;
              return (
                <button
                  key={tier.key}
                  type="button"
                  disabled={!tier.hours}
                  aria-pressed={isSelected}
                  onClick={() => handleSelectPlaytimeTarget(tier.key, tier.hours)}
                  className={`p-2 rounded-lg border text-center transition-all ${
                    !tier.hours
                      ? 'bg-[var(--bg-secondary)]/50 border-[var(--border-light)] text-[var(--text-tertiary)] cursor-not-allowed opacity-60'
                      : isSelected
                        ? 'bg-[var(--badge-purple-bg)] border-[var(--badge-purple-border)] text-[var(--badge-purple-text)] shadow-xs cursor-pointer'
                        : 'bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] border-[var(--border-light)] text-[var(--text-primary)] cursor-pointer'
                  }`}
                >
                  <div className="text-[10px] font-semibold opacity-80">{tier.label}</div>
                  <div className="text-xs font-bold font-mono mt-0.5">
                    {tier.hours ? `~${tier.hours}h` : '—'}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Critic vs Player Score Split + Gameplay & Co-op Metadata */}
      {(hasRatingsSplit || hasGameplayMeta) && (
        <div className="p-3.5 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-light)] space-y-2.5 text-xs">
          {hasRatingsSplit && (
            <div className="flex flex-wrap items-center gap-2">
              {media.criticRating != null && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--badge-emerald-bg)] text-[var(--badge-emerald-text)] border border-[var(--badge-emerald-border)] font-bold">
                  <Star className="w-3 h-3 fill-current" />
                  <span>Critics {media.criticRating.toFixed(1)}</span>
                  {media.criticRatingCount ? (
                    <span className="font-normal opacity-80">({media.criticRatingCount})</span>
                  ) : null}
                </span>
              )}
              {media.playerRating != null && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--badge-amber-bg)] text-[var(--badge-amber-text)] border border-[var(--badge-amber-border)] font-bold">
                  <Users className="w-3 h-3" />
                  <span>Players {media.playerRating.toFixed(1)}</span>
                  {media.playerRatingCount ? (
                    <span className="font-normal opacity-80">({media.playerRatingCount})</span>
                  ) : null}
                </span>
              )}
              {media.certification && (
                <span className="px-2 py-1 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-light)] font-bold text-[var(--text-primary)]">
                  {media.certification}
                </span>
              )}
            </div>
          )}

          {hasGameplayMeta && (
            <div className="flex flex-wrap gap-1.5">
              {!hasRatingsSplit && media.certification && (
                <span className="px-2 py-0.5 rounded-md bg-[var(--bg-secondary)] border border-[var(--border-light)] text-[11px] font-bold text-[var(--text-primary)]">
                  {media.certification}
                </span>
              )}
              {(media.gameModes || []).map(mode => (
                <span
                  key={mode}
                  className="px-2 py-0.5 rounded-md bg-[var(--accent-bg)] text-[var(--accent-text)] border border-[var(--accent)]/25 text-[11px] font-semibold"
                >
                  {mode}
                </span>
              ))}
              {mpBadges.map(badge => (
                <span
                  key={badge}
                  className="px-2 py-0.5 rounded-md bg-[var(--badge-sky-bg)] text-[var(--badge-sky-text)] border border-[var(--badge-sky-border)] text-[11px] font-semibold"
                >
                  {badge}
                </span>
              ))}
              {(media.playerPerspectives || []).map(p => (
                <span
                  key={p}
                  className="px-2 py-0.5 rounded-md bg-[var(--bg-secondary)] text-[var(--text-secondary)] border border-[var(--border-light)] text-[11px]"
                >
                  {p}
                </span>
              ))}
              {(media.themes || []).slice(0, 6).map(t => (
                <span
                  key={t}
                  className="px-2 py-0.5 rounded-md bg-[var(--badge-purple-bg)] text-[var(--badge-purple-text)] border border-[var(--badge-purple-border)] text-[11px]"
                >
                  {t}
                </span>
              ))}
              {(media.gameEngines || []).slice(0, 2).map(e => (
                <span
                  key={e}
                  className="px-2 py-0.5 rounded-md bg-[var(--bg-secondary)] text-[var(--text-tertiary)] border border-[var(--border-light)] text-[11px] font-mono"
                >
                  Engine: {e}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* DLCs, Expansions & Alternate Versions Card */}
      {(dlcAndExpansions.length > 0 || alternateVersions.length > 0) && (
        <div className="p-3.5 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-light)] space-y-3 text-xs">
          {alternateVersions.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--badge-purple-text)]">
                Remakes, Remasters &amp; Editions
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {alternateVersions.map(item => {
                  const matched = libraryByIgdbId.get(String(item.id));
                  return (
                    <div
                      key={`${item.relation}_${item.id}`}
                      className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-light)]"
                    >
                      <div className="min-w-0">
                        <span className="text-[9px] font-bold uppercase px-1.5 py-0.2 rounded bg-[var(--badge-purple-bg)] text-[var(--badge-purple-text)] border border-[var(--badge-purple-border)] mr-1.5">
                          {GAME_RELATION_LABELS[item.relation]}
                        </span>
                        {item.year && item.year !== 'N/A' && (
                          <span className="text-[10px] text-[var(--text-tertiary)] font-mono">{item.year}</span>
                        )}
                        <div className="font-semibold text-[var(--text-primary)] truncate mt-0.5" title={item.title}>
                          {item.title}
                        </div>
                      </div>
                      {matched ? (
                        <button
                          type="button"
                          onClick={() => onUpdate?.(matched)}
                          className="px-2 py-1 rounded bg-[var(--accent-bg)] text-[var(--accent-text)] border border-[var(--accent)]/30 text-[10px] font-bold shrink-0 cursor-pointer"
                        >
                          View
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={addingId === item.id}
                          onClick={() => handleAddRelatedOrSimilar(item)}
                          className="flex items-center gap-0.5 px-2 py-1 rounded bg-[var(--accent)]/15 hover:bg-[var(--accent)] text-[var(--accent-text)] hover:text-[var(--accent-fg)] border border-[var(--accent)]/30 text-[10px] font-bold shrink-0 cursor-pointer disabled:opacity-50"
                        >
                          <Plus className="w-2.5 h-2.5" />
                          <span>Add</span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {dlcAndExpansions.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--badge-sky-text)]">
                  DLCs &amp; Expansions
                </span>
                <span className="text-[10px] font-mono text-[var(--text-secondary)]">
                  {dlcAndExpansions.filter(d => completedDlcSet.has(d.id)).length}/{dlcAndExpansions.length} completed
                </span>
              </div>
              <div className="space-y-1.5">
                {dlcAndExpansions.map(item => {
                  const isDone = completedDlcSet.has(item.id);
                  const matched = libraryByIgdbId.get(String(item.id));
                  return (
                    <div
                      key={`${item.relation}_${item.id}`}
                      className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-light)]"
                    >
                      <button
                        type="button"
                        aria-pressed={isDone}
                        onClick={() => handleToggleDlcCompleted(item.id)}
                        className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <span
                          className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 transition-colors ${
                            isDone
                              ? 'bg-emerald-500 border-emerald-400 text-white'
                              : 'border-[var(--border-light)] bg-[var(--bg-primary)]'
                          }`}
                        >
                          {isDone && <Check className="w-3 h-3" />}
                        </span>
                        <span className="min-w-0">
                          <span className={`font-semibold block truncate ${isDone ? 'line-through text-[var(--text-tertiary)]' : 'text-[var(--text-primary)]'}`}>
                            {item.title}
                          </span>
                          <span className="text-[10px] text-[var(--text-tertiary)]">
                            {GAME_RELATION_LABELS[item.relation]}
                            {item.year && item.year !== 'N/A' ? ` • ${item.year}` : ''}
                          </span>
                        </span>
                      </button>
                      {matched ? (
                        <button
                          type="button"
                          onClick={() => onUpdate?.(matched)}
                          className="px-2 py-0.5 rounded bg-[var(--accent-bg)] text-[var(--accent-text)] border border-[var(--accent)]/30 text-[10px] font-bold shrink-0 cursor-pointer"
                        >
                          Open
                        </button>
                      ) : item.relation === 'standalone_expansion' || item.relation === 'expansion' ? (
                        <button
                          type="button"
                          disabled={addingId === item.id}
                          onClick={() => handleAddRelatedOrSimilar(item)}
                          className="px-2 py-0.5 rounded bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-light)] text-[10px] font-semibold shrink-0 cursor-pointer"
                          title="Add as separate library entry"
                        >
                          + Library
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Where to Play / Buy & Official Trailers */}
      {hasStoreOrTrailers && (
        <div className="p-3.5 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-light)] space-y-2.5 text-xs">
          {media.storeLinks && media.storeLinks.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold text-[var(--text-primary)]">Where to Play / Official Links</div>
              <div className="flex flex-wrap gap-1.5">
                {media.storeLinks.map(link => (
                  <a
                    key={link.url}
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] border border-[var(--border-light)] text-[var(--text-primary)] font-semibold transition-colors"
                  >
                    <span>{link.label}</span>
                    <ExternalLink className="w-3 h-3 opacity-70" />
                  </a>
                ))}
              </div>
            </div>
          )}

          {media.trailers && media.trailers.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold text-[var(--text-primary)]">Trailers</div>
              <div className="flex flex-wrap gap-1.5">
                {media.trailers.slice(0, 4).map(t => (
                  <a
                    key={t.videoId}
                    href={t.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--badge-red-bg)] hover:brightness-95 border border-[var(--badge-red-border)] text-[var(--badge-red-text)] font-semibold transition-colors"
                  >
                    <Play className="w-3 h-3 fill-current" />
                    <span className="truncate max-w-[180px]">{t.name}</span>
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Per-Platform Release Dates */}
      {media.platformReleaseDates && media.platformReleaseDates.length > 1 && (
        <div className="p-3.5 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-light)] space-y-2 text-xs">
          <div className="flex items-center gap-1.5 font-bold text-[var(--text-primary)]">
            <Calendar className="w-3.5 h-3.5 text-sky-400" />
            <span>Platform Release Dates</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
            {media.platformReleaseDates.slice(0, 9).map(prd => (
              <div
                key={prd.platform}
                className="p-2 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-light)]"
              >
                <div className="text-[10px] font-bold text-[var(--text-secondary)] truncate">{prd.platform}</div>
                <div className="text-[11px] font-mono text-[var(--text-primary)] mt-0.5 truncate">{prd.human}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Screenshots & Artwork Gallery Strip */}
      {galleryImages.length > 0 && (
        <div className="p-3.5 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-light)] space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--text-primary)]">
            <ImageIcon className="w-3.5 h-3.5 text-violet-400" />
            <span>Screenshots &amp; Artwork</span>
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-thin">
            {galleryImages.map((url, idx) => (
              <button
                key={url}
                type="button"
                onClick={() => setLightboxUrl(url)}
                aria-label={`View screenshot ${idx + 1} full size`}
                className="w-40 aspect-video rounded-lg overflow-hidden border border-[var(--border-light)] hover:border-violet-400 shrink-0 cursor-pointer bg-[var(--bg-tertiary)]"
              >
                <img src={url} alt={`${media.title} screenshot ${idx + 1}`} className="w-full h-full object-cover" loading="lazy" />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Similar Games Discovery Rail */}
      {media.similarGames && media.similarGames.length > 0 && (
        <div className="p-3.5 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-light)] space-y-2.5">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-[var(--text-primary)]">More Like This</h4>
            <span className="text-[10px] text-[var(--text-tertiary)]">IGDB Similar Games</span>
          </div>
          <div className="flex gap-2.5 overflow-x-auto pb-1 scrollbar-thin">
            {media.similarGames.map(sim => {
              const matched = libraryByIgdbId.get(String(sim.id));
              return (
                <div
                  key={sim.id}
                  className="w-28 sm:w-32 shrink-0 rounded-xl overflow-hidden bg-[var(--card-bg)] border border-[var(--border-light)] flex flex-col"
                >
                  <div className="relative aspect-[3/4] w-full bg-[var(--bg-tertiary)] overflow-hidden">
                    {sim.posterUrl ? (
                      <img src={sim.posterUrl} alt={sim.title} className="w-full h-full object-cover" loading="lazy" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-[var(--text-tertiary)]">
                        <Gamepad2 className="w-6 h-6 opacity-40" />
                      </div>
                    )}
                    {sim.communityRating ? (
                      <span className="absolute bottom-1 left-1 flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-black/75 text-[9px] font-bold text-[#ffd60a]">
                        <Star className="w-2 h-2 fill-[#ffd60a]" />
                        {sim.communityRating.toFixed(1)}
                      </span>
                    ) : null}
                  </div>
                  <div className="p-1.5 flex flex-col flex-1 justify-between gap-1">
                    <div className="text-[11px] font-semibold text-[var(--text-primary)] line-clamp-2 leading-tight" title={sim.title}>
                      {sim.title}
                    </div>
                    {matched ? (
                      <button
                        type="button"
                        onClick={() => onUpdate?.(matched)}
                        className="w-full py-0.5 rounded bg-[var(--accent-bg)] text-[var(--accent-text)] border border-[var(--accent)]/30 text-[9px] font-bold cursor-pointer"
                      >
                        In Library
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={addingId === sim.id}
                        onClick={() => handleAddRelatedOrSimilar(sim)}
                        className="w-full flex items-center justify-center gap-0.5 py-0.5 rounded bg-[var(--accent)]/15 hover:bg-[var(--accent)] text-[var(--accent-text)] hover:text-[var(--accent-fg)] border border-[var(--accent)]/30 text-[9px] font-bold cursor-pointer disabled:opacity-50"
                      >
                        <Plus className="w-2.5 h-2.5" />
                        <span>Add</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Fullscreen Screenshot Lightbox */}
      {lightboxUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Screenshot preview"
          onClick={() => setLightboxUrl(null)}
          className="fixed inset-0 z-[120] bg-black/90 flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setLightboxUrl(null)}
            aria-label="Close screenshot preview"
            className="absolute top-4 right-4 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxUrl}
            alt="Full size screenshot"
            onClick={e => e.stopPropagation()}
            className="max-w-full max-h-[88vh] rounded-xl shadow-2xl object-contain"
          />
        </div>
      )}
    </div>
  );
};
