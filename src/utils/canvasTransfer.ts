import type {
  CanvasEdge,
  CanvasFocusView,
  CanvasNode,
  CanvasNodeData,
  FranchiseCanvas,
  FranchiseCanvasExportPayload
} from '../types';

export interface ParsedCanvasImport {
  name: string;
  description?: string;
  folderPath?: string[];
  parentBoardName?: string;
  focusViews?: CanvasFocusView[];
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  viewport?: { x: number; y: number; zoom: number };
}

export interface MergeCanvasStats {
  addedNodes: number;
  mergedBridgeNodes: number;
  addedEdges: number;
  skippedDuplicateEdges: number;
  bridgeTitles: string[];
}

export interface MergeCanvasResult {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  stats: MergeCanvasStats;
}

/**
 * Strip transient UI handlers/flags from a CanvasNode before persistence or export.
 */
function sanitizeCanvasNode(node: CanvasNode): CanvasNode {
  const rawData = (node.data || {}) as Record<string, unknown>;
  const cleanedData: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(rawData)) {
    if (key === 'onInspect' || key === 'onDelete' || typeof value === 'function') {
      continue;
    }
    cleanedData[key] = value;
  }

  return {
    id: String(node.id),
    type: node.type || (cleanedData.type === 'group' ? 'groupNode' : 'mediaNode'),
    position: {
      x: typeof node.position?.x === 'number' && Number.isFinite(node.position.x) ? node.position.x : 0,
      y: typeof node.position?.y === 'number' && Number.isFinite(node.position.y) ? node.position.y : 0
    },
    data: cleanedData as CanvasNodeData,
    ...(typeof node.width === 'number' ? { width: node.width } : {}),
    ...(typeof node.height === 'number' ? { height: node.height } : {}),
    ...(node.style ? { style: { ...node.style } } : {})
  };
}

function sanitizeCanvasEdge(edge: CanvasEdge): CanvasEdge {
  return {
    id: String(edge.id),
    source: String(edge.source),
    target: String(edge.target),
    ...(edge.sourceHandle !== undefined ? { sourceHandle: edge.sourceHandle } : {}),
    ...(edge.targetHandle !== undefined ? { targetHandle: edge.targetHandle } : {}),
    ...(edge.relationType ? { relationType: edge.relationType } : {}),
    ...(edge.label !== undefined ? { label: edge.label } : {}),
    ...(typeof edge.animated === 'boolean' ? { animated: edge.animated } : {}),
    ...(edge.style ? { style: { ...edge.style } } : {})
  };
}

/**
 * Serialize a FranchiseCanvas into a clean, portable JSON export envelope.
 */
export function serializeCanvasForExport(
  canvas: FranchiseCanvas,
  options?: { folderPath?: string[]; parentBoardName?: string }
): FranchiseCanvasExportPayload {
  const folderPath = Array.isArray(options?.folderPath)
    ? options!.folderPath.map((s) => s.trim()).filter((s) => s.length > 0)
    : [];
  const parentBoardName = typeof options?.parentBoardName === 'string'
    ? options.parentBoardName.trim()
    : '';
  const focusViews = Array.isArray(canvas.focusViews) && canvas.focusViews.length > 0
    ? canvas.focusViews.map((v) => ({
        ...v,
        nodeIds: Array.isArray(v.nodeIds) ? [...v.nodeIds] : []
      }))
    : [];

  return {
    schemaVersion: 1,
    app: 'BingeLog',
    exportedAt: new Date().toISOString(),
    canvas: {
      name: canvas.name || 'Franchise Canvas',
      ...(canvas.description ? { description: canvas.description } : {}),
      ...(folderPath.length > 0 ? { folderPath } : {}),
      ...(parentBoardName ? { parentBoardName } : {}),
      ...(focusViews.length > 0 ? { focusViews } : {}),
      nodes: (canvas.nodes || []).map(sanitizeCanvasNode),
      edges: (canvas.edges || []).map(sanitizeCanvasEdge),
      ...(canvas.viewport ? { viewport: { ...canvas.viewport } } : {})
    }
  };
}

/**
 * Build a safe download filename for a canvas export.
 */
export function buildCanvasExportFilename(name: string): string {
  const slug = (name || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${slug || 'franchise'}-canvas.json`;
}

/**
 * Parse and validate either a wrapped FranchiseCanvasExportPayload or a bare `{ name, nodes, edges }` object.
 */
export function parseCanvasImportJson(rawText: string): ParsedCanvasImport {
  if (!rawText || !rawText.trim()) {
    throw new Error('Paste JSON or choose a .json file to import.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Invalid JSON syntax: ${msg}`);
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Canvas JSON must be an object.');
  }

  const root = parsed as Record<string, unknown>;
  const candidate = (
    root.canvas && typeof root.canvas === 'object' && !Array.isArray(root.canvas)
      ? root.canvas
      : root
  ) as Record<string, unknown>;

  if (!Array.isArray(candidate.nodes)) {
    throw new Error('Canvas JSON must include a "nodes" array.');
  }

  const nodes: CanvasNode[] = [];
  const nodeIds = new Set<string>();

  candidate.nodes.forEach((rawNode, index) => {
    if (!rawNode || typeof rawNode !== 'object' || Array.isArray(rawNode)) {
      throw new Error(`Invalid node at index ${index}.`);
    }
    const n = rawNode as Partial<CanvasNode>;
    const data = (n.data && typeof n.data === 'object' ? n.data : {}) as Partial<CanvasNodeData>;
    const id = n.id ? String(n.id) : `imported_node_${index}_${Date.now()}`;
    const resolvedType = n.type || (data.type === 'group' ? 'groupNode' : 'mediaNode');
    const title = typeof data.title === 'string' && data.title.trim()
      ? data.title.trim()
      : typeof data.label === 'string' && data.label.trim()
      ? data.label.trim()
      : 'Untitled';

    const normalized = sanitizeCanvasNode({
      id,
      type: resolvedType,
      position: {
        x: typeof n.position?.x === 'number' && Number.isFinite(n.position.x) ? n.position.x : 0,
        y: typeof n.position?.y === 'number' && Number.isFinite(n.position.y) ? n.position.y : 0
      },
      data: {
        ...data,
        title,
        type: data.type || (resolvedType === 'groupNode' ? 'group' : 'movie')
      } as CanvasNodeData,
      width: n.width,
      height: n.height,
      style: n.style
    });

    if (!nodeIds.has(normalized.id)) {
      nodeIds.add(normalized.id);
      nodes.push(normalized);
    }
  });

  const rawEdges = Array.isArray(candidate.edges) ? candidate.edges : [];
  const edges: CanvasEdge[] = [];
  rawEdges.forEach((rawEdge, index) => {
    if (!rawEdge || typeof rawEdge !== 'object' || Array.isArray(rawEdge)) return;
    const e = rawEdge as Partial<CanvasEdge>;
    if (!e.source || !e.target) return;
    const source = String(e.source);
    const target = String(e.target);
    if (!nodeIds.has(source) || !nodeIds.has(target)) return;

    edges.push(
      sanitizeCanvasEdge({
        id: e.id ? String(e.id) : `imported_edge_${source}_${target}_${index}`,
        source,
        target,
        sourceHandle: e.sourceHandle,
        targetHandle: e.targetHandle,
        relationType: e.relationType || 'sequel',
        label: e.label,
        animated: e.animated,
        style: e.style
      })
    );
  });

  const name =
    typeof candidate.name === 'string' && candidate.name.trim()
      ? candidate.name.trim()
      : 'Imported Franchise';

  const viewport =
    candidate.viewport && typeof candidate.viewport === 'object'
      ? (candidate.viewport as { x: number; y: number; zoom: number })
      : undefined;

  const folderPath = Array.isArray(candidate.folderPath)
    ? candidate.folderPath
        .filter((seg): seg is string => typeof seg === 'string')
        .map((seg) => seg.trim())
        .filter((seg) => seg.length > 0)
    : [];

  const parentBoardName =
    typeof candidate.parentBoardName === 'string' && candidate.parentBoardName.trim()
      ? candidate.parentBoardName.trim()
      : '';

  const nowIso = new Date().toISOString();
  const focusViews: CanvasFocusView[] = Array.isArray(candidate.focusViews)
    ? candidate.focusViews
        .filter((raw): raw is Record<string, unknown> => Boolean(raw && typeof raw === 'object' && !Array.isArray(raw)))
        .map((raw, idx): CanvasFocusView | null => {
          const viewName = typeof raw.name === 'string' ? raw.name.trim() : '';
          if (!viewName) return null;
          const validIds = Array.isArray(raw.nodeIds)
            ? Array.from(new Set(raw.nodeIds.filter((id): id is string => typeof id === 'string' && nodeIds.has(id))))
            : [];
          return {
            id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `focus_imported_${idx}_${Date.now()}`,
            name: viewName,
            ...(typeof raw.description === 'string' && raw.description.trim() ? { description: raw.description.trim() } : {}),
            ...(typeof raw.color === 'string' && raw.color.trim() ? { color: raw.color.trim() } : {}),
            nodeIds: validIds,
            includeDirectCrossovers: Boolean(raw.includeDirectCrossovers),
            createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : nowIso,
            updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : nowIso
          };
        })
        .filter((v): v is CanvasFocusView => Boolean(v))
    : [];

  return {
    name,
    ...(typeof candidate.description === 'string' && candidate.description.trim()
      ? { description: candidate.description.trim() }
      : {}),
    ...(folderPath.length > 0 ? { folderPath } : {}),
    ...(parentBoardName ? { parentBoardName } : {}),
    ...(focusViews.length > 0 ? { focusViews } : {}),
    nodes,
    edges,
    ...(viewport ? { viewport } : {})
  };
}

function normalizeYearValue(year: unknown, releaseDate: unknown): string {
  if (typeof year === 'number' && Number.isFinite(year)) return String(year);
  if (typeof year === 'string' && /^\d{4}/.test(year.trim())) return year.trim().slice(0, 4);
  if (typeof releaseDate === 'string' && /^\d{4}/.test(releaseDate.trim())) return releaseDate.trim().slice(0, 4);
  return '';
}

function resolveTmdbId(data: CanvasNodeData): string | null {
  if (data.tmdbId !== undefined && data.tmdbId !== null && String(data.tmdbId).trim() !== '') {
    return String(data.tmdbId).trim();
  }
  if (
    data.externalId !== undefined &&
    data.externalId !== null &&
    String(data.externalId).trim() !== '' &&
    (!data.source || data.source === 'tmdb')
  ) {
    return String(data.externalId).trim();
  }
  return null;
}

/**
 * Returns ordered canonical identity keys for a media node.
 * TMDB keys are scoped by media type (`movie` vs `tv`) to prevent integer ID collisions.
 */
export function getCanonicalMediaKeys(node: CanvasNode): string[] {
  const data = node.data;
  if (!data || node.type === 'groupNode' || data.type === 'group' || data.type === 'note') {
    return [];
  }

  const mediaType = data.type || 'movie';
  const seasonSuffix =
    mediaType === 'tv' && typeof data.seasonNumber === 'number' && data.seasonNumber > 0
      ? `:s${data.seasonNumber}`
      : '';
  const keys: string[] = [];

  const tmdbId = resolveTmdbId(data);
  if (tmdbId) {
    keys.push(`tmdb:${mediaType}:${tmdbId}${seasonSuffix}`);
  }

  if (typeof data.imdbId === 'string' && data.imdbId.trim()) {
    keys.push(`imdb:${data.imdbId.trim().toLowerCase()}${seasonSuffix}`);
  }

  if (mediaType === 'game') {
    const rawIgdbId = data.igdbId ?? (data.source === 'igdb' ? data.externalId : null);
    if (rawIgdbId !== null && rawIgdbId !== undefined && String(rawIgdbId).trim()) {
      keys.push(`igdb:game:${String(rawIgdbId).trim()}`);
    }
  }

  const normTitle = (data.title || '').trim().toLowerCase();
  if (normTitle) {
    const yearStr = normalizeYearValue(data.year, data.releaseDate);
    keys.push(`title:${mediaType}:${normTitle}:${yearStr}${seasonSuffix}`);
  }

  return keys;
}

function collectUniverseTags(
  node: CanvasNode,
  fallbackUniverseName?: string
): string[] {
  const tags = new Set<string>();
  const data = node.data;
  if (Array.isArray(data?.universes)) {
    for (const u of data.universes) {
      if (typeof u === 'string' && u.trim()) tags.add(u.trim());
    }
  }
  if (typeof data?.collectionName === 'string' && data.collectionName.trim()) {
    tags.add(data.collectionName.trim());
  }
  if (typeof data?.gameFranchiseName === 'string' && data.gameFranchiseName.trim()) {
    tags.add(data.gameFranchiseName.trim());
  }
  if (typeof data?.gameCollectionName === 'string' && data.gameCollectionName.trim()) {
    tags.add(data.gameCollectionName.trim());
  }
  if (tags.size === 0 && fallbackUniverseName && fallbackUniverseName.trim()) {
    tags.add(fallbackUniverseName.trim());
  }
  return Array.from(tags);
}

/**
 * Merge incoming canvas nodes and edges into an existing canvas graph.
 * Deduplicates shared media items (via TMDB/IMDb/Title+Year), tags them as crossover bridges,
 * and remaps incoming edges onto the reused nodes without creating duplicate connections.
 */
export function mergeCanvasGraphs(
  existingNodes: CanvasNode[],
  existingEdges: CanvasEdge[],
  incoming: Pick<ParsedCanvasImport, 'name' | 'nodes' | 'edges'>,
  existingBoardName?: string
): MergeCanvasResult {
  const resultNodes = existingNodes.map(sanitizeCanvasNode);
  const resultEdges = existingEdges.map(sanitizeCanvasEdge);

  const usedNodeIds = new Set<string>(resultNodes.map((n) => n.id));
  const keyToIndex = new Map<string, number>();

  resultNodes.forEach((node, idx) => {
    for (const key of getCanonicalMediaKeys(node)) {
      if (!keyToIndex.has(key)) {
        keyToIndex.set(key, idx);
      }
    }
  });

  const idRemap = new Map<string, string>();
  const bridgeTitles: string[] = [];
  const seenBridgeIds = new Set<string>();
  let addedNodes = 0;

  for (const rawIncoming of incoming.nodes) {
    const incomingNode = sanitizeCanvasNode(rawIncoming);
    const keys = getCanonicalMediaKeys(incomingNode);

    let matchedIdx: number | undefined;
    for (const key of keys) {
      const idx = keyToIndex.get(key);
      if (idx !== undefined) {
        matchedIdx = idx;
        break;
      }
    }

    if (matchedIdx !== undefined) {
      const existingNode = resultNodes[matchedIdx];
      idRemap.set(incomingNode.id, existingNode.id);

      const mergedUniverses = Array.from(
        new Set([
          ...collectUniverseTags(existingNode, existingBoardName),
          ...collectUniverseTags(incomingNode, incoming.name)
        ])
      );

      const existingData = existingNode.data;
      const incomingData = incomingNode.data;

      const mergedNode: CanvasNode = {
        ...existingNode,
        data: {
          ...existingData,
          tmdbId: existingData.tmdbId ?? incomingData.tmdbId ?? resolveTmdbId(incomingData),
          imdbId: existingData.imdbId ?? incomingData.imdbId ?? null,
          posterUrl: existingData.posterUrl || incomingData.posterUrl || null,
          backdropUrl: existingData.backdropUrl || incomingData.backdropUrl || null,
          releaseDate: existingData.releaseDate || incomingData.releaseDate,
          overview: existingData.overview || incomingData.overview,
          communityRating: existingData.communityRating ?? incomingData.communityRating ?? null,
          collectionId: existingData.collectionId ?? incomingData.collectionId,
          collectionName: existingData.collectionName ?? incomingData.collectionName ?? null,
          seasonNumber: existingData.seasonNumber ?? incomingData.seasonNumber ?? null,
          seasonName: existingData.seasonName ?? incomingData.seasonName ?? null,
          seriesTitle: existingData.seriesTitle ?? incomingData.seriesTitle ?? null,
          seasons: existingData.seasons ?? incomingData.seasons,
          universes: mergedUniverses,
          isCrossover: true
        }
      };

      resultNodes[matchedIdx] = mergedNode;
      for (const key of getCanonicalMediaKeys(mergedNode)) {
        keyToIndex.set(key, matchedIdx);
      }

      if (!seenBridgeIds.has(existingNode.id)) {
        seenBridgeIds.add(existingNode.id);
        bridgeTitles.push(existingData.title || incomingData.title);
      }
      continue;
    }

    // No match: allocate unique node ID and append
    let targetId = incomingNode.id;
    let suffix = 1;
    while (usedNodeIds.has(targetId)) {
      targetId = `${incomingNode.id}_${suffix++}`;
    }
    usedNodeIds.add(targetId);
    idRemap.set(incomingNode.id, targetId);

    const isMedia = incomingNode.type !== 'groupNode' && incomingNode.data.type !== 'group' && incomingNode.data.type !== 'note';
    const universes = isMedia ? collectUniverseTags(incomingNode, incoming.name) : undefined;

    const addedNode: CanvasNode = {
      ...incomingNode,
      id: targetId,
      data: {
        ...incomingNode.data,
        ...(universes && universes.length > 0 ? { universes } : {}),
        ...(universes && universes.length > 1 ? { isCrossover: true } : {})
      }
    };

    const newIndex = resultNodes.length;
    resultNodes.push(addedNode);
    addedNodes++;

    for (const key of getCanonicalMediaKeys(addedNode)) {
      if (!keyToIndex.has(key)) {
        keyToIndex.set(key, newIndex);
      }
    }
  }

  const usedEdgeIds = new Set<string>(resultEdges.map((e) => e.id));
  const edgeSignatures = new Set<string>(
    resultEdges.map((e) => `${e.source}->${e.target}:${e.relationType || 'sequel'}`)
  );

  let addedEdges = 0;
  let skippedDuplicateEdges = 0;

  for (const rawEdge of incoming.edges) {
    const edge = sanitizeCanvasEdge(rawEdge);
    const mappedSource = idRemap.get(edge.source) || edge.source;
    const mappedTarget = idRemap.get(edge.target) || edge.target;

    if (mappedSource === mappedTarget) continue;
    if (!usedNodeIds.has(mappedSource) || !usedNodeIds.has(mappedTarget)) continue;

    const relation = edge.relationType || 'sequel';
    const sig = `${mappedSource}->${mappedTarget}:${relation}`;
    if (edgeSignatures.has(sig)) {
      skippedDuplicateEdges++;
      continue;
    }
    edgeSignatures.add(sig);

    let edgeId = edge.id;
    let edgeSuffix = 1;
    while (usedEdgeIds.has(edgeId)) {
      edgeId = `${edge.id}_${edgeSuffix++}`;
    }
    usedEdgeIds.add(edgeId);

    resultEdges.push({
      ...edge,
      id: edgeId,
      source: mappedSource,
      target: mappedTarget
    });
    addedEdges++;
  }

  return {
    nodes: resultNodes,
    edges: resultEdges,
    stats: {
      addedNodes,
      mergedBridgeNodes: seenBridgeIds.size,
      addedEdges,
      skippedDuplicateEdges,
      bridgeTitles
    }
  };
}

/**
 * Merge multiple incoming canvas graphs sequentially into an existing canvas graph,
 * deduplicating crossover bridge nodes shared both with the existing board and between incoming boards.
 */
export function mergeMultipleCanvasGraphs(
  existingNodes: CanvasNode[],
  existingEdges: CanvasEdge[],
  incomingList: Array<Pick<ParsedCanvasImport, 'name' | 'nodes' | 'edges'>>,
  existingBoardName?: string
): MergeCanvasResult {
  let accNodes = existingNodes.map(sanitizeCanvasNode);
  let accEdges = existingEdges.map(sanitizeCanvasEdge);

  let totalAddedNodes = 0;
  let totalAddedEdges = 0;
  let totalSkippedDuplicateEdges = 0;
  const bridgeTitles: string[] = [];
  const seenBridgeTitles = new Set<string>();

  for (const incoming of incomingList) {
    const step = mergeCanvasGraphs(accNodes, accEdges, incoming, existingBoardName);
    accNodes = step.nodes;
    accEdges = step.edges;
    totalAddedNodes += step.stats.addedNodes;
    totalAddedEdges += step.stats.addedEdges;
    totalSkippedDuplicateEdges += step.stats.skippedDuplicateEdges;
    for (const title of step.stats.bridgeTitles) {
      const normalized = title.trim().toLowerCase();
      if (!seenBridgeTitles.has(normalized)) {
        seenBridgeTitles.add(normalized);
        bridgeTitles.push(title);
      }
    }
  }

  return {
    nodes: accNodes,
    edges: accEdges,
    stats: {
      addedNodes: totalAddedNodes,
      mergedBridgeNodes: bridgeTitles.length,
      addedEdges: totalAddedEdges,
      skippedDuplicateEdges: totalSkippedDuplicateEdges,
      bridgeTitles
    }
  };
}
