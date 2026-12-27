import type {
  MediaItem,
  EpisodeItem,
  MediaType,
  MediaSource,
  GameTypeCategory,
  GameRelatedEntry,
  GameSimilarEntry,
  GameStoreLink,
  GameTrailer,
  GamePlatformReleaseDate,
  GameMultiplayerSummary,
  GameSeriesRef
} from './media';

/**
 * Normalized search result across all providers (TMDB, TVMaze, iTunes).
 */
export interface MediaSearchResult {
  externalId: string | number;
  source: MediaSource;
  type: MediaType;
  title: string;
  year: number | string;
  releaseDate: string;
  overview: string;
  rating: number | null;
  communityRating?: number | null;
  communityRatingCount?: number | null;
  posterUrl: string | null;
  backdropUrl: string | null;
  popularity?: number;
  genres?: string[];
  status?: string;
  runtime?: number | null;
  certification?: string | null;
  author?: string;
  narrator?: string;
  totalPages?: number;
  totalChapters?: number;
  totalDurationSeconds?: number;
  audioPreviewUrl?: string;
  isbn?: string;
  workId?: string;
  editionId?: string;
  editionCount?: number;
  bookFormat?: string;
  publisher?: string;
  imdbId?: string | null;
  tmdbId?: string | number | null;
  tvmazeId?: string | number | null;
  thetvdbId?: string | number | null;
  igdbId?: number | string | null;
  platforms?: string[];
  developer?: string;
  developers?: string[];
  publishers?: string[];
  estimatedPlaytimeHours?: number | null;
  gameFranchiseId?: number | string | null;
  gameFranchiseName?: string | null;
  gameCollectionId?: number | string | null;
  gameCollectionName?: string | null;
  gameFranchises?: GameSeriesRef[];
  gameCollections?: GameSeriesRef[];
  gameType?: GameTypeCategory;
  parentGameId?: number | null;
  parentGameName?: string | null;
  versionParentId?: number | null;
  versionParentName?: string | null;
  versionTitle?: string | null;
  playtimeMainHours?: number | null;
  playtimeMainExtrasHours?: number | null;
  playtimeCompletionistHours?: number | null;
  criticRating?: number | null;
  criticRatingCount?: number | null;
  playerRating?: number | null;
  playerRatingCount?: number | null;
  relatedGames?: GameRelatedEntry[];
  similarGames?: GameSimilarEntry[];
  storeLinks?: GameStoreLink[];
  trailers?: GameTrailer[];
  platformReleaseDates?: GamePlatformReleaseDate[];
  screenshots?: string[];
  artworks?: string[];
  gameModes?: string[];
  multiplayerInfo?: GameMultiplayerSummary | null;
  playerPerspectives?: string[];
  themes?: string[];
  gameEngines?: string[];
  remasterIds?: number[];
  remakeIds?: number[];
  expandedGameIds?: number[];
  portIds?: number[];
  dlcIds?: number[];
  expansionIds?: number[];
  standaloneExpansionIds?: number[];
}

/**
 * Informational notice when provider rate-limits or network failure triggers automatic fallback.
 */
export interface FallbackNotice {
  provider: 'googlebooks' | 'itunes' | 'igdb';
  reason: string;
  fallbackTo: string;
}

/**
 * Normalized Book Edition model (Issue #25, #38).
 */
export interface BookEdition {
  id: string;                               // Open Library Edition ID (e.g. 'OL7353617M')
  key: string;                              // Full key (e.g. '/books/OL7353617M')
  title: string;
  publishers?: string[];
  publishDate?: string;
  year?: string;
  totalPages?: number;
  totalDurationSeconds?: number;            // Total audio duration in seconds if audiobook (Issue #38)
  narrator?: string;                        // Narrator / reader name (Issue #38)
  isbn10?: string;
  isbn13?: string;
  isbn?: string;
  physicalFormat?: string;                  // 'Paperback' | 'Hardcover' | 'E-book' | 'Audiobook' | etc.
  coverUrl?: string | null;
  language?: string;
}

export interface OpenLibraryDoc {
  key: string;
  title: string;
  author_name?: string[];
  first_publish_year?: number;
  cover_i?: number;
  number_of_pages_median?: number;
  isbn?: string[];
  publisher?: string[];
  subject?: string[];
  first_sentence?: string | string[];
  ratings_average?: number;
  ratings_count?: number;
}

export interface OpenLibrarySearchResponse {
  numFound: number;
  docs: OpenLibraryDoc[];
}

/**
 * Full details response returned by provider detail fetchers.
 */
export interface FullMediaDetailsResponse {
  media: Partial<MediaItem>;
  episodes: EpisodeItem[] | Omit<EpisodeItem, 'id' | 'mediaId'>[];
  seasonFetchError?: string;
}

/**
 * Raw TMDB Movie response item.
 */
export interface TMDBMovie {
  id: number;
  title: string;
  overview: string;
  release_date?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  vote_average?: number;
  vote_count?: number;
  popularity?: number;
  genre_ids?: number[];
  runtime?: number | null;
  production_companies?: Array<{ id?: number; name: string; origin_country?: string }>;
  media_type?: 'movie';
}

/**
 * Raw TMDB TV response item.
 */
export interface TMDBTV {
  id: number;
  name: string;
  overview: string;
  first_air_date?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  vote_average?: number;
  vote_count?: number;
  popularity?: number;
  genre_ids?: number[];
  number_of_seasons?: number;
  number_of_episodes?: number;
  status?: string;
  seasons?: TMDBSeasonOverview[];
  media_type?: 'tv';
  episode_run_time?: number[];
  production_companies?: Array<{ id?: number; name: string; origin_country?: string }>;
  networks?: Array<{ id?: number; name: string; origin_country?: string }>;
  content_ratings?: {
    results?: Array<{
      iso_3166_1?: string;
      rating?: string;
    }>;
  };
}

export interface TMDBSeasonOverview {
  id: number;
  season_number: number;
  name: string;
  episode_count?: number;
  air_date?: string | null;
}

export interface TMDBEpisode {
  id: number;
  season_number: number;
  episode_number: number;
  name: string;
  overview?: string;
  air_date?: string;
  runtime?: number | null;
  still_path?: string | null;
  vote_average?: number;
}

export interface TMDBSeasonDetail {
  id: number;
  season_number: number;
  name: string;
  episodes: TMDBEpisode[];
}

export interface TMDBMultiSearchResult {
  page: number;
  results: Array<(TMDBMovie | TMDBTV) & { media_type: 'movie' | 'tv' | 'person' }>;
  total_pages: number;
  total_results: number;
}

/**
 * Raw TVMaze Show model.
 */
export interface TVMazeShow {
  id: number;
  name: string;
  summary?: string | null;
  premiered?: string | null;
  genres?: string[];
  status?: string;
  runtime?: number | null;
  averageRuntime?: number | null;
  image?: {
    medium?: string;
    original?: string;
  } | null;
  rating?: {
    average?: number | null;
  };
  network?: {
    country?: {
      timezone?: string;
    };
  } | null;
  webChannel?: {
    country?: {
      timezone?: string;
    } | null;
  } | null;
  schedule?: {
    time?: string;
    days?: string[];
  };
  externals?: {
    imdb?: string | null;
    thetvdb?: number | null;
    tvrage?: number | null;
    themoviedb?: number | null;
  } | null;
}

export interface TVMazeSearchResultItem {
  score: number;
  show: TVMazeShow;
}

/**
 * Raw TVMaze Episode model.
 */
export interface TVMazeEpisode {
  id: number;
  season: number;
  number: number;
  name: string;
  summary?: string | null;
  airdate?: string;
  airstamp?: string | null;
  runtime?: number | null;
  image?: {
    medium?: string;
    original?: string;
  } | null;
}

/**
 * Raw iTunes Movie result.
 */
export interface ITunesResult {
  trackId: number;
  trackName: string;
  releaseDate?: string;
  artworkUrl100?: string;
  longDescription?: string;
  shortDescription?: string;
  primaryGenreName?: string;
  trackTimeMillis?: number;
  contentAdvisoryRating?: string;
}

export interface ITunesSearchResponse {
  resultCount: number;
  results: ITunesResult[];
}

/**
 * Raw TMDB Collection Search Result item.
 */
export interface TMDBCollectionSearchResult {
  id: number;
  name: string;
  overview?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
}

/**
 * Movie part within a TMDB Collection.
 */
export interface TMDBCollectionPart {
  id: number;
  title: string;
  overview?: string;
  release_date?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  vote_average?: number;
  vote_count?: number;
  popularity?: number;
  genre_ids?: number[];
  media_type?: 'movie';
}

/**
 * Complete TMDB Collection detail response.
 */
export interface TMDBCollectionDetail {
  id: number;
  name: string;
  overview?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  parts: TMDBCollectionPart[];
}

/**
 * Offline-first Franchise Collection cache stored in IndexedDB.
 */
export interface FranchiseCollectionCache {
  id: number;
  name: string;
  overview?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  parts: TMDBCollectionPart[];
  updatedAt: string;
}

/**
 * Raw IGDB image asset reference.
 */
export interface IGDBImageRef {
  id?: number;
  image_id?: string;
}

/**
 * Raw IGDB API v4 game reference (used inside parent/child/DLC/remaster/similar arrays).
 */
export interface IGDBGameTypeRef {
  id?: number;
  type?: string;
}

export interface IGDBGameRef {
  id: number;
  name?: string;
  first_release_date?: number;
  total_rating?: number;
  total_rating_count?: number;
  cover?: IGDBImageRef | null;
  game_type?: IGDBGameTypeRef | number | null;
  category?: number;
  version_title?: string;
  platforms?: Array<{ id?: number; name?: string; abbreviation?: string }>;
  genres?: Array<{ id?: number; name?: string }>;
}

/**
 * Raw IGDB API v4 game response object.
 */
export interface IGDBGame {
  id: number;
  name: string;
  summary?: string;
  storyline?: string;
  first_release_date?: number;
  total_rating?: number;
  total_rating_count?: number;
  aggregated_rating?: number;
  aggregated_rating_count?: number;
  rating?: number;
  rating_count?: number;
  hypes?: number;
  cover?: IGDBImageRef | null;
  artworks?: IGDBImageRef[];
  screenshots?: IGDBImageRef[];
  genres?: Array<{ id?: number; name?: string }>;
  platforms?: Array<{ id?: number; name?: string; abbreviation?: string }>;
  involved_companies?: Array<{
    id?: number;
    developer?: boolean;
    publisher?: boolean;
    company?: { id?: number; name?: string };
  }>;
  franchises?: Array<{ id?: number; name?: string }>;
  collections?: Array<{ id?: number; name?: string }>;
  game_type?: IGDBGameTypeRef | number | null;
  category?: number;
  parent_game?: number | IGDBGameRef | null;
  version_parent?: number | IGDBGameRef | null;
  version_title?: string;
  dlcs?: Array<number | IGDBGameRef>;
  expansions?: Array<number | IGDBGameRef>;
  standalone_expansions?: Array<number | IGDBGameRef>;
  remakes?: Array<number | IGDBGameRef>;
  remasters?: Array<number | IGDBGameRef>;
  expanded_games?: Array<number | IGDBGameRef>;
  ports?: Array<number | IGDBGameRef>;
  similar_games?: Array<number | IGDBGameRef>;
  websites?: Array<{
    id?: number;
    url?: string;
    category?: number;
    type?: { id?: number; type?: string } | number | null;
  }>;
  videos?: Array<{
    id?: number;
    video_id?: string;
    name?: string;
  }>;
  release_dates?: Array<{
    id?: number;
    date?: number;
    human?: string;
    platform?: { id?: number; name?: string; abbreviation?: string };
  }>;
  game_modes?: Array<{ id?: number; name?: string }>;
  player_perspectives?: Array<{ id?: number; name?: string }>;
  themes?: Array<{ id?: number; name?: string }>;
  game_engines?: Array<{ id?: number; name?: string }>;
  multiplayer_modes?: Array<{
    campaigncoop?: boolean;
    dropin?: boolean;
    lancoop?: boolean;
    offlinecoop?: boolean;
    offlinecoopmax?: number;
    offlinemax?: number;
    onlinecoop?: boolean;
    onlinecoopmax?: number;
    onlinemax?: number;
    splitscreen?: boolean;
    splitscreenonline?: boolean;
  }>;
  age_ratings?: Array<{
    id?: number;
    category?: number;
    rating?: number;
    organization?: { id?: number; name?: string };
    rating_category?: { id?: number; rating?: string };
  }>;
}

/**
 * Raw IGDB API v4 /game_time_to_beats record (durations in seconds).
 */
export interface IGDBTimeToBeat {
  id?: number;
  game_id?: number;
  hastily?: number;
  normally?: number;
  completely?: number;
  count?: number;
}

/**
 * Related IGDB sub-series / parent-series collection link.
 */
export interface IGDBRelatedCollection {
  id: number;
  name: string;
  relation: 'parent' | 'child';
}

/**
 * Normalized IGDB franchise or collection detail response.
 */
export interface IGDBFranchiseDetail {
  id: number;
  name: string;
  kind: 'franchise' | 'collection';
  games: MediaSearchResult[];
  relatedCollections?: IGDBRelatedCollection[];
  updatedAt?: string;
}

/**
 * Resolved IGDB proxy configuration for browser client calls.
 */
export interface IGDBProxyConfig {
  proxyUrl: string;
  proxyKey: string;
  source: 'settings' | 'cloud_sync' | 'env' | 'sync_env' | 'none';
}

/**
 * Response from GET /api/igdb/health on the Cloudflare Worker.
 */
export interface IGDBHealthResponse {
  ok: boolean;
  provider: 'igdb';
  configured: boolean;
  tokenSource?: 'memory' | 'kv' | 'fresh';
}

/**
 * Raw CheapShark API v1.0 /games response item (free, zero-key, CORS-enabled, PC-only).
 */
export interface CheapSharkGameResult {
  gameID: string;
  steamAppID?: string | null;
  cheapest?: string;
  cheapestDealID?: string;
  external: string;
  internalName?: string;
  thumb?: string;
}

