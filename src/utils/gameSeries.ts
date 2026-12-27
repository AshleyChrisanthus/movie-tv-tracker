/**
 * Programmatic IGDB game series hierarchy engine.
 *
 * Groups raw IGDB collection/franchise game arrays into:
 * - `mainline`: distinct base games in chronological release order (TBD/upcoming last),
 *   each carrying nested `variants` (remasters, remakes, enhanced/expanded editions, ports)
 *   and `addons` (expansions, standalone expansions, DLCs).
 * - `bundlesAndOther`: bundles, packs, mods, forks, updates, and orphan entries whose parent
 *   is not present in the group.
 *
 * Mirrors `src/utils/franchise.ts` for games with smart variant-aware library matching so
 * owning/playing "Grand Theft Auto V Enhanced" resolves the "Grand Theft Auto V" series slot.
 */

import type {
  GameRelationKind,
  GameTypeCategory,
  MediaItem,
  MediaSearchResult,
  MediaStatus
} from '../types';
import { isMediaMatch } from './mediaMatch';

export const GAME_RELATION_LABELS: Record<GameRelationKind | GameTypeCategory, string> = {
  main_game: 'Main Game',
  remaster: 'Remaster',
  remake: 'Remake',
  expanded_game: 'Enhanced',
  edition: 'Edition',
  port: 'Port',
  expansion: 'Expansion',
  standalone_expansion: 'Standalone Expansion',
  dlc: 'DLC',
  bundle: 'Bundle',
  pack: 'Pack',
  mod: 'Mod',
  episode: 'Episode',
  season: 'Season',
  fork: 'Fork',
  update: 'Update',
  unknown: 'Game'
};

export interface GameSeriesChildEntry {
  game: MediaSearchResult;
  relation: GameRelationKind;
  relationLabel: string;
}

export interface GameSeriesMainlineEntry {
  game: MediaSearchResult;
  index: number;
  variants: GameSeriesChildEntry[];
  addons: GameSeriesChildEntry[];
}

export interface GameSeriesHierarchy {
  mainline: GameSeriesMainlineEntry[];
  bundlesAndOther: MediaSearchResult[];
}

export interface GameSeriesChildStatus extends GameSeriesChildEntry {
  isCurrent: boolean;
  isInLibrary: boolean;
  libraryItem: MediaItem | null;
  status: MediaStatus | null;
}

export interface GameSeriesSlotStatus {
  game: MediaSearchResult;
  index: number;
  isCurrent: boolean;
  currentVariantLabel: string | null;
  isInLibrary: boolean;
  libraryItem: MediaItem | null;
  status: MediaStatus | null;
  matchedViaVariant: {
    relation: GameRelationKind;
    relationLabel: string;
    versionTitle?: string | null;
    game: MediaSearchResult;
  } | null;
  variants: GameSeriesChildStatus[];
  addons: GameSeriesChildStatus[];
}

export interface GameSeriesFlatItemStatus {
  game: MediaSearchResult;
  isCurrent: boolean;
  isInLibrary: boolean;
  libraryItem: MediaItem | null;
  status: MediaStatus | null;
}

export interface GameSeriesStatusSummary {
  mainline: GameSeriesSlotStatus[];
  bundlesAndOther: GameSeriesFlatItemStatus[];
  completedMainlineCount: number;
  ownedMainlineCount: number;
  totalMainlineCount: number;
}

export interface NextSeriesGameInfo {
  game: MediaSearchResult;
  currentIndex: number;
  nextIndex: number;
  totalMainline: number;
  isAlreadyInLibrary: boolean;
  libraryItem: MediaItem | null;
  libraryStatus: MediaStatus | null;
  matchedViaVariantLabel: string | null;
}

const VARIANT_RELATIONS = new Set<GameRelationKind>([
  'remaster',
  'remake',
  'expanded_game',
  'edition',
  'port'
]);

const ADDON_RELATIONS = new Set<GameRelationKind>([
  'dlc',
  'expansion',
  'standalone_expansion'
]);

const BUNDLE_OR_OTHER_TYPES = new Set<GameTypeCategory>([
  'bundle',
  'pack',
  'mod',
  'fork',
  'update'
]);

const ORPHAN_CHILD_TYPES = new Set<GameTypeCategory>([
  'dlc',
  'expansion',
  'remaster',
  'remake',
  'expanded_game',
  'port',
  'edition'
]);

function toNumericId(raw: unknown): number | null {
  if (raw == null || raw === '') return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function getGameNumericId(game: MediaSearchResult): number | null {
  return toNumericId(game.igdbId ?? game.externalId);
}

function deriveRelationFromType(
  gameType: GameTypeCategory | undefined,
  fallback: GameRelationKind
): GameRelationKind {
  switch (gameType) {
    case 'remaster':
    case 'remake':
    case 'expanded_game':
    case 'port':
    case 'edition':
    case 'dlc':
    case 'expansion':
    case 'standalone_expansion':
      return gameType;
    default:
      return fallback;
  }
}

function sortGamesChronologically(games: MediaSearchResult[]): MediaSearchResult[] {
  return [...games].sort((a, b) => {
    const aDate = a.releaseDate || '';
    const bDate = b.releaseDate || '';
    if (aDate && bDate) {
      const cmp = aDate.localeCompare(bDate);
      if (cmp !== 0) return cmp;
    } else if (aDate && !bDate) {
      return -1;
    } else if (!aDate && bDate) {
      return 1;
    }
    return (a.title || '').localeCompare(b.title || '');
  });
}

function isMoreSpecificRelation(candidate: GameRelationKind, current: GameRelationKind): boolean {
  if (current === 'edition' && candidate !== 'edition') return true;
  if (current === 'dlc' && (candidate === 'expansion' || candidate === 'standalone_expansion')) return true;
  return false;
}

function getRelationLabel(relation: GameRelationKind, versionTitle?: string | null): string {
  const base = GAME_RELATION_LABELS[relation] || 'Version';
  if (relation === 'expanded_game' && versionTitle && /remaster/i.test(versionTitle)) {
    return 'Remaster';
  }
  return base;
}

/**
 * Resolve a raw IGDB series list into clean mainline slots with nested variants/add-ons
 * and a separated bundles/other bucket.
 */
export function buildGameSeriesHierarchy(games: MediaSearchResult[]): GameSeriesHierarchy {
  if (!Array.isArray(games) || games.length === 0) {
    return { mainline: [], bundlesAndOther: [] };
  }

  // Deduplicate by numeric IGDB ID (preserving first occurrence with richer fields if dupes exist)
  const byId = new Map<number, MediaSearchResult>();
  const orderedIds: number[] = [];
  for (const game of games) {
    const id = getGameNumericId(game);
    if (id == null) continue;
    if (!byId.has(id)) {
      byId.set(id, game);
      orderedIds.push(id);
    }
  }

  // Map childId -> { parentId, relation }
  const parentMap = new Map<number, { parentId: number; relation: GameRelationKind }>();

  const attach = (childId: number, parentId: number, relation: GameRelationKind) => {
    if (childId === parentId) return;
    if (!byId.has(childId) || !byId.has(parentId)) return;
    const existing = parentMap.get(childId);
    if (!existing) {
      parentMap.set(childId, { parentId, relation });
    } else if (existing.parentId === parentId && isMoreSpecificRelation(relation, existing.relation)) {
      parentMap.set(childId, { parentId, relation });
    }
  };

  // Pass 1: Child pointers (`versionParentId` and `parentGameId`)
  for (const id of orderedIds) {
    const game = byId.get(id)!;
    const vParent = toNumericId(game.versionParentId);
    if (vParent != null && byId.has(vParent)) {
      attach(id, vParent, deriveRelationFromType(game.gameType, 'edition'));
    }
    const pGame = toNumericId(game.parentGameId);
    if (pGame != null && byId.has(pGame)) {
      const rel = deriveRelationFromType(game.gameType, 'dlc');
      attach(id, pGame, rel);
    }
  }

  // Pass 2: Parent forward pointers (`remasters`, `remakes`, `expanded_games`, `ports`, `expansions`, `standalone_expansions`, `dlcs`)
  const forwardSpecs: Array<{
    key:
      | 'remasterIds'
      | 'remakeIds'
      | 'expandedGameIds'
      | 'portIds'
      | 'expansionIds'
      | 'standaloneExpansionIds'
      | 'dlcIds';
    relation: GameRelationKind;
  }> = [
    { key: 'remasterIds', relation: 'remaster' },
    { key: 'remakeIds', relation: 'remake' },
    { key: 'expandedGameIds', relation: 'expanded_game' },
    { key: 'portIds', relation: 'port' },
    { key: 'expansionIds', relation: 'expansion' },
    { key: 'standaloneExpansionIds', relation: 'standalone_expansion' },
    { key: 'dlcIds', relation: 'dlc' }
  ];

  for (const id of orderedIds) {
    const parent = byId.get(id)!;
    for (const spec of forwardSpecs) {
      const childIds = parent[spec.key];
      if (!Array.isArray(childIds)) continue;
      for (const rawChildId of childIds) {
        const childId = toNumericId(rawChildId);
        if (childId != null) {
          attach(childId, id, spec.relation);
        }
      }
    }
  }

  // Pass 3: Flatten multi-hop chains to root ancestor with cycle protection
  const resolveRoot = (startId: number): { rootId: number; relation: GameRelationKind } | null => {
    const direct = parentMap.get(startId);
    if (!direct) return null;

    const visited = new Set<number>([startId]);
    let current = direct.parentId;
    let relation = direct.relation;

    while (parentMap.has(current)) {
      if (visited.has(current)) {
        // Cycle detected: treat this node safely as unattached
        return null;
      }
      visited.add(current);
      const next = parentMap.get(current)!;
      current = next.parentId;
      // Preserve child's own specific relation unless it's generic edition
      if (relation === 'edition' && next.relation !== 'edition') {
        relation = next.relation;
      }
    }

    if (current === startId) return null;
    return { rootId: current, relation };
  };

  const variantsByRoot = new Map<number, GameSeriesChildEntry[]>();
  const addonsByRoot = new Map<number, GameSeriesChildEntry[]>();
  const unattachedRoots: MediaSearchResult[] = [];

  for (const id of orderedIds) {
    const game = byId.get(id)!;
    const resolved = resolveRoot(id);
    if (resolved) {
      const entry: GameSeriesChildEntry = {
        game,
        relation: resolved.relation,
        relationLabel: getRelationLabel(resolved.relation, game.versionTitle)
      };
      if (VARIANT_RELATIONS.has(resolved.relation)) {
        const list = variantsByRoot.get(resolved.rootId) || [];
        list.push(entry);
        variantsByRoot.set(resolved.rootId, list);
      } else if (ADDON_RELATIONS.has(resolved.relation)) {
        const list = addonsByRoot.get(resolved.rootId) || [];
        list.push(entry);
        addonsByRoot.set(resolved.rootId, list);
      } else {
        unattachedRoots.push(game);
      }
    } else {
      unattachedRoots.push(game);
    }
  }

  const mainlineGames: MediaSearchResult[] = [];
  const bundlesAndOther: MediaSearchResult[] = [];

  for (const game of unattachedRoots) {
    const gType = game.gameType || 'unknown';
    if (BUNDLE_OR_OTHER_TYPES.has(gType)) {
      bundlesAndOther.push(game);
    } else if (ORPHAN_CHILD_TYPES.has(gType)) {
      bundlesAndOther.push(game);
    } else {
      mainlineGames.push(game);
    }
  }

  const sortedMainline = sortGamesChronologically(mainlineGames);
  const mainline: GameSeriesMainlineEntry[] = sortedMainline.map((game, index) => {
    const id = getGameNumericId(game)!;
    const sortChildren = (list: GameSeriesChildEntry[]) =>
      [...list].sort((a, b) => {
        const aDate = a.game.releaseDate || '';
        const bDate = b.game.releaseDate || '';
        if (aDate && bDate) {
          const cmp = aDate.localeCompare(bDate);
          if (cmp !== 0) return cmp;
        } else if (aDate && !bDate) {
          return -1;
        } else if (!aDate && bDate) {
          return 1;
        }
        return a.game.title.localeCompare(b.game.title);
      });

    return {
      game,
      index,
      variants: sortChildren(variantsByRoot.get(id) || []),
      addons: sortChildren(addonsByRoot.get(id) || [])
    };
  });

  return {
    mainline,
    bundlesAndOther: sortGamesChronologically(bundlesAndOther)
  };
}

/**
 * Matches an IGDB MediaSearchResult against the user's library game items.
 */
export function matchGameToLibrary(
  game: MediaSearchResult,
  libraryGames: MediaItem[]
): MediaItem | null {
  if (!game || !Array.isArray(libraryGames) || libraryGames.length === 0) return null;
  const targetId = game.igdbId ?? game.externalId;
  const targetIdStr = targetId != null ? String(targetId) : null;

  if (targetIdStr) {
    const exactMatch = libraryGames.find(
      item =>
        item.type === 'game' &&
        ((item.igdbId != null && String(item.igdbId) === targetIdStr) ||
          (item.source === 'igdb' && item.externalId != null && String(item.externalId) === targetIdStr))
    );
    if (exactMatch) return exactMatch;
  }

  const dummy: Partial<MediaItem> = {
    type: 'game',
    source: 'igdb',
    externalId: targetId ?? undefined,
    igdbId: targetId ?? null,
    title: game.title,
    year: game.year
  };

  return libraryGames.find(item => item.type === 'game' && isMediaMatch(dummy, item)) || null;
}

function isSameGame(media: MediaItem, game: MediaSearchResult): boolean {
  const mediaIgdbId = media.igdbId ?? (media.source === 'igdb' ? media.externalId : null);
  const gameIgdbId = game.igdbId ?? game.externalId;
  if (mediaIgdbId != null && gameIgdbId != null && String(mediaIgdbId) === String(gameIgdbId)) {
    return true;
  }
  return isMediaMatch(media, {
    type: 'game',
    source: 'igdb',
    externalId: game.externalId,
    igdbId: gameIgdbId,
    title: game.title,
    year: game.year
  });
}

/**
 * Annotates a hierarchical game series with library ownership/completion status,
 * resolving variants (e.g. GTA V Enhanced) into their parent mainline slot.
 */
export function getGameSeriesWithLibraryStatus(
  games: MediaSearchResult[],
  currentGame: MediaItem,
  libraryGames: MediaItem[] = []
): GameSeriesStatusSummary {
  const hierarchy = buildGameSeriesHierarchy(games);
  let completedMainlineCount = 0;
  let ownedMainlineCount = 0;

  const mainline: GameSeriesSlotStatus[] = hierarchy.mainline.map(slot => {
    const baseIsCurrent = isSameGame(currentGame, slot.game);
    const baseLib = baseIsCurrent ? currentGame : matchGameToLibrary(slot.game, libraryGames);

    const variants: GameSeriesChildStatus[] = slot.variants.map(v => {
      const isCurrent = isSameGame(currentGame, v.game);
      const lib = isCurrent ? currentGame : matchGameToLibrary(v.game, libraryGames);
      return {
        ...v,
        isCurrent,
        isInLibrary: Boolean(lib),
        libraryItem: lib,
        status: lib ? lib.status : null
      };
    });

    const addons: GameSeriesChildStatus[] = slot.addons.map(a => {
      const isCurrent = isSameGame(currentGame, a.game);
      const lib = isCurrent ? currentGame : matchGameToLibrary(a.game, libraryGames);
      return {
        ...a,
        isCurrent,
        isInLibrary: Boolean(lib),
        libraryItem: lib,
        status: lib ? lib.status : null
      };
    });

    const currentVariant = variants.find(v => v.isCurrent);
    const currentAddon = addons.find(a => a.isCurrent);
    const isCurrent = baseIsCurrent || Boolean(currentVariant) || Boolean(currentAddon);
    const currentVariantLabel = currentVariant
      ? currentVariant.relationLabel
      : currentAddon
        ? currentAddon.relationLabel
        : null;

    // Prefer direct base library entry, otherwise resolve via owned variant (completed > watching > others)
    let effectiveLib = baseLib;
    let matchedViaVariant: GameSeriesSlotStatus['matchedViaVariant'] = null;

    if (!effectiveLib) {
      const ownedVariants = variants.filter(v => v.isInLibrary && v.libraryItem);
      if (ownedVariants.length > 0) {
        const prioritized =
          ownedVariants.find(v => v.status === 'completed') ||
          ownedVariants.find(v => v.status === 'watching') ||
          ownedVariants[0];
        effectiveLib = prioritized.libraryItem;
        matchedViaVariant = {
          relation: prioritized.relation,
          relationLabel: prioritized.relationLabel,
          versionTitle: prioritized.game.versionTitle ?? null,
          game: prioritized.game
        };
      }
    }

    if (effectiveLib) ownedMainlineCount++;
    if (effectiveLib?.status === 'completed') completedMainlineCount++;

    return {
      game: slot.game,
      index: slot.index,
      isCurrent,
      currentVariantLabel,
      isInLibrary: Boolean(effectiveLib),
      libraryItem: effectiveLib,
      status: effectiveLib ? effectiveLib.status : null,
      matchedViaVariant,
      variants,
      addons
    };
  });

  const bundlesAndOther: GameSeriesFlatItemStatus[] = hierarchy.bundlesAndOther.map(game => {
    const isCurrent = isSameGame(currentGame, game);
    const lib = isCurrent ? currentGame : matchGameToLibrary(game, libraryGames);
    return {
      game,
      isCurrent,
      isInLibrary: Boolean(lib),
      libraryItem: lib,
      status: lib ? lib.status : null
    };
  });

  return {
    mainline,
    bundlesAndOther,
    completedMainlineCount,
    ownedMainlineCount,
    totalMainlineCount: mainline.length
  };
}

/**
 * Identifies the next uncompleted mainline game in a series relative to the current game.
 * Works accurately even when viewing a remaster/edition/expansion of a base game.
 */
export function getNextSeriesGame(
  currentGame: MediaItem,
  games: MediaSearchResult[],
  libraryGames: MediaItem[] = []
): NextSeriesGameInfo | null {
  if (!currentGame || !Array.isArray(games) || games.length === 0) return null;
  const summary = getGameSeriesWithLibraryStatus(games, currentGame, libraryGames);
  const currentIndex = summary.mainline.findIndex(slot => slot.isCurrent);

  if (currentIndex === -1 || currentIndex >= summary.mainline.length - 1) {
    return null;
  }

  for (let i = currentIndex + 1; i < summary.mainline.length; i++) {
    const candidate = summary.mainline[i];
    if (candidate.status === 'completed') {
      continue;
    }
    return {
      game: candidate.game,
      currentIndex,
      nextIndex: candidate.index,
      totalMainline: summary.totalMainlineCount,
      isAlreadyInLibrary: candidate.isInLibrary,
      libraryItem: candidate.libraryItem,
      libraryStatus: candidate.status,
      matchedViaVariantLabel: candidate.matchedViaVariant?.relationLabel ?? null
    };
  }

  return null;
}

/**
 * Builds a valid Partial<MediaItem> payload from an IGDB MediaSearchResult ready for saveMediaItem.
 */
export function createMediaItemFromIGDBGame(
  game: MediaSearchResult,
  group?: { id: number; name: string; kind: 'collection' | 'franchise' },
  initialStatus: MediaStatus = 'plan_to_watch'
): Partial<MediaItem> {
  const igdbId = game.igdbId ?? game.externalId;
  return {
    type: 'game',
    source: 'igdb',
    externalId: igdbId,
    igdbId,
    title: game.title,
    year: game.year ?? 'N/A',
    releaseDate: game.releaseDate || '',
    overview: game.overview || '',
    posterUrl: game.posterUrl || null,
    backdropUrl: game.backdropUrl || null,
    communityRating: game.communityRating ?? null,
    communityRatingCount: game.communityRatingCount ?? null,
    genres: game.genres,
    platforms: game.platforms,
    selectedPlatform: game.platforms?.length === 1 ? game.platforms[0] : null,
    developer: game.developer,
    developers: game.developers,
    publisher: game.publisher,
    publishers: game.publishers,
    estimatedPlaytimeHours: game.estimatedPlaytimeHours ?? null,
    playtimeMainHours: game.playtimeMainHours ?? null,
    playtimeMainExtrasHours: game.playtimeMainExtrasHours ?? null,
    playtimeCompletionistHours: game.playtimeCompletionistHours ?? null,
    criticRating: game.criticRating ?? null,
    criticRatingCount: game.criticRatingCount ?? null,
    playerRating: game.playerRating ?? null,
    playerRatingCount: game.playerRatingCount ?? null,
    gameType: game.gameType,
    parentGameId: game.parentGameId ?? null,
    parentGameName: game.parentGameName ?? null,
    versionParentId: game.versionParentId ?? null,
    versionParentName: game.versionParentName ?? null,
    versionTitle: game.versionTitle ?? null,
    gameFranchiseId: group?.kind === 'franchise' ? group.id : (game.gameFranchiseId ?? null),
    gameFranchiseName: group?.kind === 'franchise' ? group.name : (game.gameFranchiseName ?? null),
    gameCollectionId: group?.kind === 'collection' ? group.id : (game.gameCollectionId ?? null),
    gameCollectionName: group?.kind === 'collection' ? group.name : (game.gameCollectionName ?? null),
    ...(game.gameFranchises?.length ? { gameFranchises: game.gameFranchises } : {}),
    ...(game.gameCollections?.length ? { gameCollections: game.gameCollections } : {}),
    status: initialStatus,
    hoursPlayed: 0,
    completionPercent: initialStatus === 'completed' ? 100 : 0,
    totalSeasons: 0,
    totalEpisodes: 1,
    watchedEpisodesCount: initialStatus === 'completed' ? 1 : 0
  };
}
