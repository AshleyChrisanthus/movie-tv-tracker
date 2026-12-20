import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  useNodesState,
  useEdgesState,
  addEdge,
  applyNodeChanges,
  applyEdgeChanges,
  BackgroundVariant,
  type Connection,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeChange,
  type OnConnect,
  type ReactFlowInstance
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import dagre from 'dagre';
import {
  Network,
  CalendarDays,
  Plus,
  Sparkles,
  Maximize2,
  Trash2,
  Edit3,
  Check,
  ChevronDown,
  LayoutGrid,
  ArrowRight,
  FolderPlus,
  Upload,
  Download,
  X,
  Link2,
  PanelLeftClose,
  PanelLeftOpen,
  ChevronRight,
  Folder,
  Crosshair
} from 'lucide-react';
import { FranchiseMediaNode } from './FranchiseMediaNode';
import { FranchiseGroupNode } from './FranchiseGroupNode';
import { FranchiseCalendarView } from './FranchiseCalendarView';
import { CanvasNodeActionsContext } from './CanvasNodeActionsContext';
import { CanvasQuickAddModal } from './CanvasQuickAddModal';
import { CanvasEdgeEditModal } from './CanvasEdgeEditModal';
import { CanvasImportModal } from './CanvasImportModal';
import { CanvasSidebar } from './CanvasSidebar';
import {
  CanvasFolderModal,
  CanvasMoveModal,
  CanvasFocusViewModal
} from './CanvasOrganizationModals';
import { IconButton } from '../ui/IconButton';
import { SelectField } from '../ui/SelectField';
import {
  db,
  getCanvases,
  saveCanvas,
  deleteCanvas,
  moveCanvas,
  getCanvasFolders,
  saveCanvasFolder,
  deleteCanvasFolder,
  applyCanvasOrganization
} from '../../db';
import { seedBundledCanvases } from '../../utils/canvasSeed';
import {
  serializeCanvasForExport,
  buildCanvasExportFilename,
  mergeCanvasGraphs,
  mergeMultipleCanvasGraphs,
  type ParsedCanvasImport
} from '../../utils/canvasTransfer';
import {
  buildCrossBoardBridgeIndex,
  getLinkedBoardsForNodeData,
  getBridgedBoardsForCanvas,
  getCanvasBreadcrumb,
  getCanvasExportHierarchyHints,
  flattenTreeForSelect,
  serializeCanvasOrganization,
  parseCanvasOrganizationJson,
  computeFocusedGraph,
  getFocusViewsForNode as lookupFocusViewsForNode,
  resolveMediaNodeOverlaps,
  MEDIA_NODE_WIDTH,
  MEDIA_NODE_HEIGHT
} from '../../utils/canvasHierarchy';
import type {
  MediaItem,
  MediaStatus,
  FranchiseCanvas,
  CanvasFocusView,
  CanvasFolder,
  CanvasOrganizationPayload,
  CanvasNode,
  CanvasEdge,
  CanvasNodeData,
  CanvasEdgeType,
  CanvasSeasonEntry
} from '../../types';

export interface FranchiseCanvasViewProps {
  libraryItems: MediaItem[];
  onInspectMedia: (item: MediaItem) => void;
  onRefreshLibrary: () => Promise<void>;
  preselectedCanvasId?: string | null;
}

const nodeTypes = {
  mediaNode: FranchiseMediaNode,
  groupNode: FranchiseGroupNode
};

/**
 * Dagre auto-layout helper
 */
function getLayoutedElements(
  nodes: Node[],
  edges: Edge[],
  direction: 'LR' | 'TB' = 'LR'
): { nodes: Node[]; edges: Edge[] } {
  const dagreGraph = new dagre.graphlib.Graph();
  dagreGraph.setDefaultEdgeLabel(() => ({}));
  dagreGraph.setGraph({ rankdir: direction, ranksep: 130, nodesep: 95 });

  const sizeMap = new Map<string, { width: number; height: number }>();
  nodes.forEach((node) => {
    const isGroup = node.type === 'groupNode';
    const size = isGroup
      ? { width: 360, height: 240 }
      : {
          width: Math.max(MEDIA_NODE_WIDTH + 12, node.measured?.width || 0),
          height: Math.max(MEDIA_NODE_HEIGHT + 10, node.measured?.height || 0)
        };
    sizeMap.set(node.id, size);
    dagreGraph.setNode(node.id, size);
  });

  edges.forEach((edge) => {
    dagreGraph.setEdge(edge.source, edge.target);
  });

  dagre.layout(dagreGraph);

  const newNodes = nodes.map((node) => {
    const nodeWithPosition = dagreGraph.node(node.id);
    if (!nodeWithPosition) return node;
    const size = sizeMap.get(node.id) || { width: MEDIA_NODE_WIDTH + 12, height: MEDIA_NODE_HEIGHT + 10 };
    return {
      ...node,
      position: {
        x: Math.round(nodeWithPosition.x - size.width / 2),
        y: Math.round(nodeWithPosition.y - size.height / 2)
      }
    };
  });

  return { nodes: newNodes, edges };
}

export const FranchiseCanvasView: React.FC<FranchiseCanvasViewProps> = ({
  libraryItems,
  onInspectMedia,
  onRefreshLibrary: _onRefreshLibrary,
  preselectedCanvasId
}) => {
  const [canvases, setCanvases] = useState<FranchiseCanvas[]>([]);
  const [canvasFolders, setCanvasFolders] = useState<CanvasFolder[]>([]);
  const [activeCanvas, setActiveCanvas] = useState<FranchiseCanvas | null>(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(() => {
    try {
      const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('bingelog_canvas_sidebar_open') : null;
      if (saved === 'true') return true;
      if (saved === 'false') return false;
    } catch {
      // ignore storage access issues
    }
    return typeof window !== 'undefined' ? window.innerWidth >= 1024 : true;
  });
  const [folderModalState, setFolderModalState] = useState<{
    isOpen: boolean;
    editingFolder: CanvasFolder | null;
    initialParentFolderId: string | null;
    initialParentCanvasId: string | null;
  }>({
    isOpen: false,
    editingFolder: null,
    initialParentFolderId: null,
    initialParentCanvasId: null
  });
  const [moveModalCanvas, setMoveModalCanvas] = useState<FranchiseCanvas | null>(null);
  const [activeFocusViewId, setActiveFocusViewId] = useState<string | null>(null);
  const [focusIncludeNeighbors, setFocusIncludeNeighbors] = useState<boolean>(false);
  const [focusModalState, setFocusModalState] = useState<{
    isOpen: boolean;
    targetCanvas: FranchiseCanvas | null;
    editingFocusView: CanvasFocusView | null;
    initialSelectedNodeIds: string[];
  }>({
    isOpen: false,
    targetCanvas: null,
    editingFocusView: null,
    initialSelectedNodeIds: []
  });
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [editedTitle, setEditedTitle] = useState('');
  const [isQuickAddOpen, setIsQuickAddOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'graph' | 'calendar'>('graph');
  const [selectedEdge, setSelectedEdge] = useState<CanvasEdge | null>(null);
  const [edgeModalMode, setEdgeModalMode] = useState<'edit' | 'create'>('edit');
  const [connectSourceNodeId, setConnectSourceNodeId] = useState<string | undefined>(undefined);
  const [isEdgeModalOpen, setIsEdgeModalOpen] = useState(false);
  const [reactFlowInstance, setReactFlowInstance] = useState<ReactFlowInstance | null>(null);

  const [nodes, setNodes] = useNodesState<Node>([]);
  const [edges, setEdges] = useEdgesState<Edge>([]);

  const nodesRef = useRef<Node[]>(nodes);
  const edgesRef = useRef<Edge[]>(edges);
  useEffect(() => {
    nodesRef.current = nodes;
  }, [nodes]);
  useEffect(() => {
    edgesRef.current = edges;
  }, [edges]);

  const isSavingRef = useRef(false);
  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  type SeasonProgressInfo = {
    airDate: string;
    totalEpisodes: number;
    watchedEpisodes: number;
    status: MediaStatus;
  };
  const [seasonProgressMap, setSeasonProgressMap] = useState<Record<string, Map<number, SeasonProgressInfo>>>({});

  // Batch-load episode progress by season for all TV shows in library
  useEffect(() => {
    let cancelled = false;
    const tvShows = libraryItems.filter((m) => m.type === 'tv');
    if (tvShows.length === 0) {
      setSeasonProgressMap({});
      return;
    }

    (async () => {
      try {
        const tvIds = tvShows.map((m) => m.id);
        const showStatusMap = new Map(tvShows.map((m) => [m.id, m.status]));
        const allEps = await db.episodes.where('mediaId').anyOf(tvIds).toArray();
        if (cancelled) return;

        const grouped = new Map<string, Map<number, { airDate: string; total: number; watched: number }>>();
        for (const ep of allEps) {
          const sNum = Number(ep.seasonNumber);
          if (!Number.isFinite(sNum) || sNum <= 0) continue;
          let sMap = grouped.get(ep.mediaId);
          if (!sMap) {
            sMap = new Map();
            grouped.set(ep.mediaId, sMap);
          }
          const cur = sMap.get(sNum) || { airDate: '', total: 0, watched: 0 };
          cur.total += 1;
          if (ep.isWatched === 1) cur.watched += 1;
          if (ep.airDate && (!cur.airDate || ep.airDate < cur.airDate)) {
            cur.airDate = ep.airDate;
          }
          sMap.set(sNum, cur);
        }

        const nextMap: Record<string, Map<number, SeasonProgressInfo>> = {};
        for (const [mediaId, sMap] of grouped.entries()) {
          const showStatus = showStatusMap.get(mediaId);
          const converted = new Map<number, SeasonProgressInfo>();
          for (const [sNum, info] of sMap.entries()) {
            let status: MediaStatus = 'plan_to_watch';
            if (info.total > 0 && info.watched >= info.total) {
              status = 'completed';
            } else if (info.watched > 0) {
              status = 'watching';
            } else if (showStatus === 'dropped' || showStatus === 'on_hold') {
              status = showStatus;
            }
            converted.set(sNum, {
              airDate: info.airDate,
              totalEpisodes: info.total,
              watchedEpisodes: info.watched,
              status
            });
          }
          nextMap[mediaId] = converted;
        }
        setSeasonProgressMap(nextMap);
      } catch (err) {
        console.warn('Failed to batch-load season progress for canvas:', err);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [libraryItems]);

  const findLibraryMatchForNodeData = useCallback(
    (nodeData: CanvasNodeData): MediaItem | undefined => {
      const nodeType = nodeData.type;
      const isMedia = nodeType === 'movie' || nodeType === 'tv' || nodeType === 'book';
      const nodeTmdbId = nodeData.tmdbId ?? ((!nodeData.source || nodeData.source === 'tmdb') ? nodeData.externalId : null);
      const candidateTitles = [nodeData.seriesTitle, nodeData.title]
        .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
        .map((t) => t.trim().toLowerCase());

      return libraryItems.find((m) => {
        if (nodeData.mediaId && m.id === nodeData.mediaId) return true;
        if (isMedia && m.type !== nodeType) return false;
        if (nodeTmdbId !== null && nodeTmdbId !== undefined && m.tmdbId && String(m.tmdbId) === String(nodeTmdbId)) {
          return true;
        }
        if (nodeData.imdbId && m.imdbId && m.imdbId.toLowerCase() === String(nodeData.imdbId).toLowerCase()) {
          return true;
        }
        if (
          nodeData.externalId &&
          m.externalId &&
          String(m.externalId) === String(nodeData.externalId) &&
          (!nodeData.source || m.source === nodeData.source)
        ) {
          return true;
        }
        if (m.title && candidateTitles.includes(m.title.trim().toLowerCase())) {
          if (nodeData.year && m.year && String(m.year) !== 'N/A' && String(nodeData.year) !== 'N/A' && !nodeData.seriesTitle) {
            return String(m.year) === String(nodeData.year);
          }
          return true;
        }
        return false;
      });
    },
    [libraryItems]
  );

  // Sync node data with library items (including per-season progress for TV shows)
  const syncNodesWithLibrary = useCallback((rawNodes: CanvasNode[]): CanvasNode[] => {
    return rawNodes.map((n) => {
      if (n.type === 'groupNode' || !n.data) return n;
      const matched = findLibraryMatchForNodeData(n.data);
      if (!matched) return n;

      const sMap = matched.type === 'tv' ? seasonProgressMap[matched.id] : undefined;
      const explicitSeason =
        typeof n.data.seasonNumber === 'number' && n.data.seasonNumber > 0
          ? n.data.seasonNumber
          : null;

      if (matched.type === 'tv' && explicitSeason && sMap) {
        const sInfo = sMap.get(explicitSeason);
        if (sInfo) {
          return {
            ...n,
            data: {
              ...n.data,
              mediaId: matched.id,
              tmdbId: n.data.tmdbId ?? matched.tmdbId ?? null,
              imdbId: n.data.imdbId ?? matched.imdbId ?? null,
              igdbId: n.data.igdbId ?? matched.igdbId ?? null,
          platforms: matched.platforms?.length ? matched.platforms : n.data.platforms,
          selectedPlatform: matched.selectedPlatform ?? n.data.selectedPlatform ?? null,
          developer: matched.developer ?? n.data.developer,
          developers: matched.developers?.length ? matched.developers : n.data.developers,
          publishers: matched.publishers?.length ? matched.publishers : n.data.publishers,
          hoursPlayed: matched.hoursPlayed ?? n.data.hoursPlayed,
          estimatedPlaytimeHours: matched.estimatedPlaytimeHours ?? n.data.estimatedPlaytimeHours ?? null,
          completionPercent: matched.completionPercent ?? n.data.completionPercent,
          gameFranchiseId: matched.gameFranchiseId ?? n.data.gameFranchiseId ?? null,
          gameFranchiseName: matched.gameFranchiseName ?? n.data.gameFranchiseName ?? null,
          gameCollectionId: matched.gameCollectionId ?? n.data.gameCollectionId ?? null,
          gameCollectionName: matched.gameCollectionName ?? n.data.gameCollectionName ?? null,
              status: sInfo.status,
              rating: matched.rating ?? n.data.rating,
              communityRating: matched.communityRating ?? n.data.communityRating,
              watchedEpisodesCount: sInfo.watchedEpisodes,
              totalEpisodes: sInfo.totalEpisodes
            }
          };
        }
      }

      let derivedSeasons = n.data.seasons;
      if (matched.type === 'tv' && !explicitSeason && sMap && sMap.size >= 2) {
        const entries: CanvasSeasonEntry[] = Array.from(sMap.entries())
          .sort((a, b) => a[0] - b[0])
          .map(([seasonNumber, info]) => ({
            seasonNumber,
            name: `Season ${seasonNumber}`,
            airDate: info.airDate,
            episodeCount: info.totalEpisodes,
            watchedCount: info.watchedEpisodes,
            status: info.status
          }));
        derivedSeasons = entries;
      }

      return {
        ...n,
        data: {
          ...n.data,
          mediaId: matched.id,
          tmdbId: n.data.tmdbId ?? matched.tmdbId ?? null,
          imdbId: n.data.imdbId ?? matched.imdbId ?? null,
          igdbId: n.data.igdbId ?? matched.igdbId ?? null,
          platforms: matched.platforms?.length ? matched.platforms : n.data.platforms,
          selectedPlatform: matched.selectedPlatform ?? n.data.selectedPlatform ?? null,
          developer: matched.developer ?? n.data.developer,
          developers: matched.developers?.length ? matched.developers : n.data.developers,
          publishers: matched.publishers?.length ? matched.publishers : n.data.publishers,
          hoursPlayed: matched.hoursPlayed ?? n.data.hoursPlayed,
          estimatedPlaytimeHours: matched.estimatedPlaytimeHours ?? n.data.estimatedPlaytimeHours ?? null,
          completionPercent: matched.completionPercent ?? n.data.completionPercent,
          gameFranchiseId: matched.gameFranchiseId ?? n.data.gameFranchiseId ?? null,
          gameFranchiseName: matched.gameFranchiseName ?? n.data.gameFranchiseName ?? null,
          gameCollectionId: matched.gameCollectionId ?? n.data.gameCollectionId ?? null,
          gameCollectionName: matched.gameCollectionName ?? n.data.gameCollectionName ?? null,
          status: matched.status,
          rating: matched.rating ?? n.data.rating,
          communityRating: matched.communityRating ?? n.data.communityRating,
          watchedEpisodesCount: matched.watchedEpisodesCount,
          totalEpisodes: matched.totalEpisodes,
          ...(derivedSeasons ? { seasons: derivedSeasons } : {})
        }
      };
    });
  }, [findLibraryMatchForNodeData, seasonProgressMap]);

  // Load all canvases & folders (and seed bundled curated boards once if not yet added)
  const loadCanvases = useCallback(async () => {
    const [existingBeforeSeed, loadedFolders] = await Promise.all([
      getCanvases(),
      getCanvasFolders()
    ]);
    const seedResult = await seedBundledCanvases();
    const list = seedResult.addedCount > 0 || existingBeforeSeed.length === 0
      ? await getCanvases()
      : existingBeforeSeed;

    setCanvasFolders(loadedFolders);

    if (seedResult.addedCount > 0) {
      setImportNotice(`Added ${seedResult.addedCount} curated Marvel boards to your board list.`);
    }

    if (list.length === 0) {
      // Create initial starter canvas
      const starter: FranchiseCanvas = {
        id: `canvas_${Date.now()}`,
        name: 'My Franchise Universe',
        description: 'Connect movies, TV shows, and books into timelines',
        folderId: null,
        parentCanvasId: null,
        nodes: [],
        edges: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      await saveCanvas(starter);
      setCanvases([starter]);
      setActiveCanvas(starter);
    } else {
      setCanvases(list);
      if (preselectedCanvasId) {
        const found = list.find((c) => c.id === preselectedCanvasId);
        setActiveCanvas(found || list[0]);
      } else {
        setActiveCanvas((prev) => {
          if (!prev) {
            return existingBeforeSeed[0]
              ? list.find((c) => c.id === existingBeforeSeed[0].id) || list[0]
              : list[0];
          }
          return list.find((c) => c.id === prev.id) || list[0];
        });
      }
    }
  }, [preselectedCanvasId]);

  const toggleSidebar = useCallback(() => {
    setIsSidebarOpen((prev) => {
      const next = !prev;
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem('bingelog_canvas_sidebar_open', String(next));
        }
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const openSidebar = useCallback(() => {
    setIsSidebarOpen(true);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('bingelog_canvas_sidebar_open', 'true');
      }
    } catch {
      // ignore
    }
  }, []);

  const handleSelectCanvasById = useCallback(
    (canvasId: string) => {
      const found = canvases.find((c) => c.id === canvasId);
      if (found) setActiveCanvas(found);
    },
    [canvases]
  );

  // Precomputed hierarchy & cross-board bridge indexes
  const bridgeIndex = useMemo(() => buildCrossBoardBridgeIndex(canvases), [canvases]);

  const bridgedBoards = useMemo(
    () =>
      activeCanvas
        ? getBridgedBoardsForCanvas(activeCanvas.id, canvases, bridgeIndex, canvasFolders)
        : [],
    [activeCanvas, canvases, bridgeIndex, canvasFolders]
  );

  const activeBreadcrumb = useMemo(
    () =>
      activeCanvas
        ? getCanvasBreadcrumb(activeCanvas.id, canvasFolders, canvases)
        : [],
    [activeCanvas, canvasFolders, canvases]
  );

  const flattenedBoardsForSelect = useMemo(
    () => flattenTreeForSelect(canvasFolders, canvases),
    [canvasFolders, canvases]
  );

  const activeFocusView = useMemo(() => {
    if (!activeCanvas || !activeFocusViewId) return null;
    return (activeCanvas.focusViews || []).find((v) => v.id === activeFocusViewId) || null;
  }, [activeCanvas, activeFocusViewId]);

  const handleEnterFocusView = useCallback(
    (focusViewId: string) => {
      const view = (activeCanvas?.focusViews || []).find((v) => v.id === focusViewId);
      setActiveFocusViewId(focusViewId);
      setFocusIncludeNeighbors(Boolean(view?.includeDirectCrossovers));
      setTimeout(() => {
        reactFlowInstance?.fitView({ padding: 0.25 });
      }, 120);
    },
    [activeCanvas?.focusViews, reactFlowInstance]
  );

  const handleExitFocusView = useCallback(() => {
    setActiveFocusViewId(null);
    setTimeout(() => {
      reactFlowInstance?.fitView({ padding: 0.2 });
    }, 120);
  }, [reactFlowInstance]);

  const handleSelectCanvasByIdClean = useCallback(
    (canvasId: string) => {
      setActiveFocusViewId(null);
      handleSelectCanvasById(canvasId);
    },
    [handleSelectCanvasById]
  );

  const handleSelectFocusViewFromSidebar = useCallback(
    (canvasId: string, focusViewId: string) => {
      const targetBoard = canvases.find((c) => c.id === canvasId);
      if (!targetBoard) return;
      const targetView = (targetBoard.focusViews || []).find((v) => v.id === focusViewId);
      if (activeCanvas?.id !== canvasId) {
        setActiveCanvas(targetBoard);
      }
      setActiveFocusViewId(focusViewId);
      setFocusIncludeNeighbors(Boolean(targetView?.includeDirectCrossovers));
      if (typeof window !== 'undefined' && window.innerWidth < 768) {
        setIsSidebarOpen(false);
      }
      setTimeout(() => {
        reactFlowInstance?.fitView({ padding: 0.25 });
      }, 180);
    },
    [canvases, activeCanvas?.id, reactFlowInstance]
  );

  const getFocusViewsForNode = useCallback(
    (nodeId: string) => lookupFocusViewsForNode(nodeId, activeCanvas?.focusViews),
    [activeCanvas?.focusViews]
  );

  const displayedGraph = useMemo(() => {
    if (!activeFocusView) {
      return {
        nodes,
        edges,
        primaryCount: nodes.length,
        neighborCount: 0
      };
    }

    const focused = computeFocusedGraph(
      nodes as unknown as CanvasNode[],
      edges as unknown as CanvasEdge[],
      activeFocusView,
      focusIncludeNeighbors
    );

    const visibleIds = new Set(focused.visibleNodes.map((n) => n.id));
    const displayNodes = nodes
      .filter((n) => visibleIds.has(n.id))
      .map((n) => {
        const isNeighbor = focused.neighborNodeIds.has(n.id);
        if (!isNeighbor) return n;
        return {
          ...n,
          data: {
            ...n.data,
            __focusContextNeighbor: true
          }
        };
      });

    const displayEdges = edges.filter(
      (e) => visibleIds.has(e.source) && visibleIds.has(e.target)
    );

    // Sort chronologically so Focus Views feel tidy and readable even without direct edges
    const chronologicalSort = (a: Node, b: Node): number => {
      const da = a.data as unknown as CanvasNodeData | undefined;
      const db = b.data as unknown as CanvasNodeData | undefined;
      const ra = typeof da?.releaseDate === 'string' && da.releaseDate ? da.releaseDate : (da?.year ? `${da.year}-01-01` : '9999');
      const rb = typeof db?.releaseDate === 'string' && db.releaseDate ? db.releaseDate : (db?.year ? `${db.year}-01-01` : '9999');
      if (ra !== rb) return ra.localeCompare(rb);
      return (a.position?.x || 0) - (b.position?.x || 0);
    };

    const sortedNodes = [...displayNodes].sort(chronologicalSort);
    let arrangedNodes = sortedNodes;
    if (sortedNodes.length > 0) {
      if (displayEdges.length > 0) {
        arrangedNodes = getLayoutedElements(sortedNodes, displayEdges, 'LR').nodes;
      } else {
        const perRow = 6;
        arrangedNodes = sortedNodes.map((n, idx) => ({
          ...n,
          position: {
            x: (idx % perRow) * 300,
            y: Math.floor(idx / perRow) * 520
          }
        }));
      }
      // Guarantee zero overlap after layout
      arrangedNodes = resolveMediaNodeOverlaps(arrangedNodes as unknown as CanvasNode[]).nodes as unknown as Node[];
    }

    return {
      nodes: arrangedNodes,
      edges: displayEdges,
      primaryCount: focused.primaryNodeIds.size,
      neighborCount: focused.neighborNodeIds.size
    };
  }, [activeFocusView, nodes, edges, focusIncludeNeighbors]);

  const getLinkedBoardsForNode = useCallback(
    (nodeData: CanvasNodeData) => {
      if (!activeCanvas) return [];
      return getLinkedBoardsForNodeData(
        nodeData,
        activeCanvas.id,
        bridgeIndex,
        canvasFolders,
        canvases
      );
    },
    [activeCanvas, bridgeIndex, canvasFolders, canvases]
  );

  useEffect(() => {
    loadCanvases();
  }, [loadCanvases]);

  // On active canvas change, populate nodes & edges (auto-spacing legacy compact portrait stacks)
  useEffect(() => {
    if (!activeCanvas) return;
    setEditedTitle(activeCanvas.name);
    const synced = syncNodesWithLibrary(activeCanvas.nodes || []);
    const { nodes: spacedNodes } = resolveMediaNodeOverlaps(synced);
    setNodes(spacedNodes as unknown as Node[]);
    setEdges((activeCanvas.edges || []) as Edge[]);

    setTimeout(() => {
      reactFlowInstance?.fitView({ padding: 0.2 });
    }, 150);
  }, [activeCanvas?.id, syncNodesWithLibrary, reactFlowInstance]);

  // Auto-save changes to Dexie with debounce
  const triggerAutoSave = useCallback((updatedNodes: Node[], updatedEdges: Edge[]) => {
    if (!activeCanvas) return;
    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);

    saveTimeoutRef.current = setTimeout(async () => {
      isSavingRef.current = true;
      try {
        const cleanedNodes: CanvasNode[] = updatedNodes.map((n) => ({
          id: n.id,
          type: n.type,
          position: n.position,
          data: n.data as unknown as CanvasNodeData,
          width: n.measured?.width || n.width,
          height: n.measured?.height || n.height
        }));

        const cleanedEdges: CanvasEdge[] = updatedEdges.map((e) => ({
          id: e.id,
          source: e.source,
          target: e.target,
          sourceHandle: e.sourceHandle,
          targetHandle: e.targetHandle,
          relationType: (e.data?.relationType as CanvasEdgeType) || (e as CanvasEdge).relationType || 'sequel',
          label: typeof e.label === 'string' ? e.label : (e.data?.label as string) || undefined,
          animated: e.animated
        }));

        const updated = await saveCanvas({
          ...activeCanvas,
          nodes: cleanedNodes,
          edges: cleanedEdges
        });

        setActiveCanvas(updated);
        setCanvases((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      } catch (err) {
        console.error('Failed to auto-save canvas:', err);
      } finally {
        isSavingRef.current = false;
      }
    }, 600);
  }, [activeCanvas]);

  // Connect handle to handle
  const onConnect: OnConnect = useCallback(
    (params: Connection) => {
      const newEdge: CanvasEdge = {
        id: `edge_${params.source}_${params.target}_${Date.now()}`,
        source: params.source,
        target: params.target,
        sourceHandle: params.sourceHandle,
        targetHandle: params.targetHandle,
        relationType: 'sequel',
        label: 'Sequel',
        animated: false
      };
      setEdges((eds) => {
        const next = addEdge(newEdge as unknown as Edge, eds);
        triggerAutoSave(nodes, next);
        return next;
      });
    },
    [nodes, triggerAutoSave, setEdges]
  );

  // Inspect media callback from node
  const handleInspectNodeData = useCallback(
    (nodeData: CanvasNodeData) => {
      const matched = findLibraryMatchForNodeData(nodeData);
      if (matched) {
        onInspectMedia({
          ...matched,
          igdbId: matched.igdbId ?? nodeData.igdbId ?? undefined,
          platforms: matched.platforms?.length ? matched.platforms : nodeData.platforms,
          selectedPlatform: matched.selectedPlatform ?? nodeData.selectedPlatform ?? undefined,
          developer: matched.developer ?? nodeData.developer ?? undefined,
          developers: matched.developers?.length ? matched.developers : nodeData.developers,
          publishers: matched.publishers?.length ? matched.publishers : nodeData.publishers,
          hoursPlayed: matched.hoursPlayed ?? nodeData.hoursPlayed ?? undefined,
          estimatedPlaytimeHours: matched.estimatedPlaytimeHours ?? nodeData.estimatedPlaytimeHours ?? undefined,
          completionPercent: matched.completionPercent ?? nodeData.completionPercent ?? undefined,
          gameFranchiseId: matched.gameFranchiseId ?? nodeData.gameFranchiseId ?? undefined,
          gameFranchiseName: matched.gameFranchiseName ?? nodeData.gameFranchiseName ?? undefined,
          gameCollectionId: matched.gameCollectionId ?? nodeData.gameCollectionId ?? undefined,
          gameCollectionName: matched.gameCollectionName ?? nodeData.gameCollectionName ?? undefined
        });
      } else {
        // Construct temporary media item so user can inspect or add to library
        const tempMedia: MediaItem = {
          id: nodeData.mediaId || `temp_${Date.now()}`,
          type: (nodeData.type === 'tv' || nodeData.type === 'book') ? nodeData.type : 'movie',
          status: nodeData.status || 'plan_to_watch',
          title: nodeData.title,
          year: nodeData.year || 'N/A',
          releaseDate: nodeData.releaseDate || '',
          overview: nodeData.overview || '',
          posterUrl: nodeData.posterUrl,
          backdropUrl: nodeData.backdropUrl,
          source: nodeData.source || 'tmdb',
          externalId: nodeData.externalId,
          tmdbId: nodeData.tmdbId ?? (nodeData.source === 'tmdb' ? nodeData.externalId : undefined),
          imdbId: nodeData.imdbId ?? undefined,
          igdbId: nodeData.igdbId ?? undefined,
          platforms: nodeData.platforms,
          selectedPlatform: nodeData.selectedPlatform ?? undefined,
          developer: nodeData.developer,
          developers: nodeData.developers,
          publishers: nodeData.publishers,
          hoursPlayed: nodeData.hoursPlayed,
          estimatedPlaytimeHours: nodeData.estimatedPlaytimeHours ?? undefined,
          completionPercent: nodeData.completionPercent,
          gameFranchiseId: nodeData.gameFranchiseId ?? undefined,
          gameFranchiseName: nodeData.gameFranchiseName ?? undefined,
          gameCollectionId: nodeData.gameCollectionId ?? undefined,
          gameCollectionName: nodeData.gameCollectionName ?? undefined,
          collectionId: nodeData.collectionId,
          collectionName: nodeData.collectionName,
          totalEpisodes: nodeData.totalEpisodes || 1,
          watchedEpisodesCount: nodeData.watchedEpisodesCount || 0,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };
        onInspectMedia(tempMedia);
      }
    },
    [findLibraryMatchForNodeData, onInspectMedia]
  );

  // Delete node callback
  const handleDeleteNode = useCallback(
    (nodeId: string) => {
      setNodes((nds) => {
        const nextNodes = nds.filter((n) => n.id !== nodeId);
        setEdges((eds) => {
          const nextEdges = eds.filter((e) => e.source !== nodeId && e.target !== nodeId);
          triggerAutoSave(nextNodes, nextEdges);
          return nextEdges;
        });
        return nextNodes;
      });
    },
    [triggerAutoSave, setNodes, setEdges]
  );

  const handleOpenCreateEdge = useCallback((sourceNodeId?: string) => {
    setSelectedEdge(null);
    setEdgeModalMode('create');
    setConnectSourceNodeId(sourceNodeId);
    setIsEdgeModalOpen(true);
  }, []);

  // Stable node callback context so React.memo on FranchiseMediaNode avoids per-render cloning
  const nodeActions = useMemo(
    () => ({
      onInspect: handleInspectNodeData,
      onDelete: handleDeleteNode,
      onConnectFromNode: handleOpenCreateEdge,
      getLinkedBoardsForNode,
      onJumpToCanvas: handleSelectCanvasByIdClean,
      getFocusViewsForNode,
      activeFocusViewId,
      onEnterFocusView: handleEnterFocusView
    }),
    [
      handleInspectNodeData,
      handleDeleteNode,
      handleOpenCreateEdge,
      getLinkedBoardsForNode,
      handleSelectCanvasByIdClean,
      getFocusViewsForNode,
      activeFocusViewId,
      handleEnterFocusView
    ]
  );

  const availableConnectableNodes = useMemo(
    () =>
      nodes
        .filter((n) => n.type !== 'groupNode')
        .map((n) => {
          const data = n.data as unknown as CanvasNodeData | undefined;
          return {
            id: n.id,
            title: String(data?.title || n.id),
            year: data?.year
          };
        }),
    [nodes]
  );

  // Only persist when nodes are added, removed, or finished dragging (skip select/dimensions noise)
  const handleNodesChange = useCallback(
    (changes: NodeChange<Node>[]) => {
      // While inside a Focus View, nodes use a temporary compact layout so skip persisting drag positions back to full board
      const effectiveChanges = activeFocusViewId
        ? changes.filter((c) => c.type !== 'position' && c.type !== 'dimensions')
        : changes;
      if (effectiveChanges.length === 0) return;

      const shouldPersist = effectiveChanges.some(
        (c) => c.type === 'remove' || c.type === 'add' || (c.type === 'position' && c.dragging === false)
      );
      setNodes((prev) => {
        const next = applyNodeChanges(effectiveChanges, prev);
        if (shouldPersist) {
          triggerAutoSave(next, edgesRef.current);
        }
        return next;
      });
    },
    [setNodes, triggerAutoSave, activeFocusViewId]
  );

  const handleEdgesChange = useCallback(
    (changes: EdgeChange<Edge>[]) => {
      const shouldPersist = changes.some((c) => c.type === 'remove' || c.type === 'add');
      setEdges((prev) => {
        const next = applyEdgeChanges(changes, prev);
        if (shouldPersist) {
          triggerAutoSave(nodesRef.current, next);
        }
        return next;
      });
    },
    [setEdges, triggerAutoSave]
  );

  // Click on edge to edit relation
  const onEdgeClick = useCallback(
    (_: React.MouseEvent, edge: Edge) => {
      const cEdge: CanvasEdge = {
        id: edge.id,
        source: edge.source,
        target: edge.target,
        relationType: (edge.data?.relationType as CanvasEdgeType) || (edge as CanvasEdge).relationType || 'sequel',
        label: typeof edge.label === 'string' ? edge.label : (edge.data?.label as string) || undefined,
        animated: edge.animated
      };
      setSelectedEdge(cEdge);
      setEdgeModalMode('edit');
      setConnectSourceNodeId(undefined);
      setIsEdgeModalOpen(true);
    },
    []
  );

  const handleCreateEdge = useCallback(
    (newEdgeInput: Omit<CanvasEdge, 'id'> & { id?: string }) => {
      const newEdge: CanvasEdge = {
        id: newEdgeInput.id || `edge_${newEdgeInput.source}_${newEdgeInput.target}_${Date.now()}`,
        source: newEdgeInput.source,
        target: newEdgeInput.target,
        sourceHandle: newEdgeInput.sourceHandle || 'right-source',
        targetHandle: newEdgeInput.targetHandle || 'left-target',
        relationType: newEdgeInput.relationType,
        label: newEdgeInput.label,
        animated: newEdgeInput.animated
      };
      setEdges((eds) => {
        const next = addEdge(newEdge as unknown as Edge, eds);
        triggerAutoSave(nodesRef.current, next);
        return next;
      });
    },
    [triggerAutoSave, setEdges]
  );

  const handleCanvasKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.key !== 'Enter' || viewMode !== 'graph') return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag && ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A'].includes(tag)) return;
      const activeEdge = edges.find((ed) => ed.selected);
      if (!activeEdge) return;
      e.preventDefault();
      const cEdge: CanvasEdge = {
        id: activeEdge.id,
        source: activeEdge.source,
        target: activeEdge.target,
        relationType: (activeEdge.data?.relationType as CanvasEdgeType) || (activeEdge as CanvasEdge).relationType || 'sequel',
        label: typeof activeEdge.label === 'string' ? activeEdge.label : (activeEdge.data?.label as string) || undefined,
        animated: activeEdge.animated
      };
      setSelectedEdge(cEdge);
      setEdgeModalMode('edit');
      setConnectSourceNodeId(undefined);
      setIsEdgeModalOpen(true);
    },
    [edges, viewMode]
  );

  // Save edge edit
  const handleSaveEdge = useCallback(
    (updatedEdge: CanvasEdge) => {
      setEdges((eds) => {
        const next = eds.map((e) => {
          if (e.id === updatedEdge.id) {
            return {
              ...e,
              label: updatedEdge.label,
              animated: updatedEdge.animated,
              relationType: updatedEdge.relationType,
              data: {
                ...e.data,
                relationType: updatedEdge.relationType,
                label: updatedEdge.label
              }
            };
          }
          return e;
        });
        triggerAutoSave(nodes, next);
        return next;
      });
    },
    [nodes, triggerAutoSave, setEdges]
  );

  // Delete edge
  const handleDeleteEdge = useCallback(
    (edgeId: string) => {
      setEdges((eds) => {
        const next = eds.filter((e) => e.id !== edgeId);
        triggerAutoSave(nodes, next);
        return next;
      });
    },
    [nodes, triggerAutoSave, setEdges]
  );

  // Auto-layout
  const handleAutoLayout = useCallback(
    (direction: 'LR' | 'TB') => {
      const layouted = getLayoutedElements(nodes, edges, direction);
      setNodes(layouted.nodes);
      setEdges(layouted.edges);
      triggerAutoSave(layouted.nodes, layouted.edges);
      setTimeout(() => {
        reactFlowInstance?.fitView({ padding: 0.2 });
      }, 100);
    },
    [nodes, edges, triggerAutoSave, setNodes, setEdges, reactFlowInstance]
  );

  // Add media node
  const handleAddMediaNode = useCallback(
    (item: Partial<MediaItem>) => {
      const nodeId = `node_${item.id || item.externalId || Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const newNode: Node = {
        id: nodeId,
        type: 'mediaNode',
        position: {
          x: 100 + Math.random() * 200,
          y: 100 + Math.random() * 150
        },
        data: {
          mediaId: item.id,
          title: item.title || 'Untitled',
          year: item.year,
          releaseDate: item.releaseDate,
          type: item.type || 'movie',
          posterUrl: item.posterUrl,
          backdropUrl: item.backdropUrl,
          status: item.status || 'plan_to_watch',
          rating: item.rating ?? null,
          communityRating: item.communityRating ?? null,
          source: item.source || 'tmdb',
          externalId: item.externalId,
          totalEpisodes: item.totalEpisodes || 1,
          watchedEpisodesCount: item.watchedEpisodesCount || 0,
          overview: item.overview || '',
          collectionId: item.collectionId,
          collectionName: item.collectionName,
          ...(item.type === 'game'
            ? {
                igdbId: item.igdbId ?? item.externalId ?? null,
                platforms: item.platforms,
                selectedPlatform: item.selectedPlatform ?? null,
                developer: item.developer,
                developers: item.developers,
                publishers: item.publishers,
                hoursPlayed: item.hoursPlayed ?? 0,
                estimatedPlaytimeHours: item.estimatedPlaytimeHours ?? null,
                completionPercent: item.completionPercent ?? 0,
                gameFranchiseId: item.gameFranchiseId ?? null,
                gameFranchiseName: item.gameFranchiseName ?? null,
                gameCollectionId: item.gameCollectionId ?? null,
                gameCollectionName: item.gameCollectionName ?? null
              }
            : {})
        }
      };

      setNodes((nds) => {
        const next = [...nds, newNode];
        triggerAutoSave(next, edges);
        return next;
      });
    },
    [edges, triggerAutoSave, setNodes]
  );

  // Import TMDB Collection Graph (with automatic crossover deduplication)
  const handleImportCollection = useCallback(
    (importedNodes: CanvasNode[], importedEdges: CanvasEdge[]) => {
      const collectionLabel =
        importedNodes.find((n) => n.data?.collectionName)?.data?.collectionName ||
        'Imported Collection';
      const merged = mergeCanvasGraphs(
        nodes as unknown as CanvasNode[],
        edges as unknown as CanvasEdge[],
        { name: collectionLabel, nodes: importedNodes, edges: importedEdges },
        activeCanvas?.name
      );
      const syncedNodes = syncNodesWithLibrary(merged.nodes);
      const layouted = getLayoutedElements(
        syncedNodes as unknown as Node[],
        merged.edges as unknown as Edge[],
        'LR'
      );
      setNodes(layouted.nodes);
      setEdges(layouted.edges);
      triggerAutoSave(layouted.nodes, layouted.edges);
      setTimeout(() => {
        reactFlowInstance?.fitView({ padding: 0.2 });
      }, 100);
    },
    [nodes, edges, activeCanvas?.name, syncNodesWithLibrary, triggerAutoSave, setNodes, setEdges, reactFlowInstance]
  );

  // Export current canvas board as standalone JSON
  const handleExportCanvasJson = useCallback(() => {
    if (!activeCanvas) return;
    const cleanedNodes: CanvasNode[] = nodes.map((n) => ({
      id: n.id,
      type: n.type,
      position: n.position,
      data: n.data as unknown as CanvasNodeData,
      width: n.measured?.width || n.width,
      height: n.measured?.height || n.height
    }));
    const cleanedEdges: CanvasEdge[] = edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      sourceHandle: e.sourceHandle,
      targetHandle: e.targetHandle,
      relationType: (e.data?.relationType as CanvasEdgeType) || (e as CanvasEdge).relationType || 'sequel',
      label: typeof e.label === 'string' ? e.label : (e.data?.label as string) || undefined,
      animated: e.animated
    }));

    const hierarchyHints = getCanvasExportHierarchyHints(activeCanvas, canvasFolders, canvases);
    const payload = serializeCanvasForExport(
      {
        ...activeCanvas,
        nodes: cleanedNodes,
        edges: cleanedEdges
      },
      hierarchyHints
    );
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = buildCanvasExportFilename(activeCanvas.name);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setImportNotice(`Exported "${activeCanvas.name}" to ${link.download}`);
  }, [activeCanvas, nodes, edges, canvasFolders, canvases]);

  // Apply portable folder & sub-board organization layout
  const handleApplyOrganization = useCallback(
    async (payload: CanvasOrganizationPayload) => {
      const result = await applyCanvasOrganization(payload);
      const [nextCanvases, nextFolders] = await Promise.all([
        getCanvases(),
        getCanvasFolders()
      ]);
      setCanvases(nextCanvases);
      setCanvasFolders(nextFolders);
      setActiveCanvas((prev) =>
        prev ? nextCanvases.find((c) => c.id === prev.id) || nextCanvases[0] || null : nextCanvases[0] || null
      );
      openSidebar();
      const focusNote =
        result.syncedFocusViewsCount > 0
          ? ` • ${result.syncedFocusViewsCount} focus view${result.syncedFocusViewsCount === 1 ? '' : 's'} synced`
          : '';
      const skippedNote =
        result.skippedBoardsCount > 0
          ? ` (${result.skippedBoardsCount} not present locally)`
          : '';
      setImportNotice(
        `Organized ${result.movedBoardsCount} board${result.movedBoardsCount === 1 ? '' : 's'} across ${nextFolders.length} folder${nextFolders.length === 1 ? '' : 's'}${focusNote}${skippedNote}.`
      );
    },
    [openSidebar]
  );

  const handleImportOrganizationFile = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        const payload = parseCanvasOrganizationJson(text);
        await handleApplyOrganization(payload);
      } catch (err) {
        setImportNotice(
          err instanceof Error ? `Layout import failed: ${err.message}` : 'Layout import failed.'
        );
      }
    },
    [handleApplyOrganization]
  );

  const handleExportOrganization = useCallback(() => {
    const payload = serializeCanvasOrganization(canvasFolders, canvases);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'board-organization-layout.json';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setImportNotice(
      `Exported organization layout (${(payload.folders || []).length} folders, ${payload.assignments.length} assignments).`
    );
  }, [canvasFolders, canvases]);

  // Import parsed JSON as a brand-new Franchise Canvas board
  const handleImportAsNewBoard = useCallback(
    async (parsed: ParsedCanvasImport) => {
      const syncedNodes = syncNodesWithLibrary(parsed.nodes);
      const needsLayout =
        syncedNodes.length > 1 &&
        syncedNodes.every((n) => (n.position?.x || 0) === 0 && (n.position?.y || 0) === 0);

      let finalNodes = syncedNodes as unknown as Node[];
      let finalEdges = parsed.edges as unknown as Edge[];
      if (needsLayout) {
        const layouted = getLayoutedElements(finalNodes, finalEdges, 'LR');
        finalNodes = layouted.nodes;
        finalEdges = layouted.edges;
      }

      let targetParentCanvasId: string | null = null;
      let targetFolderId: string | null = activeCanvas?.folderId ?? null;

      if (parsed.parentBoardName) {
        const parentMatch = canvases.find(
          (c) => c.name.trim().toLowerCase() === parsed.parentBoardName!.trim().toLowerCase()
        );
        if (parentMatch) {
          targetParentCanvasId = parentMatch.id;
          targetFolderId = null;
        }
      }

      const newBoard = await saveCanvas({
        name: parsed.name,
        description: parsed.description || 'Imported Franchise Universe',
        folderId: targetFolderId,
        parentCanvasId: targetParentCanvasId,
        focusViews: parsed.focusViews || [],
        nodes: finalNodes as unknown as CanvasNode[],
        edges: finalEdges as unknown as CanvasEdge[],
        viewport: parsed.viewport
      });

      if (!targetParentCanvasId && parsed.folderPath && parsed.folderPath.length > 0) {
        await applyCanvasOrganization({
          schemaVersion: 1,
          app: 'BingeLog',
          type: 'canvas_organization',
          exportedAt: new Date().toISOString(),
          folders: [{ path: parsed.folderPath }],
          assignments: [{ boardName: newBoard.name, folderPath: parsed.folderPath }]
        });
        const [refreshedCanvases, refreshedFolders] = await Promise.all([
          getCanvases(),
          getCanvasFolders()
        ]);
        setCanvases(refreshedCanvases);
        setCanvasFolders(refreshedFolders);
        setActiveCanvas(refreshedCanvases.find((c) => c.id === newBoard.id) || newBoard);
      } else {
        setCanvases((prev) => [newBoard, ...prev]);
        setActiveCanvas(newBoard);
      }

      setImportNotice(`Imported "${newBoard.name}" (${newBoard.nodes.length} nodes) as a new board.`);
      setTimeout(() => {
        reactFlowInstance?.fitView({ padding: 0.2 });
      }, 150);
    },
    [syncNodesWithLibrary, reactFlowInstance, activeCanvas?.folderId, canvases]
  );

  // Merge one or more parsed boards into the current board with automatic crossover deduplication
  const applyMergedBoardsToCurrent = useCallback(
    (boardsToMerge: ParsedCanvasImport[], autoLayout: boolean, noticePrefix: string) => {
      if (!activeCanvas || boardsToMerge.length === 0) return;
      const currentNodes: CanvasNode[] = nodes.map((n) => ({
        id: n.id,
        type: n.type,
        position: n.position,
        data: n.data as unknown as CanvasNodeData,
        width: n.measured?.width || n.width,
        height: n.measured?.height || n.height
      }));
      const currentEdges: CanvasEdge[] = edges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        sourceHandle: e.sourceHandle,
        targetHandle: e.targetHandle,
        relationType: (e.data?.relationType as CanvasEdgeType) || (e as CanvasEdge).relationType || 'sequel',
        label: typeof e.label === 'string' ? e.label : (e.data?.label as string) || undefined,
        animated: e.animated
      }));

      const merged = mergeMultipleCanvasGraphs(currentNodes, currentEdges, boardsToMerge, activeCanvas.name);
      const syncedNodes = syncNodesWithLibrary(merged.nodes);

      let finalNodes = syncedNodes as unknown as Node[];
      let finalEdges = merged.edges as unknown as Edge[];
      if (autoLayout) {
        const layouted = getLayoutedElements(finalNodes, finalEdges, 'LR');
        finalNodes = layouted.nodes;
        finalEdges = layouted.edges;
      }

      setNodes(finalNodes);
      setEdges(finalEdges);
      triggerAutoSave(finalNodes, finalEdges);

      const { addedNodes, mergedBridgeNodes, bridgeTitles } = merged.stats;
      const bridgeNote =
        mergedBridgeNodes > 0
          ? ` • ${mergedBridgeNodes} crossover bridge${mergedBridgeNodes === 1 ? '' : 's'} (${bridgeTitles.slice(0, 3).join(', ')}${bridgeTitles.length > 3 ? '…' : ''})`
          : '';
      setImportNotice(`${noticePrefix}: +${addedNodes} items${bridgeNote}`);

      setTimeout(() => {
        reactFlowInstance?.fitView({ padding: 0.2 });
      }, 150);
    },
    [activeCanvas, nodes, edges, syncNodesWithLibrary, setNodes, setEdges, triggerAutoSave, reactFlowInstance]
  );

  const handleMergeIntoCurrentBoard = useCallback(
    (parsed: ParsedCanvasImport, autoLayout: boolean) => {
      applyMergedBoardsToCurrent([parsed], autoLayout, `Merged "${parsed.name}"`);
    },
    [applyMergedBoardsToCurrent]
  );

  const handleMergeMultipleIntoCurrentBoard = useCallback(
    (boards: ParsedCanvasImport[], autoLayout: boolean) => {
      if (boards.length === 0) return;
      const label =
        boards.length === 1 ? `Merged "${boards[0].name}"` : `Merged ${boards.length} boards`;
      applyMergedBoardsToCurrent(boards, autoLayout, label);
    },
    [applyMergedBoardsToCurrent]
  );

  // Add group node
  const handleAddGroupNode = useCallback(
    (label: string, description: string, color: string) => {
      const newGroup: Node = {
        id: `group_${Date.now()}`,
        type: 'groupNode',
        position: { x: 50, y: 50 },
        data: {
          type: 'group',
          title: label,
          label,
          description,
          color
        }
      };
      setNodes((nds) => {
        const next = [newGroup, ...nds];
        triggerAutoSave(next, edges);
        return next;
      });
    },
    [edges, triggerAutoSave, setNodes]
  );

  // Create new board (optionally inside a specific folder or as a sub-board)
  const handleCreateNewCanvas = async (target?: {
    folderId?: string | null;
    parentCanvasId?: string | null;
  }) => {
    const name = `Franchise Universe ${canvases.length + 1}`;
    const hasExplicitTarget = Boolean(target && ('folderId' in target || 'parentCanvasId' in target));
    const parentCanvasId = hasExplicitTarget ? (target?.parentCanvasId ?? null) : null;
    const folderId = parentCanvasId
      ? null
      : hasExplicitTarget
      ? (target?.folderId ?? null)
      : (activeCanvas?.folderId ?? null);

    const newBoard = await saveCanvas({
      name,
      description: 'Timeline and interconnectivity map',
      folderId,
      parentCanvasId,
      nodes: [],
      edges: []
    });
    setCanvases((prev) => [newBoard, ...prev]);
    setActiveCanvas(newBoard);
  };

  // Folder CRUD handlers
  const handleSaveFolder = async (input: {
    id?: string;
    name: string;
    parentFolderId: string | null;
    parentCanvasId: string | null;
    color?: string;
  }) => {
    await saveCanvasFolder(input);
    const nextFolders = await getCanvasFolders();
    setCanvasFolders(nextFolders);
    openSidebar();
  };

  // Focus View CRUD handlers
  const handleSaveFocusView = async (view: CanvasFocusView) => {
    const target = focusModalState.targetCanvas || activeCanvas;
    if (!target) return;
    const existing = Array.isArray(target.focusViews) ? target.focusViews : [];
    const idx = existing.findIndex((v) => v.id === view.id);
    const nextViews = idx >= 0
      ? existing.map((v) => (v.id === view.id ? view : v))
      : [...existing, view];

    const updated = await saveCanvas({
      ...target,
      focusViews: nextViews
    });
    setCanvases((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    if (activeCanvas?.id === updated.id) {
      setActiveCanvas(updated);
      setActiveFocusViewId(view.id);
      setFocusIncludeNeighbors(Boolean(view.includeDirectCrossovers));
      setTimeout(() => {
        reactFlowInstance?.fitView({ padding: 0.25 });
      }, 120);
    }
    setImportNotice(`Saved focus view "${view.name}" (${view.nodeIds.length} items).`);
  };

  const handleDeleteFocusViewById = async (target: FranchiseCanvas, viewId: string) => {
    const existing = Array.isArray(target.focusViews) ? target.focusViews : [];
    const nextViews = existing.filter((v) => v.id !== viewId);
    const updated = await saveCanvas({
      ...target,
      focusViews: nextViews
    });
    setCanvases((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    if (activeCanvas?.id === updated.id) {
      setActiveCanvas(updated);
      if (activeFocusViewId === viewId) {
        setActiveFocusViewId(null);
      }
    }
  };

  const handleDeleteFolder = async (folder: CanvasFolder) => {
    if (!window.confirm(`Delete folder "${folder.name}"? Boards and subfolders inside will move up one level (nothing is deleted).`)) {
      return;
    }
    await deleteCanvasFolder(folder.id);
    const [nextFolders, nextCanvases] = await Promise.all([
      getCanvasFolders(),
      getCanvases()
    ]);
    setCanvasFolders(nextFolders);
    setCanvases(nextCanvases);
    setActiveCanvas((prev) =>
      prev ? nextCanvases.find((c) => c.id === prev.id) || nextCanvases[0] || null : nextCanvases[0] || null
    );
  };

  // Move board between folders / root / sub-board
  const handleMoveBoard = async (
    canvasId: string,
    target: { folderId?: string | null; parentCanvasId?: string | null }
  ) => {
    const updated = await moveCanvas(canvasId, target);
    if (!updated) return;
    const nextCanvases = await getCanvases();
    setCanvases(nextCanvases);
    setActiveCanvas((prev) =>
      prev && prev.id === updated.id ? nextCanvases.find((c) => c.id === updated.id) || updated : prev
    );
  };

  // Rename board
  const handleSaveTitle = async () => {
    if (!activeCanvas || !editedTitle.trim()) return;
    const updated = await saveCanvas({
      ...activeCanvas,
      name: editedTitle.trim()
    });
    setActiveCanvas(updated);
    setCanvases((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    setIsEditingTitle(false);
  };

  // Rename a specific board from the sidebar
  const handleRenameBoardFromSidebar = async (canvas: FranchiseCanvas) => {
    const nextName = window.prompt('Rename board:', canvas.name);
    if (!nextName || !nextName.trim() || nextName.trim() === canvas.name) return;
    const updated = await saveCanvas({
      ...canvas,
      name: nextName.trim()
    });
    setCanvases((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    setActiveCanvas((prev) => (prev && prev.id === updated.id ? updated : prev));
  };

  // Delete a specific board (non-destructive for child sub-boards)
  const handleDeleteCanvasById = async (target: FranchiseCanvas) => {
    if (!window.confirm(`Are you sure you want to delete "${target.name}"? Any sub-boards will move up one level.`)) return;
    await deleteCanvas(target.id);
    const remaining = await getCanvases();
    if (remaining.length === 0) {
      await loadCanvases();
    } else {
      setCanvases(remaining);
      setActiveCanvas((prev) =>
        prev && prev.id === target.id ? remaining[0] : remaining.find((c) => c.id === prev?.id) || remaining[0]
      );
    }
  };

  // Delete active board
  const handleDeleteCanvas = async () => {
    if (!activeCanvas) return;
    await handleDeleteCanvasById(activeCanvas);
  };

  // Clear current canvas nodes
  const handleClearCanvas = () => {
    if (!window.confirm('Clear all media nodes and connections from this board?')) return;
    setNodes([]);
    setEdges([]);
    triggerAutoSave([], []);
  };

  return (
    <div className="franchise-canvas-view flex-1 min-h-0 flex flex-col bg-[var(--bg-primary)] overflow-hidden relative pb-20 md:pb-0">
      <h1 className="sr-only">Franchise Canvas</h1>
      {/* Canvas Top Bar */}
      <div className="franchise-canvas-topbar shrink-0 z-10 bg-[var(--bg-secondary)]/90 backdrop-blur-md border-b border-[var(--border-light)] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shadow-xs">
        {/* Left: Sidebar Toggle, Breadcrumb & Board Selector */}
        <div className="flex items-center gap-2.5 min-w-0 flex-wrap">
          <IconButton
            label={isSidebarOpen ? 'Hide boards sidebar' : 'Show boards sidebar'}
            title={isSidebarOpen ? 'Hide boards sidebar' : 'Show boards sidebar'}
            onClick={toggleSidebar}
            className="p-1.5 rounded-xl bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-light)] transition-colors shrink-0"
          >
            {isSidebarOpen ? (
              <PanelLeftClose className="w-4 h-4" aria-hidden="true" />
            ) : (
              <PanelLeftOpen className="w-4 h-4" aria-hidden="true" />
            )}
          </IconButton>

          <div className="w-8 h-8 rounded-xl bg-[var(--accent)]/15 text-[var(--accent-text)] flex items-center justify-center font-bold shrink-0">
            <Network className="w-4 h-4" aria-hidden="true" />
          </div>

          <div className="flex flex-col min-w-0 gap-0.5">
            {(activeBreadcrumb.length > 1 || activeFocusView) && (
              <nav aria-label="Board location" className="flex items-center gap-1 text-[10px] font-semibold text-[var(--text-secondary)] flex-wrap">
                {(activeFocusView ? activeBreadcrumb : activeBreadcrumb.slice(0, -1)).map((crumb, idx) => (
                  <React.Fragment key={`${crumb.kind}_${crumb.id}`}>
                    {idx > 0 && <ChevronRight className="w-3 h-3 text-[var(--text-tertiary)] shrink-0" aria-hidden="true" />}
                    {crumb.kind === 'folder' ? (
                      <button
                        type="button"
                        onClick={openSidebar}
                        className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] transition-colors"
                      >
                        <Folder
                          className="w-3 h-3 shrink-0"
                          style={{ color: crumb.color || 'var(--accent-text)' }}
                          aria-hidden="true"
                        />
                        <span className="truncate max-w-[140px]">{crumb.name}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          if (activeCanvas && crumb.id === activeCanvas.id) {
                            handleExitFocusView();
                          } else {
                            handleSelectCanvasByIdClean(crumb.id);
                          }
                        }}
                        className="inline-flex items-center gap-1 hover:text-[var(--accent-text)] transition-colors"
                      >
                        <span className="truncate max-w-[140px]">{crumb.name}</span>
                      </button>
                    )}
                  </React.Fragment>
                ))}
                {activeFocusView && (
                  <>
                    <ChevronRight className="w-3 h-3 text-[var(--text-tertiary)] shrink-0" aria-hidden="true" />
                    <span className="inline-flex items-center gap-1 text-[var(--accent-text)] font-bold">
                      <Crosshair className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span className="truncate max-w-[140px]">{activeFocusView.name}</span>
                    </span>
                  </>
                )}
              </nav>
            )}

            <div className="flex items-center gap-2">
              {isEditingTitle ? (
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    aria-label="Board title"
                    value={editedTitle}
                    onChange={(e) => setEditedTitle(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleSaveTitle()}
                    className="px-2.5 py-1 rounded-lg bg-[var(--input-bg)] border border-[var(--accent)] text-xs font-bold text-[var(--text-primary)]"
                    autoFocus
                  />
                  <IconButton
                    label="Save board title"
                    onClick={handleSaveTitle}
                    className="p-1 rounded bg-[var(--accent)] text-[var(--accent-fg)] hover:brightness-110"
                  >
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  </IconButton>
                </div>
              ) : (
                <div className="flex items-center gap-1.5 group">
                  <SelectField
                    label="Select franchise board"
                    srOnlyLabel
                    wrapperClassName="relative"
                    value={activeCanvas?.id || ''}
                    onChange={(e) => {
                      const found = canvases.find((c) => c.id === e.target.value);
                      if (found) setActiveCanvas(found);
                    }}
                    className="appearance-none pl-3 pr-7 py-1.5 rounded-xl bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] border border-[var(--input-border)] text-xs font-bold text-[var(--text-primary)] cursor-pointer transition-all max-w-[280px] sm:max-w-[340px]"
                    trailingIcon={<ChevronDown className="w-3.5 h-3.5 absolute right-2.5 top-2.5 pointer-events-none text-[var(--text-secondary)]" aria-hidden="true" />}
                  >
                    {flattenedBoardsForSelect.map(({ canvas: c, label }) => (
                      <option key={c.id} value={c.id}>
                        {label} ({c.nodes?.length || 0} items)
                      </option>
                    ))}
                  </SelectField>

                  <IconButton
                    label="Rename Board"
                    onClick={() => setIsEditingTitle(true)}
                    className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors opacity-70 group-hover:opacity-100"
                  >
                    <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                  </IconButton>
                </div>
              )}

              <button
                type="button"
                onClick={() => handleCreateNewCanvas()}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] border border-[var(--border-light)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-all shadow-xs"
                title="Create New Franchise Board"
              >
                <FolderPlus className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                <span className="hidden sm:inline">New Board</span>
              </button>
            </div>
          </div>
        </div>

        {/* Right: Actions */}
        <div className="flex items-center gap-2 flex-wrap">
          {/* Graph | Calendar View Toggle */}
          <div role="group" aria-label="Canvas view mode" className="flex items-center p-1 rounded-xl bg-[var(--bg-tertiary)] border border-[var(--border-light)]">
            <button
              type="button"
              aria-pressed={viewMode === 'graph'}
              onClick={() => setViewMode('graph')}
              className={`min-h-6 flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold transition-all ${
                viewMode === 'graph'
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
              title="Node-and-edge graph view"
            >
              <Network className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Graph</span>
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'calendar'}
              onClick={() => setViewMode('calendar')}
              className={`min-h-6 flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold transition-all ${
                viewMode === 'calendar'
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
              title="Release-date calendar and timeline view"
            >
              <CalendarDays className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Calendar</span>
            </button>
          </div>

          {/* Add to Board Button */}
          <button
            type="button"
            onClick={() => setIsQuickAddOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--accent)] hover:brightness-110 text-[var(--accent-fg)] text-xs font-bold shadow-md shadow-[var(--accent)]/25 transition-all active:scale-95"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Add / Import Series</span>
          </button>

          {/* Connect Nodes Button (Keyboard-accessible edge creator) */}
          {viewMode === 'graph' && (
            <button
              type="button"
              onClick={() => handleOpenCreateEdge()}
              disabled={availableConnectableNodes.length < 2}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-light)] text-xs font-semibold transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              title="Create a connection between two nodes on this board"
            >
              <Link2 className="w-3.5 h-3.5 text-[var(--accent-text)]" aria-hidden="true" />
              <span>Connect Nodes</span>
            </button>
          )}

          {/* New Focus View Button */}
          {activeCanvas && nodes.length > 0 && (
            <button
              type="button"
              onClick={() => {
                const selectedIds = nodes
                  .filter((n) => n.selected && n.type !== 'groupNode')
                  .map((n) => n.id);
                setFocusModalState({
                  isOpen: true,
                  targetCanvas: activeCanvas,
                  editingFocusView: null,
                  initialSelectedNodeIds: selectedIds
                });
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-light)] text-xs font-semibold transition-all"
              title="Save a focus view slice of items on this board (pre-selects highlighted nodes)"
            >
              <Crosshair className="w-3.5 h-3.5 text-[var(--accent-text)]" aria-hidden="true" />
              <span className="hidden sm:inline">Focus</span>
            </button>
          )}

          {/* Auto Layout Options (Graph mode only) */}
          {viewMode === 'graph' && (
            <div className="hidden sm:flex items-center border border-[var(--border-light)] rounded-xl overflow-hidden bg-[var(--bg-tertiary)]">
              <button
                type="button"
                onClick={() => handleAutoLayout('LR')}
                className="flex items-center gap-1 px-2.5 py-1.5 hover:bg-[var(--bg-hover)] text-xs font-semibold text-[var(--text-primary)] transition-colors border-r border-[var(--border-light)]"
                title="Auto-arrange timeline left-to-right"
              >
                <ArrowRight className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                <span>Timeline</span>
              </button>
              <button
                type="button"
                onClick={() => handleAutoLayout('TB')}
                className="flex items-center gap-1 px-2.5 py-1.5 hover:bg-[var(--bg-hover)] text-xs font-semibold text-[var(--text-primary)] transition-colors"
                title="Auto-arrange tree top-to-bottom"
              >
                <LayoutGrid className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                <span>Tree</span>
              </button>
            </div>
          )}

          {/* Import / Export JSON */}
          <div className="flex items-center border border-[var(--border-light)] rounded-xl overflow-hidden bg-[var(--bg-tertiary)]">
            <button
              type="button"
              onClick={() => setIsImportModalOpen(true)}
              className="flex items-center gap-1 px-2.5 py-1.5 hover:bg-[var(--bg-hover)] text-xs font-semibold text-[var(--text-primary)] transition-colors border-r border-[var(--border-light)]"
              title="Import Franchise Canvas JSON (New Board or Merge Crossover)"
            >
              <Upload className="w-3.5 h-3.5 text-[var(--accent-text)]" />
              <span className="hidden md:inline">Import</span>
            </button>
            <button
              type="button"
              onClick={handleExportCanvasJson}
              className="flex items-center gap-1 px-2.5 py-1.5 hover:bg-[var(--bg-hover)] text-xs font-semibold text-[var(--text-primary)] transition-colors"
              title="Export current board as standalone JSON"
            >
              <Download className="w-3.5 h-3.5 text-[var(--accent-text)]" />
              <span className="hidden md:inline">Export</span>
            </button>
          </div>

          {/* Fit View (Graph mode only) */}
          {viewMode === 'graph' && (
            <IconButton
              label="Fit View"
              onClick={() => reactFlowInstance?.fitView({ padding: 0.2 })}
              className="p-1.5 rounded-xl bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-light)] transition-colors"
            >
              <Maximize2 className="w-4 h-4" aria-hidden="true" />
            </IconButton>
          )}

          {/* Clear Board */}
          <IconButton
            label="Clear All Nodes"
            onClick={handleClearCanvas}
            className="p-1.5 rounded-xl bg-[var(--bg-tertiary)] hover:bg-rose-500 hover:text-white text-[var(--text-secondary)] border border-[var(--border-light)] transition-colors"
          >
            <Trash2 className="w-4 h-4" aria-hidden="true" />
          </IconButton>

          {/* Delete Board */}
          {canvases.length > 1 && (
            <button
              type="button"
              onClick={handleDeleteCanvas}
              className="text-[11px] text-rose-400 hover:text-rose-300 font-semibold px-2 py-1 transition-colors"
              title="Delete this entire board"
            >
              Delete Board
            </button>
          )}
        </div>
      </div>

      {/* Main Workspace Row: Collapsible Sidebar + Calendar / React Flow Graph */}
      <div className="flex-1 w-full min-h-0 flex relative overflow-hidden">
        <CanvasSidebar
          isOpen={isSidebarOpen}
          onClose={() => {
            setIsSidebarOpen(false);
            try {
              if (typeof localStorage !== 'undefined') {
                localStorage.setItem('bingelog_canvas_sidebar_open', 'false');
              }
            } catch {
              // ignore
            }
          }}
          folders={canvasFolders}
          canvases={canvases}
          activeCanvasId={activeCanvas?.id}
          activeFocusViewId={activeFocusViewId}
          bridgedBoards={bridgedBoards}
          onSelectCanvas={(canvasId) => {
            handleSelectCanvasByIdClean(canvasId);
            if (typeof window !== 'undefined' && window.innerWidth < 768) {
              setIsSidebarOpen(false);
            }
          }}
          onSelectFocusView={handleSelectFocusViewFromSidebar}
          onCreateFolder={(target) =>
            setFolderModalState({
              isOpen: true,
              editingFolder: null,
              initialParentFolderId: target?.parentFolderId ?? null,
              initialParentCanvasId: target?.parentCanvasId ?? null
            })
          }
          onEditFolder={(folder) =>
            setFolderModalState({
              isOpen: true,
              editingFolder: folder,
              initialParentFolderId: folder.parentFolderId ?? null,
              initialParentCanvasId: folder.parentCanvasId ?? null
            })
          }
          onDeleteFolder={handleDeleteFolder}
          onCreateBoard={(target) => handleCreateNewCanvas(target)}
          onCreateFocusView={(canvas) => {
            const selectedIds = canvas.id === activeCanvas?.id
              ? nodes.filter((n) => n.selected && n.type !== 'groupNode').map((n) => n.id)
              : [];
            setFocusModalState({
              isOpen: true,
              targetCanvas: canvas,
              editingFocusView: null,
              initialSelectedNodeIds: selectedIds
            });
          }}
          onEditFocusView={(canvas, view) =>
            setFocusModalState({
              isOpen: true,
              targetCanvas: canvas,
              editingFocusView: view,
              initialSelectedNodeIds: view.nodeIds
            })
          }
          onDeleteFocusView={(canvas, view) => {
            if (window.confirm(`Delete focus view "${view.name}"? (No media items will be removed from the board.)`)) {
              handleDeleteFocusViewById(canvas, view.id);
            }
          }}
          onMoveBoard={(canvas) => setMoveModalCanvas(canvas)}
          onDirectMoveBoard={handleMoveBoard}
          onRenameBoard={handleRenameBoardFromSidebar}
          onDeleteBoard={handleDeleteCanvasById}
          onImportOrganizationFile={handleImportOrganizationFile}
          onExportOrganization={handleExportOrganization}
        />

        <div
          onKeyDown={handleCanvasKeyDown}
          className="flex-1 min-w-0 min-h-0 flex flex-col relative"
        >
        {viewMode === 'calendar' ? (
          <FranchiseCalendarView
            nodes={displayedGraph.nodes as unknown as CanvasNode[]}
            boardName={activeFocusView ? `${activeCanvas?.name || 'Franchise Canvas'} — ${activeFocusView.name}` : (activeCanvas?.name || 'Franchise Canvas')}
            onInspectNode={handleInspectNodeData}
            onOpenQuickAdd={() => setIsQuickAddOpen(true)}
          />
        ) : (
          <CanvasNodeActionsContext.Provider value={nodeActions}>
            <ReactFlow
              nodes={displayedGraph.nodes}
              edges={displayedGraph.edges}
              onNodesChange={handleNodesChange}
              onEdgesChange={handleEdgesChange}
              onConnect={onConnect}
              onEdgeClick={onEdgeClick}
              onInit={setReactFlowInstance}
              nodeTypes={nodeTypes}
              onlyRenderVisibleElements
              fitView
              minZoom={0.15}
              maxZoom={2.0}
              defaultEdgeOptions={{
                type: 'smoothstep',
                animated: false,
                style: { stroke: 'var(--accent)', strokeWidth: 2 }
              }}
            >
              <Background variant={BackgroundVariant.Dots} gap={20} size={1.2} color="rgba(255, 255, 255, 0.08)" />
              <Controls className="!bg-[var(--bg-secondary)] !border-[var(--border-light)] !shadow-xl !rounded-2xl overflow-hidden" />
              <MiniMap
                nodeStrokeWidth={3}
                zoomable
                pannable
                className="!bg-[var(--bg-secondary)] !border-[var(--border-light)] !rounded-2xl !shadow-xl overflow-hidden"
              />
            </ReactFlow>
          </CanvasNodeActionsContext.Provider>
        )}

        {/* Active Focus View Banner */}
        {activeFocusView && activeCanvas && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-2xl bg-[var(--modal-bg)]/95 border border-[var(--border-light)] shadow-xl backdrop-blur-md text-xs">
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: activeFocusView.color || 'var(--accent)' }}
              aria-hidden="true"
            />
            <span className="font-bold text-[var(--text-primary)] truncate max-w-[180px]">
              {activeFocusView.name}
            </span>
            <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
              {displayedGraph.primaryCount} items
              {displayedGraph.neighborCount > 0 ? ` + ${displayedGraph.neighborCount} crossovers` : ''}
            </span>
            <button
              type="button"
              aria-pressed={focusIncludeNeighbors}
              onClick={() => setFocusIncludeNeighbors((prev) => !prev)}
              className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border transition-colors ${
                focusIncludeNeighbors
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--accent)]'
                  : 'bg-[var(--bg-tertiary)] text-[var(--text-secondary)] border-[var(--border-light)] hover:text-[var(--text-primary)]'
              }`}
            >
              + Crossovers
            </button>
            <button
              type="button"
              onClick={() =>
                setFocusModalState({
                  isOpen: true,
                  targetCanvas: activeCanvas,
                  editingFocusView: activeFocusView,
                  initialSelectedNodeIds: activeFocusView.nodeIds
                })
              }
              className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-light)] transition-colors"
            >
              Edit
            </button>
            <button
              type="button"
              onClick={handleExitFocusView}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-light)] transition-colors"
            >
              <X className="w-3 h-3" aria-hidden="true" />
              <span>Exit Focus</span>
            </button>
          </div>
        )}

        {/* Import / Merge Feedback Toast */}
        {importNotice && (
          <div
            role="status"
            aria-live="polite"
            className={`absolute ${activeFocusView ? 'top-14' : 'top-3'} left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 px-3.5 py-2 rounded-2xl bg-[var(--bg-secondary)]/95 border border-[var(--accent)]/40 shadow-xl backdrop-blur-md text-xs font-semibold text-[var(--text-primary)] max-w-lg`}
          >
            <span className="truncate">{importNotice}</span>
            <IconButton
              label="Dismiss canvas notification"
              title="Dismiss"
              onClick={() => setImportNotice(null)}
              className="p-1 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors shrink-0"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </IconButton>
          </div>
        )}

        {/* Empty Canvas Prompt (Graph mode) */}
        {viewMode === 'graph' && nodes.length === 0 && (
          <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center p-6 text-center">
            <div className="w-16 h-16 rounded-3xl bg-[var(--accent)]/10 border border-[var(--accent)]/20 flex items-center justify-center text-[var(--accent-text)] mb-4">
              <Sparkles className="w-8 h-8" />
            </div>
            <h3 className="text-lg font-bold text-[var(--text-primary)] mb-1">
              Start Your Franchise Map
            </h3>
            <p className="text-xs text-[var(--text-secondary)] max-w-md mb-6 leading-relaxed">
              Import full movie series (e.g. <em>Avengers</em>, <em>Star Wars</em>, <em>Harry Potter</em>) with one click, or add items from your watch library to map out interconnecting timelines.
            </p>
            <button
              type="button"
              onClick={() => setIsQuickAddOpen(true)}
              className="pointer-events-auto flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--accent)] hover:brightness-110 text-[var(--accent-fg)] text-xs font-bold shadow-lg shadow-[var(--accent)]/30 transition-all active:scale-95"
            >
              <Plus className="w-4 h-4" />
              <span>Add Media or Import Series</span>
            </button>
          </div>
        )}
        </div>
      </div>

      {/* Quick Add Modal */}
      <CanvasQuickAddModal
        isOpen={isQuickAddOpen}
        onClose={() => setIsQuickAddOpen(false)}
        libraryItems={libraryItems}
        onAddMediaNode={handleAddMediaNode}
        onImportCollection={handleImportCollection}
        onAddGroupNode={handleAddGroupNode}
      />

      {/* Import / Merge JSON Modal */}
      <CanvasImportModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        activeCanvasId={activeCanvas?.id}
        activeCanvasName={activeCanvas?.name}
        availableBoards={canvases}
        folders={canvasFolders}
        existingNodes={nodes as unknown as CanvasNode[]}
        existingEdges={edges as unknown as CanvasEdge[]}
        onImportAsNewBoard={handleImportAsNewBoard}
        onMergeIntoCurrentBoard={handleMergeIntoCurrentBoard}
        onMergeMultipleIntoCurrentBoard={handleMergeMultipleIntoCurrentBoard}
        onImportOrganization={handleApplyOrganization}
      />

      {/* Folder Create / Edit Modal */}
      <CanvasFolderModal
        isOpen={folderModalState.isOpen}
        onClose={() =>
          setFolderModalState({
            isOpen: false,
            editingFolder: null,
            initialParentFolderId: null,
            initialParentCanvasId: null
          })
        }
        folders={canvasFolders}
        canvases={canvases}
        editingFolder={folderModalState.editingFolder}
        initialParentFolderId={folderModalState.initialParentFolderId}
        initialParentCanvasId={folderModalState.initialParentCanvasId}
        onSave={handleSaveFolder}
      />

      {/* Focus View Create / Edit Modal */}
      <CanvasFocusViewModal
        isOpen={focusModalState.isOpen}
        onClose={() =>
          setFocusModalState({
            isOpen: false,
            targetCanvas: null,
            editingFocusView: null,
            initialSelectedNodeIds: []
          })
        }
        boardName={focusModalState.targetCanvas?.name || activeCanvas?.name || 'Board'}
        nodes={
          focusModalState.targetCanvas?.id === activeCanvas?.id
            ? (nodes as unknown as CanvasNode[])
            : (focusModalState.targetCanvas?.nodes || [])
        }
        editingFocusView={focusModalState.editingFocusView}
        initialSelectedNodeIds={focusModalState.initialSelectedNodeIds}
        onSave={handleSaveFocusView}
        onDelete={
          focusModalState.targetCanvas
            ? (viewId) => handleDeleteFocusViewById(focusModalState.targetCanvas!, viewId)
            : undefined
        }
      />

      {/* Move Board Modal */}
      <CanvasMoveModal
        isOpen={Boolean(moveModalCanvas)}
        onClose={() => setMoveModalCanvas(null)}
        canvas={moveModalCanvas}
        folders={canvasFolders}
        canvases={canvases}
        onMove={handleMoveBoard}
      />

      {/* Edge Edit / Create Modal */}
      <CanvasEdgeEditModal
        mode={edgeModalMode}
        isOpen={isEdgeModalOpen}
        edge={selectedEdge}
        availableNodes={availableConnectableNodes}
        initialSourceId={connectSourceNodeId}
        onClose={() => {
          setIsEdgeModalOpen(false);
          setSelectedEdge(null);
          setConnectSourceNodeId(undefined);
        }}
        onSave={handleSaveEdge}
        onCreate={handleCreateEdge}
        onDelete={handleDeleteEdge}
      />
    </div>
  );
};
