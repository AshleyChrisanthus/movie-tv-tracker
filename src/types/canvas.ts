import type { MediaType, MediaStatus, MediaSource } from './media';

/**
 * Types of relationships between canvas items.
 */
export type CanvasEdgeType =
  | 'chronological' // In-universe story order
  | 'release'       // Release year/date order
  | 'sequel'        // Direct sequel
  | 'prequel'       // Direct prequel
  | 'spinoff'       // Branching spin-off
  | 'crossover'     // Character/story crossover
  | 'custom';       // User-specified relation

/**
 * Per-season metadata summary attached to TV show canvas nodes.
 */
export interface CanvasSeasonEntry {
  seasonNumber: number;
  name?: string;
  airDate?: string;
  episodeCount?: number;
  watchedCount?: number;
  status?: MediaStatus;
  posterUrl?: string | null;
  overview?: string;
}

/**
 * Metadata carried within a single canvas node.
 */
export interface CanvasNodeData {
  mediaId?: string;                        // Foreign key to MediaItem.id if in library
  title: string;                           // Display title
  year?: number | string;                  // Release year or 'N/A'
  releaseDate?: string;                    // ISO date or YYYY-MM-DD
  type: MediaType | 'group' | 'note';      // 'movie' | 'tv' | 'book' | 'group' | 'note'
  posterUrl?: string | null;               // Poster or cover artwork
  backdropUrl?: string | null;             // Backdrop image
  status?: MediaStatus;                    // Library status ('watching', 'completed', etc.)
  rating?: number | null;                  // User rating
  communityRating?: number | null;         // Community / IMDb / TMDB rating
  source?: MediaSource;                    // 'tmdb' | 'tvmaze' | 'itunes' | 'openlibrary' | 'custom'
  externalId?: string | number;            // TMDB or TVMaze ID
  tmdbId?: string | number | null;         // Explicit TMDB ID (paired with `type` to prevent movie/TV collisions)
  imdbId?: string | null;                  // Explicit IMDb ID (e.g. 'tt6263850')
  igdbId?: number | string | null;         // Explicit IGDB ID for games (Issue #77)
  platforms?: string[];                    // Available game platforms
  selectedPlatform?: string | null;        // User's selected platform for playing
  developer?: string;                      // Primary game developer
  developers?: string[];                   // Game developers array
  publishers?: string[];                   // Game publishers array
  hoursPlayed?: number;                    // User's hours played
  estimatedPlaytimeHours?: number | null;  // Estimated normal playthrough hours
  completionPercent?: number;              // User's completion percentage (0 - 100)
  gameFranchiseId?: number | string | null;// IGDB Franchise ID
  gameFranchiseName?: string | null;       // IGDB Franchise Name
  gameCollectionId?: number | string | null;// IGDB Collection / Series ID
  gameCollectionName?: string | null;      // IGDB Collection / Series Name
  universes?: string[];                    // Universe/franchise memberships for crossover bridge nodes
  isCrossover?: boolean;                   // True when node bridges 2+ franchises/universes
  totalEpisodes?: number;                  // Episode count for shows
  watchedEpisodesCount?: number;           // Watched episode count
  seasonNumber?: number | null;            // Optional specific season number for per-season TV nodes
  seasonName?: string | null;              // Optional season title (e.g. 'Season 2')
  seriesTitle?: string | null;             // Parent series title for per-season nodes (e.g. 'Loki')
  seasons?: CanvasSeasonEntry[];           // Optional multi-season metadata for calendar expansion
  overview?: string;                       // Synopsis
  label?: string;                          // Title/label for group or note
  description?: string;                    // Subtitle or description
  color?: string;                          // Border or highlight accent color
  collectionId?: number | string;          // TMDB collection ID if imported
  collectionName?: string | null;          // TMDB collection name (e.g. 'Star Wars Collection')
  [key: string]: unknown;
}

/**
 * Graph node structure for React Flow and Dexie persistence.
 */
export interface CanvasNode {
  id: string;
  type?: 'mediaNode' | 'groupNode' | 'noteNode' | string;
  position: { x: number; y: number };
  data: CanvasNodeData;
  width?: number;
  height?: number;
  style?: Record<string, string | number>;
  selected?: boolean;
}

/**
 * Graph edge connection between two nodes.
 */
export interface CanvasEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
  relationType?: CanvasEdgeType;
  label?: string;
  animated?: boolean;
  style?: Record<string, string | number>;
}

/**
 * Saved in-place filtered slice of a board (zero node duplication).
 * A single node ID may belong to multiple focus views on the same board.
 */
export interface CanvasFocusView {
  id: string;
  name: string;
  description?: string;
  color?: string;
  nodeIds: string[];
  includeDirectCrossovers?: boolean;
  createdAt: string;
  updatedAt: string;
}

/**
 * Nested folder entity used to organize Franchise Canvas boards.
 * May sit at root, inside another folder (`parentFolderId`), or inside a board (`parentCanvasId`).
 * Persisted in Dexie `settings` under `canvas_folders`.
 */
export interface CanvasFolder {
  id: string;
  name: string;
  parentFolderId?: string | null;
  parentCanvasId?: string | null;
  color?: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * Franchise Canvas board entity stored in Dexie `canvases` table.
 */
export interface FranchiseCanvas {
  id: string;                              // e.g. `canvas_mcu_1711234567`
  name: string;                            // e.g. "Marvel Cinematic Universe"
  description?: string;                    // e.g. "Sacred Timeline & Multiverse Spinoffs"
  coverImage?: string;                     // Board thumbnail or banner
  folderId?: string | null;                // Containing folder ID (null/undefined = root; cleared when parentCanvasId is set)
  parentCanvasId?: string | null;          // Optional parent board ID (sub-board hierarchy)
  focusViews?: CanvasFocusView[];          // Optional saved in-place filtered focus views
  nodes: CanvasNode[];                     // Node elements
  edges: CanvasEdge[];                     // Connection arrows
  viewport?: { x: number; y: number; zoom: number };
  createdAt: string;                       // ISO date
  updatedAt: string;                       // ISO date
}

/**
 * Standalone portable JSON envelope for exporting/importing a single Franchise Canvas board.
 */
export interface FranchiseCanvasExportPayload {
  schemaVersion: 1;
  app: 'BingeLog';
  exportedAt: string;
  canvas: {
    name: string;
    description?: string;
    folderPath?: string[];
    parentBoardName?: string;
    focusViews?: CanvasFocusView[];
    nodes: CanvasNode[];
    edges: CanvasEdge[];
    viewport?: { x: number; y: number; zoom: number };
  };
}

/**
 * Folder definition inside a portable canvas organization layout file.
 */
export interface CanvasOrganizationFolderSpec {
  path: string[];
  parentBoardName?: string;
  color?: string;
}

/**
 * Declarative focus view specification inside a portable organization layout file.
 * Resolves matching non-group nodes on the target board by `tmdbIds`, `nodeTitles`, and/or `universes`.
 */
export interface CanvasOrganizationFocusViewSpec {
  name: string;
  description?: string;
  color?: string;
  includeDirectCrossovers?: boolean;
  nodeTitles?: string[];
  tmdbIds?: Array<number | string>;
  universes?: string[];
}

/**
 * Board placement rule inside a portable canvas organization layout file.
 */
export interface CanvasOrganizationAssignment {
  boardName: string;
  folderPath?: string[];
  parentBoardName?: string;
  focusViews?: CanvasOrganizationFocusViewSpec[];
}

/**
 * Portable JSON envelope for bulk-organizing Franchise Canvas boards into folders and sub-boards.
 */
export interface CanvasOrganizationPayload {
  schemaVersion: 1;
  app: 'BingeLog';
  type: 'canvas_organization';
  exportedAt: string;
  folders?: CanvasOrganizationFolderSpec[];
  assignments: CanvasOrganizationAssignment[];
}
