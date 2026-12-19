import type {
  CanvasEdge,
  CanvasFocusView,
  CanvasFolder,
  CanvasNode,
  CanvasNodeData,
  CanvasOrganizationAssignment,
  CanvasOrganizationFolderSpec,
  CanvasOrganizationPayload,
  FranchiseCanvas
} from '../types';
import { getCanonicalMediaKeys } from './canvasTransfer';

export type HierarchyEntityKind = 'folder' | 'canvas';

export interface CanvasBoardTreeNode {
  canvas: FranchiseCanvas;
  children: CanvasBoardTreeNode[];
  folders: CanvasFolderTreeNode[];
  totalDescendantBoards: number;
}

export interface CanvasFolderTreeNode {
  folder: CanvasFolder;
  subfolders: CanvasFolderTreeNode[];
  boards: CanvasBoardTreeNode[];
  totalBoards: number;
}

export interface CanvasTree {
  folders: CanvasFolderTreeNode[];
  rootBoards: CanvasBoardTreeNode[];
}

export interface CanvasBreadcrumbItem {
  kind: HierarchyEntityKind;
  id: string;
  name: string;
  color?: string;
}

export interface CrossBoardBridgeRef {
  canvasId: string;
  canvasName: string;
  nodeId: string;
}

export interface LinkedBoardSummary {
  canvasId: string;
  canvasName: string;
  locationLabel: string;
}

export interface BridgedBoardSummary extends LinkedBoardSummary {
  sharedCount: number;
  sharedTitles: string[];
}

export interface PlannedCanvasOrganization {
  nextFolders: CanvasFolder[];
  updatedCanvases: FranchiseCanvas[];
  createdFoldersCount: number;
  movedBoardsCount: number;
  skippedBoardsCount: number;
}

export interface FocusedGraphResult {
  visibleNodes: CanvasNode[];
  visibleEdges: CanvasEdge[];
  primaryNodeIds: Set<string>;
  neighborNodeIds: Set<string>;
}

const compareByName = (a: string, b: string): number =>
  (a || '').localeCompare(b || '', undefined, { sensitivity: 'base', numeric: true });

function normalizePathSegments(path: unknown): string[] {
  if (!Array.isArray(path)) return [];
  return path
    .filter((seg): seg is string => typeof seg === 'string')
    .map((seg) => seg.trim())
    .filter((seg) => seg.length > 0);
}

function getParentRef(
  kind: HierarchyEntityKind,
  id: string,
  folderById: Map<string, CanvasFolder>,
  canvasById: Map<string, FranchiseCanvas>
): { kind: HierarchyEntityKind; id: string } | null {
  if (kind === 'folder') {
    const folder = folderById.get(id);
    if (!folder) return null;
    if (folder.parentCanvasId && canvasById.has(folder.parentCanvasId)) {
      return { kind: 'canvas', id: folder.parentCanvasId };
    }
    if (folder.parentFolderId && folderById.has(folder.parentFolderId)) {
      return { kind: 'folder', id: folder.parentFolderId };
    }
    return null;
  }

  const canvas = canvasById.get(id);
  if (!canvas) return null;
  if (canvas.parentCanvasId && canvasById.has(canvas.parentCanvasId)) {
    return { kind: 'canvas', id: canvas.parentCanvasId };
  }
  if (canvas.folderId && folderById.has(canvas.folderId)) {
    return { kind: 'folder', id: canvas.folderId };
  }
  return null;
}

/**
 * Unified mixed-entity cycle guard.
 * Returns true if `(candidateKind, candidateId)` is the target entity itself or descends from it
 * across any combination of nested folders and boards.
 */
export function isDescendantEntity(
  folders: CanvasFolder[],
  canvases: FranchiseCanvas[],
  candidateKind: HierarchyEntityKind,
  candidateId: string | null | undefined,
  targetKind: HierarchyEntityKind,
  targetId: string
): boolean {
  if (!candidateId) return false;
  if (candidateKind === targetKind && candidateId === targetId) return true;

  const folderById = new Map(folders.map((f) => [f.id, f]));
  const canvasById = new Map(canvases.map((c) => [c.id, c]));
  const visited = new Set<string>();
  let current: { kind: HierarchyEntityKind; id: string } | null = {
    kind: candidateKind,
    id: candidateId
  };

  while (current) {
    if (current.kind === targetKind && current.id === targetId) return true;
    const key = `${current.kind}:${current.id}`;
    if (visited.has(key)) return true;
    visited.add(key);
    current = getParentRef(current.kind, current.id, folderById, canvasById);
  }

  return false;
}

/**
 * Returns true if `candidateParentId` is `folderId` itself or a descendant of `folderId`.
 * Pass `canvases` to also guard against mixed folder <-> board cycles.
 */
export function isDescendantFolder(
  folders: CanvasFolder[],
  candidateParentId: string | null | undefined,
  folderId: string,
  canvases: FranchiseCanvas[] = []
): boolean {
  return isDescendantEntity(folders, canvases, 'folder', candidateParentId, 'folder', folderId);
}

/**
 * Returns true if `candidateParentId` is `canvasId` itself or a descendant of `canvasId`.
 * Pass `folders` to also guard against mixed board <-> folder cycles.
 */
export function isDescendantCanvas(
  canvases: FranchiseCanvas[],
  candidateParentId: string | null | undefined,
  canvasId: string,
  folders: CanvasFolder[] = []
): boolean {
  return isDescendantEntity(folders, canvases, 'canvas', candidateParentId, 'canvas', canvasId);
}

function wouldEntityHaveCycle(
  kind: HierarchyEntityKind,
  id: string,
  folderById: Map<string, CanvasFolder>,
  canvasById: Map<string, FranchiseCanvas>
): boolean {
  const visited = new Set<string>([`${kind}:${id}`]);
  let current = getParentRef(kind, id, folderById, canvasById);
  while (current) {
    const key = `${current.kind}:${current.id}`;
    if (visited.has(key)) return true;
    visited.add(key);
    current = getParentRef(current.kind, current.id, folderById, canvasById);
  }
  return false;
}

/**
 * Builds a cycle-safe, alphabetically ordered hybrid tree of nested folders and boards/sub-boards.
 * Supports folders inside folders, boards inside folders, sub-boards inside boards, AND folders inside boards.
 * Orphaned or cyclic parents fall back gracefully to the root level so no item becomes unreachable.
 */
export function buildCanvasTree(
  folders: CanvasFolder[],
  canvases: FranchiseCanvas[]
): CanvasTree {
  const folderById = new Map(folders.map((f) => [f.id, f]));
  const canvasById = new Map(canvases.map((c) => [c.id, c]));

  const subfoldersByParentFolder = new Map<string | null, CanvasFolder[]>();
  const foldersByParentCanvas = new Map<string, CanvasFolder[]>();

  for (const folder of folders) {
    const isCyclic = wouldEntityHaveCycle('folder', folder.id, folderById, canvasById);
    if (!isCyclic && folder.parentCanvasId && canvasById.has(folder.parentCanvasId)) {
      const list = foldersByParentCanvas.get(folder.parentCanvasId) || [];
      list.push(folder);
      foldersByParentCanvas.set(folder.parentCanvasId, list);
    } else if (
      !isCyclic &&
      folder.parentFolderId &&
      folder.parentFolderId !== folder.id &&
      folderById.has(folder.parentFolderId)
    ) {
      const list = subfoldersByParentFolder.get(folder.parentFolderId) || [];
      list.push(folder);
      subfoldersByParentFolder.set(folder.parentFolderId, list);
    } else {
      const list = subfoldersByParentFolder.get(null) || [];
      list.push(folder);
      subfoldersByParentFolder.set(null, list);
    }
  }

  const childCanvasesByParentCanvas = new Map<string, FranchiseCanvas[]>();
  const topCanvasesByFolder = new Map<string | null, FranchiseCanvas[]>();

  for (const canvas of canvases) {
    const isCyclic = wouldEntityHaveCycle('canvas', canvas.id, folderById, canvasById);
    if (
      !isCyclic &&
      canvas.parentCanvasId &&
      canvas.parentCanvasId !== canvas.id &&
      canvasById.has(canvas.parentCanvasId)
    ) {
      const list = childCanvasesByParentCanvas.get(canvas.parentCanvasId) || [];
      list.push(canvas);
      childCanvasesByParentCanvas.set(canvas.parentCanvasId, list);
    } else if (!isCyclic && canvas.folderId && folderById.has(canvas.folderId)) {
      const list = topCanvasesByFolder.get(canvas.folderId) || [];
      list.push(canvas);
      topCanvasesByFolder.set(canvas.folderId, list);
    } else {
      const list = topCanvasesByFolder.get(null) || [];
      list.push(canvas);
      topCanvasesByFolder.set(null, list);
    }
  }

  const buildBoardNode = (
    canvas: FranchiseCanvas,
    visitedKeys: Set<string>
  ): CanvasBoardTreeNode => {
    const nextGuard = new Set(visitedKeys);
    nextGuard.add(`canvas:${canvas.id}`);

    const childBoards = (childCanvasesByParentCanvas.get(canvas.id) || [])
      .filter((child) => !nextGuard.has(`canvas:${child.id}`))
      .sort((a, b) => compareByName(a.name, b.name))
      .map((child) => buildBoardNode(child, nextGuard));

    const childFolders = (foldersByParentCanvas.get(canvas.id) || [])
      .filter((folder) => !nextGuard.has(`folder:${folder.id}`))
      .sort((a, b) => compareByName(a.name, b.name))
      .map((folder) => buildFolderNode(folder, nextGuard));

    const directBoardCount = childBoards.reduce(
      (sum, child) => sum + 1 + child.totalDescendantBoards,
      0
    );
    const folderBoardCount = childFolders.reduce((sum, f) => sum + f.totalBoards, 0);

    return {
      canvas,
      children: childBoards,
      folders: childFolders,
      totalDescendantBoards: directBoardCount + folderBoardCount
    };
  };

  const buildFolderNode = (
    folder: CanvasFolder,
    visitedKeys: Set<string>
  ): CanvasFolderTreeNode => {
    const nextGuard = new Set(visitedKeys);
    nextGuard.add(`folder:${folder.id}`);

    const subfolders = (subfoldersByParentFolder.get(folder.id) || [])
      .filter((sub) => !nextGuard.has(`folder:${sub.id}`))
      .sort((a, b) => compareByName(a.name, b.name))
      .map((sub) => buildFolderNode(sub, nextGuard));

    const boards = (topCanvasesByFolder.get(folder.id) || [])
      .filter((c) => !nextGuard.has(`canvas:${c.id}`))
      .sort((a, b) => compareByName(a.name, b.name))
      .map((c) => buildBoardNode(c, nextGuard));

    const ownBoardsCount = boards.reduce((sum, b) => sum + 1 + b.totalDescendantBoards, 0);
    const subfolderBoardsCount = subfolders.reduce((sum, sf) => sum + sf.totalBoards, 0);

    return {
      folder,
      subfolders,
      boards,
      totalBoards: ownBoardsCount + subfolderBoardsCount
    };
  };

  const rootFolders = (subfoldersByParentFolder.get(null) || [])
    .sort((a, b) => compareByName(a.name, b.name))
    .map((f) => buildFolderNode(f, new Set([`folder:${f.id}`])));

  const rootBoards = (topCanvasesByFolder.get(null) || [])
    .sort((a, b) => compareByName(a.name, b.name))
    .map((c) => buildBoardNode(c, new Set([`canvas:${c.id}`])));

  return { folders: rootFolders, rootBoards };
}

/**
 * Returns the ordered array of folder names from the top-most contiguous folder down to `folderId`.
 * Stops at any board boundary (use `getFolderHierarchyLocation` when the owning board name is also needed).
 */
export function getFolderPathNames(
  folderId: string | null | undefined,
  folders: CanvasFolder[]
): string[] {
  if (!folderId) return [];
  const byId = new Map(folders.map((f) => [f.id, f]));
  const names: string[] = [];
  const visited = new Set<string>();
  let current: string | null | undefined = folderId;

  while (current && !visited.has(current)) {
    visited.add(current);
    const folder = byId.get(current);
    if (!folder) break;
    names.unshift(folder.name);
    if (folder.parentCanvasId) break;
    current = folder.parentFolderId ?? null;
  }

  return names;
}

/**
 * Resolves a folder's contiguous folder path plus optional owning parent board name.
 */
export function getFolderHierarchyLocation(
  folderId: string | null | undefined,
  folders: CanvasFolder[],
  canvases: FranchiseCanvas[]
): { parentBoardName?: string; folderPath: string[] } {
  if (!folderId) return { folderPath: [] };
  const folderById = new Map(folders.map((f) => [f.id, f]));
  const canvasById = new Map(canvases.map((c) => [c.id, c]));
  const names: string[] = [];
  const visited = new Set<string>();
  let current: string | null | undefined = folderId;
  let parentBoardName: string | undefined;

  while (current && !visited.has(current)) {
    visited.add(current);
    const folder = folderById.get(current);
    if (!folder) break;
    names.unshift(folder.name);
    if (folder.parentCanvasId) {
      const owner = canvasById.get(folder.parentCanvasId);
      if (owner) parentBoardName = owner.name;
      break;
    }
    current = folder.parentFolderId ?? null;
  }

  return {
    ...(parentBoardName ? { parentBoardName } : {}),
    folderPath: names
  };
}

/**
 * Returns the full mixed breadcrumb trail walking across folders and parent boards up to root.
 */
export function getCanvasBreadcrumb(
  canvasId: string,
  folders: CanvasFolder[],
  canvases: FranchiseCanvas[]
): CanvasBreadcrumbItem[] {
  const canvasById = new Map(canvases.map((c) => [c.id, c]));
  const folderById = new Map(folders.map((f) => [f.id, f]));
  const target = canvasById.get(canvasId);
  if (!target) return [];

  const trail: CanvasBreadcrumbItem[] = [];
  const visited = new Set<string>();
  let current: { kind: HierarchyEntityKind; id: string } | null = {
    kind: 'canvas',
    id: target.id
  };

  while (current) {
    const key = `${current.kind}:${current.id}`;
    if (visited.has(key)) break;
    visited.add(key);

    if (current.kind === 'canvas') {
      const c = canvasById.get(current.id);
      if (!c) break;
      trail.unshift({ kind: 'canvas', id: c.id, name: c.name });
    } else {
      const f = folderById.get(current.id);
      if (!f) break;
      trail.unshift({
        kind: 'folder',
        id: f.id,
        name: f.name,
        ...(f.color ? { color: f.color } : {})
      });
    }

    current = getParentRef(current.kind, current.id, folderById, canvasById);
  }

  return trail;
}

/**
 * Computes optional export metadata hints (`folderPath`, `parentBoardName`) for a board.
 */
export function getCanvasExportHierarchyHints(
  canvas: FranchiseCanvas,
  folders: CanvasFolder[],
  canvases: FranchiseCanvas[]
): { folderPath?: string[]; parentBoardName?: string } {
  const canvasById = new Map(canvases.map((c) => [c.id, c]));
  if (canvas.parentCanvasId) {
    const parent = canvasById.get(canvas.parentCanvasId);
    if (parent && parent.id !== canvas.id) {
      return { parentBoardName: parent.name };
    }
  }
  if (canvas.folderId) {
    const loc = getFolderHierarchyLocation(canvas.folderId, folders, canvases);
    if (loc.folderPath.length > 0) {
      return {
        folderPath: loc.folderPath,
        ...(loc.parentBoardName ? { parentBoardName: loc.parentBoardName } : {})
      };
    }
  }
  return {};
}

/**
 * Returns a compact human-readable location label for a board (excluding the board itself).
 */
export function getCanvasLocationLabel(
  canvas: FranchiseCanvas,
  folders: CanvasFolder[],
  canvases: FranchiseCanvas[]
): string {
  const trail = getCanvasBreadcrumb(canvas.id, folders, canvases);
  const ancestors = trail.slice(0, -1).map((item) => item.name);
  return ancestors.length > 0 ? ancestors.join(' / ') : 'Top Level';
}

/**
 * Flattens folders (including folders nested inside boards) into indented tree order for `<SelectField>`.
 */
export function flattenFoldersForSelect(
  folders: CanvasFolder[],
  excludeFolderId?: string,
  canvases: FranchiseCanvas[] = []
): Array<{ folder: CanvasFolder; depth: number; label: string }> {
  const tree = buildCanvasTree(folders, canvases);
  const result: Array<{ folder: CanvasFolder; depth: number; label: string }> = [];

  const visitFolder = (node: CanvasFolderTreeNode, depth: number, pathPrefix: string[]) => {
    if (excludeFolderId && node.folder.id === excludeFolderId) return;
    const indent = depth > 0 ? `${'\u00A0\u00A0'.repeat(depth)}└ ` : '';
    const suffix = pathPrefix.length > 0 ? ` — ${pathPrefix.join(' / ')}` : '';
    result.push({
      folder: node.folder,
      depth,
      label: `${indent}${node.folder.name}${suffix}`
    });
    for (const sub of node.subfolders) {
      visitFolder(sub, depth + 1, [...pathPrefix, node.folder.name]);
    }
    for (const board of node.boards) {
      visitBoard(board, depth + 1, [...pathPrefix, node.folder.name]);
    }
  };

  const visitBoard = (node: CanvasBoardTreeNode, depth: number, pathPrefix: string[]) => {
    for (const f of node.folders) {
      visitFolder(f, depth, [...pathPrefix, node.canvas.name]);
    }
    for (const child of node.children) {
      visitBoard(child, depth, [...pathPrefix, node.canvas.name]);
    }
  };

  for (const rootFolder of tree.folders) {
    visitFolder(rootFolder, 0, []);
  }
  for (const rootBoard of tree.rootBoards) {
    visitBoard(rootBoard, 0, []);
  }

  return result;
}

/**
 * Flattens boards into indented tree order for `<SelectField>` dropdowns.
 */
export function flattenTreeForSelect(
  folders: CanvasFolder[],
  canvases: FranchiseCanvas[]
): Array<{ canvas: FranchiseCanvas; depth: number; label: string }> {
  const tree = buildCanvasTree(folders, canvases);
  const result: Array<{ canvas: FranchiseCanvas; depth: number; label: string }> = [];

  const visitBoard = (node: CanvasBoardTreeNode, depth: number, ancestorNames: string[]) => {
    const indent = depth > 0 ? `${'\u00A0\u00A0'.repeat(depth)}└ ` : '';
    const suffix = ancestorNames.length > 0 ? ` — ${ancestorNames.join(' / ')}` : '';
    result.push({
      canvas: node.canvas,
      depth,
      label: `${indent}${node.canvas.name}${suffix}`
    });
    const nextAncestors = [...ancestorNames, node.canvas.name];
    for (const child of node.children) {
      visitBoard(child, depth + 1, nextAncestors);
    }
    for (const subFolder of node.folders) {
      visitFolder(subFolder, depth + 1, nextAncestors);
    }
  };

  const visitFolder = (node: CanvasFolderTreeNode, depth: number, ancestorNames: string[]) => {
    const nextAncestors = [...ancestorNames, node.folder.name];
    for (const board of node.boards) {
      visitBoard(board, depth, nextAncestors);
    }
    for (const sub of node.subfolders) {
      visitFolder(sub, depth + 1, nextAncestors);
    }
  };

  for (const rootBoard of tree.rootBoards) {
    visitBoard(rootBoard, 0, []);
  }
  for (const rootFolder of tree.folders) {
    visitFolder(rootFolder, 0, []);
  }

  return result;
}

/**
 * Builds an index mapping each canonical media key (e.g. `tmdb:movie:533535`)
 * to all boards containing a node with that key.
 */
export function buildCrossBoardBridgeIndex(
  canvases: FranchiseCanvas[]
): Map<string, CrossBoardBridgeRef[]> {
  const index = new Map<string, CrossBoardBridgeRef[]>();

  for (const canvas of canvases) {
    const seenKeysForBoard = new Set<string>();
    for (const node of canvas.nodes || []) {
      const keys = getCanonicalMediaKeys(node);
      for (const key of keys) {
        if (seenKeysForBoard.has(key)) continue;
        seenKeysForBoard.add(key);
        const list = index.get(key) || [];
        list.push({
          canvasId: canvas.id,
          canvasName: canvas.name,
          nodeId: node.id
        });
        index.set(key, list);
      }
    }
  }

  return index;
}

/**
 * Returns other boards (excluding `activeCanvasId`) that contain the same canonical media item as `nodeData`.
 */
export function getLinkedBoardsForNodeData(
  nodeData: CanvasNodeData,
  activeCanvasId: string,
  bridgeIndex: Map<string, CrossBoardBridgeRef[]>,
  folders: CanvasFolder[],
  canvases: FranchiseCanvas[]
): LinkedBoardSummary[] {
  if (!nodeData || nodeData.type === 'group' || nodeData.type === 'note') return [];
  const keys = getCanonicalMediaKeys({
    id: '__lookup__',
    type: 'mediaNode',
    position: { x: 0, y: 0 },
    data: nodeData
  });
  if (keys.length === 0) return [];

  const canvasById = new Map(canvases.map((c) => [c.id, c]));
  const seenCanvasIds = new Set<string>([activeCanvasId]);
  const linked: LinkedBoardSummary[] = [];

  for (const key of keys) {
    const refs = bridgeIndex.get(key);
    if (!refs) continue;
    for (const ref of refs) {
      if (seenCanvasIds.has(ref.canvasId)) continue;
      seenCanvasIds.add(ref.canvasId);
      const board = canvasById.get(ref.canvasId);
      linked.push({
        canvasId: ref.canvasId,
        canvasName: board?.name || ref.canvasName,
        locationLabel: board ? getCanvasLocationLabel(board, folders, canvases) : 'Top Level'
      });
    }
  }

  return linked.sort((a, b) => compareByName(a.canvasName, b.canvasName));
}

/**
 * Returns all other boards that share at least one canonical media item with `activeCanvasId`.
 */
export function getBridgedBoardsForCanvas(
  activeCanvasId: string,
  canvases: FranchiseCanvas[],
  bridgeIndex: Map<string, CrossBoardBridgeRef[]>,
  folders: CanvasFolder[]
): BridgedBoardSummary[] {
  const canvasById = new Map(canvases.map((c) => [c.id, c]));
  const activeCanvas = canvasById.get(activeCanvasId);
  if (!activeCanvas) return [];

  const sharedByBoard = new Map<string, Set<string>>();

  for (const node of activeCanvas.nodes || []) {
    const keys = getCanonicalMediaKeys(node);
    if (keys.length === 0) continue;
    const title = (node.data?.title || 'Untitled').trim();
    const matchedBoardsForNode = new Set<string>();

    for (const key of keys) {
      const refs = bridgeIndex.get(key);
      if (!refs) continue;
      for (const ref of refs) {
        if (ref.canvasId === activeCanvasId || matchedBoardsForNode.has(ref.canvasId)) continue;
        matchedBoardsForNode.add(ref.canvasId);
        let titles = sharedByBoard.get(ref.canvasId);
        if (!titles) {
          titles = new Set<string>();
          sharedByBoard.set(ref.canvasId, titles);
        }
        titles.add(title);
      }
    }
  }

  const summaries: BridgedBoardSummary[] = [];
  for (const [canvasId, titlesSet] of sharedByBoard.entries()) {
    const board = canvasById.get(canvasId);
    if (!board) continue;
    const sharedTitles = Array.from(titlesSet).sort((a, b) => compareByName(a, b));
    summaries.push({
      canvasId: board.id,
      canvasName: board.name,
      locationLabel: getCanvasLocationLabel(board, folders, canvases),
      sharedCount: sharedTitles.length,
      sharedTitles
    });
  }

  return summaries.sort((a, b) => {
    const diff = b.sharedCount - a.sharedCount;
    if (diff !== 0) return diff;
    return compareByName(a.canvasName, b.canvasName);
  });
}

/**
 * Returns all focus views on a board that contain `nodeId`.
 */
export function getFocusViewsForNode(
  nodeId: string,
  focusViews?: CanvasFocusView[]
): CanvasFocusView[] {
  if (!nodeId || !Array.isArray(focusViews) || focusViews.length === 0) return [];
  return focusViews.filter((view) => Array.isArray(view.nodeIds) && view.nodeIds.includes(nodeId));
}

/**
 * Computes the visible subgraph for an active Focus View without mutating or duplicating nodes.
 * Optionally includes direct 1-hop connected crossover neighbors tagged as context nodes.
 */
export function computeFocusedGraph(
  nodes: CanvasNode[],
  edges: CanvasEdge[],
  focusView: CanvasFocusView,
  includeNeighborsOverride?: boolean
): FocusedGraphResult {
  const existingIds = new Set(nodes.map((n) => n.id));
  const primaryNodeIds = new Set<string>(
    (focusView.nodeIds || []).filter((id) => existingIds.has(id))
  );
  const includeNeighbors = includeNeighborsOverride ?? Boolean(focusView.includeDirectCrossovers);
  const neighborNodeIds = new Set<string>();

  if (includeNeighbors && primaryNodeIds.size > 0) {
    for (const edge of edges) {
      const hasSource = primaryNodeIds.has(edge.source);
      const hasTarget = primaryNodeIds.has(edge.target);
      if (hasSource && !hasTarget && existingIds.has(edge.target)) {
        neighborNodeIds.add(edge.target);
      } else if (hasTarget && !hasSource && existingIds.has(edge.source)) {
        neighborNodeIds.add(edge.source);
      }
    }
  }

  const visibleIds = new Set<string>([...primaryNodeIds, ...neighborNodeIds]);
  const visibleNodes = nodes.filter((n) => visibleIds.has(n.id));
  const visibleEdges = edges.filter((e) => visibleIds.has(e.source) && visibleIds.has(e.target));

  return {
    visibleNodes,
    visibleEdges,
    primaryNodeIds,
    neighborNodeIds
  };
}

/**
 * Serializes the current folder tree (including folders inside boards) and board placements
 * into a portable organization layout JSON.
 */
export function serializeCanvasOrganization(
  folders: CanvasFolder[],
  canvases: FranchiseCanvas[]
): CanvasOrganizationPayload {
  const folderSpecs: CanvasOrganizationFolderSpec[] = folders
    .map((folder): CanvasOrganizationFolderSpec | null => {
      const loc = getFolderHierarchyLocation(folder.id, folders, canvases);
      if (loc.folderPath.length === 0) return null;
      return {
        path: loc.folderPath,
        ...(loc.parentBoardName ? { parentBoardName: loc.parentBoardName } : {}),
        ...(folder.color ? { color: folder.color } : {})
      };
    })
    .filter((spec): spec is CanvasOrganizationFolderSpec => Boolean(spec))
    .sort((a, b) => {
      if (a.path.length !== b.path.length) return a.path.length - b.path.length;
      const pDiff = compareByName(a.parentBoardName || '', b.parentBoardName || '');
      if (pDiff !== 0) return pDiff;
      return compareByName(a.path.join('/'), b.path.join('/'));
    });

  const canvasById = new Map(canvases.map((c) => [c.id, c]));
  const assignments: CanvasOrganizationAssignment[] = canvases
    .map((canvas): CanvasOrganizationAssignment | null => {
      if (canvas.parentCanvasId) {
        const parent = canvasById.get(canvas.parentCanvasId);
        if (parent && parent.id !== canvas.id) {
          return {
            boardName: canvas.name,
            parentBoardName: parent.name
          };
        }
      }
      if (canvas.folderId) {
        const loc = getFolderHierarchyLocation(canvas.folderId, folders, canvases);
        if (loc.folderPath.length > 0) {
          return {
            boardName: canvas.name,
            ...(loc.parentBoardName ? { parentBoardName: loc.parentBoardName } : {}),
            folderPath: loc.folderPath
          };
        }
      }
      return null;
    })
    .filter((item): item is CanvasOrganizationAssignment => Boolean(item))
    .sort((a, b) => compareByName(a.boardName, b.boardName));

  return {
    schemaVersion: 1,
    app: 'BingeLog',
    type: 'canvas_organization',
    exportedAt: new Date().toISOString(),
    folders: folderSpecs,
    assignments
  };
}

/**
 * Lightweight detector so JSON import flows can recognize organization layout files.
 */
export function isCanvasOrganizationJson(rawText: string): boolean {
  if (!rawText || !rawText.trim()) return false;
  try {
    const parsed = JSON.parse(rawText);
    return Boolean(
      parsed &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed) &&
      (parsed as Record<string, unknown>).type === 'canvas_organization'
    );
  } catch {
    return false;
  }
}

/**
 * Parses and validates a `canvas_organization` JSON payload.
 */
export function parseCanvasOrganizationJson(rawText: string): CanvasOrganizationPayload {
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
    throw new Error('Organization JSON must be an object.');
  }

  const root = parsed as Record<string, unknown>;
  if (root.type !== 'canvas_organization') {
    throw new Error('Organization JSON must have "type": "canvas_organization".');
  }
  if (!Array.isArray(root.assignments)) {
    throw new Error('Organization JSON must include an "assignments" array.');
  }

  const folders: CanvasOrganizationFolderSpec[] = [];
  if (Array.isArray(root.folders)) {
    for (const rawFolder of root.folders) {
      if (!rawFolder || typeof rawFolder !== 'object' || Array.isArray(rawFolder)) continue;
      const rf = rawFolder as Record<string, unknown>;
      const path = normalizePathSegments(rf.path);
      if (path.length === 0) continue;
      const parentBoardName = typeof rf.parentBoardName === 'string' ? rf.parentBoardName.trim() : '';
      folders.push({
        path,
        ...(parentBoardName ? { parentBoardName } : {}),
        ...(typeof rf.color === 'string' && rf.color.trim() ? { color: rf.color.trim() } : {})
      });
    }
  }

  const assignments: CanvasOrganizationAssignment[] = [];
  for (const rawAssignment of root.assignments) {
    if (!rawAssignment || typeof rawAssignment !== 'object' || Array.isArray(rawAssignment)) continue;
    const ra = rawAssignment as Record<string, unknown>;
    const boardName = typeof ra.boardName === 'string' ? ra.boardName.trim() : '';
    if (!boardName) continue;
    const folderPath = normalizePathSegments(ra.folderPath);
    const parentBoardName = typeof ra.parentBoardName === 'string' ? ra.parentBoardName.trim() : '';
    assignments.push({
      boardName,
      ...(folderPath.length > 0 ? { folderPath } : {}),
      ...(parentBoardName ? { parentBoardName } : {})
    });
  }

  return {
    schemaVersion: 1,
    app: 'BingeLog',
    type: 'canvas_organization',
    exportedAt: typeof root.exportedAt === 'string' ? root.exportedAt : new Date().toISOString(),
    folders,
    assignments
  };
}

/**
 * Purely computes the resulting folders and updated canvases when applying an organization layout.
 * Supports:
 * - root folders (`folderPath` only)
 * - folders inside a board (`parentBoardName` + `folderPath`)
 * - direct sub-boards (`parentBoardName` only)
 * - moving a board back to root (`folderPath` empty/omitted and no `parentBoardName`)
 */
export function planCanvasOrganization(
  payload: CanvasOrganizationPayload,
  existingFolders: CanvasFolder[],
  existingCanvases: FranchiseCanvas[]
): PlannedCanvasOrganization {
  const now = new Date().toISOString();
  const nextFolders: CanvasFolder[] = existingFolders.map((f) => ({ ...f }));
  const workingCanvases: FranchiseCanvas[] = existingCanvases.map((c) => ({ ...c }));
  let createdFoldersCount = 0;

  const canvasByNameLower = new Map<string, FranchiseCanvas[]>();
  for (const canvas of workingCanvases) {
    const key = (canvas.name || '').trim().toLowerCase();
    if (!key) continue;
    const list = canvasByNameLower.get(key) || [];
    list.push(canvas);
    canvasByNameLower.set(key, list);
  }

  const resolveCanvasIdByName = (name?: string): string | null => {
    if (!name || !name.trim()) return null;
    const matches = canvasByNameLower.get(name.trim().toLowerCase());
    return matches && matches.length > 0 ? matches[0].id : null;
  };

  const findFolder = (
    parentFolderId: string | null,
    parentCanvasId: string | null,
    name: string
  ): CanvasFolder | undefined => {
    const targetLower = name.trim().toLowerCase();
    return nextFolders.find(
      (f) =>
        (f.parentFolderId ?? null) === parentFolderId &&
        (f.parentCanvasId ?? null) === parentCanvasId &&
        f.name.trim().toLowerCase() === targetLower
    );
  };

  const ensureFolderPath = (
    segments: string[],
    ownerCanvasId: string | null,
    leafColor?: string
  ): string | null => {
    const clean = normalizePathSegments(segments);
    if (clean.length === 0) return null;

    let currentParentFolderId: string | null = null;
    let currentParentCanvasId: string | null = ownerCanvasId;

    for (let i = 0; i < clean.length; i++) {
      const seg = clean[i];
      const isLeaf = i === clean.length - 1;
      let folder = findFolder(currentParentFolderId, currentParentCanvasId, seg);
      if (!folder) {
        createdFoldersCount += 1;
        const slug =
          seg
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '_')
            .replace(/^_+|_+$/g, '') || 'folder';
        let candidateId = `folder_${slug}_${Date.now()}_${createdFoldersCount}`;
        while (nextFolders.some((f) => f.id === candidateId)) {
          candidateId = `${candidateId}_${Math.random().toString(36).slice(2, 5)}`;
        }
        folder = {
          id: candidateId,
          name: seg,
          parentFolderId: currentParentFolderId,
          parentCanvasId: currentParentCanvasId,
          ...(isLeaf && leafColor ? { color: leafColor } : {}),
          createdAt: now,
          updatedAt: now
        };
        nextFolders.push(folder);
      } else if (isLeaf && leafColor && !folder.color) {
        folder.color = leafColor;
        folder.updatedAt = now;
      }

      // Subsequent segments nest inside this folder (so clear parentCanvasId)
      currentParentFolderId = folder.id;
      currentParentCanvasId = null;
    }

    return currentParentFolderId;
  };

  // Ensure explicitly declared folders first (sorted shallow -> deep)
  const declaredFolders = [...(payload.folders || [])].sort(
    (a, b) => a.path.length - b.path.length
  );
  for (const spec of declaredFolders) {
    const ownerCanvasId = resolveCanvasIdByName(spec.parentBoardName);
    ensureFolderPath(spec.path, ownerCanvasId, spec.color);
  }

  let movedBoardsCount = 0;
  let skippedBoardsCount = 0;
  const changedIds = new Set<string>();

  for (const assignment of payload.assignments || []) {
    const boardKey = (assignment.boardName || '').trim().toLowerCase();
    const matches = boardKey ? canvasByNameLower.get(boardKey) : undefined;
    if (!matches || matches.length === 0) {
      skippedBoardsCount += 1;
      continue;
    }

    const hasFolderPath = Array.isArray(assignment.folderPath) && assignment.folderPath.length > 0;
    const resolvedOwnerCanvasId = resolveCanvasIdByName(assignment.parentBoardName);

    let nextFolderIdBase: string | null = null;
    let nextParentCanvasIdBase: string | null = null;

    if (hasFolderPath) {
      nextFolderIdBase = ensureFolderPath(assignment.folderPath!, resolvedOwnerCanvasId);
      nextParentCanvasIdBase = null;
    } else if (resolvedOwnerCanvasId) {
      nextParentCanvasIdBase = resolvedOwnerCanvasId;
      nextFolderIdBase = null;
    } else {
      nextFolderIdBase = null;
      nextParentCanvasIdBase = null;
    }

    for (const target of matches) {
      let nextFolderId = nextFolderIdBase;
      let nextParentCanvasId = nextParentCanvasIdBase;

      if (
        nextParentCanvasId &&
        isDescendantEntity(nextFolders, workingCanvases, 'canvas', nextParentCanvasId, 'canvas', target.id)
      ) {
        nextParentCanvasId = null;
        nextFolderId = target.folderId ?? null;
      }

      if (
        nextFolderId &&
        isDescendantEntity(nextFolders, workingCanvases, 'folder', nextFolderId, 'canvas', target.id)
      ) {
        nextFolderId = null;
        nextParentCanvasId = target.parentCanvasId ?? null;
      }

      const prevFolderId = target.folderId ?? null;
      const prevParentCanvasId = target.parentCanvasId ?? null;
      if (prevFolderId !== nextFolderId || prevParentCanvasId !== nextParentCanvasId) {
        target.folderId = nextFolderId;
        target.parentCanvasId = nextParentCanvasId;
        target.updatedAt = now;
        if (!changedIds.has(target.id)) {
          changedIds.add(target.id);
          movedBoardsCount += 1;
        }
      }
    }
  }

  const updatedCanvases = workingCanvases.filter((c) => changedIds.has(c.id));

  return {
    nextFolders,
    updatedCanvases,
    createdFoldersCount,
    movedBoardsCount,
    skippedBoardsCount
  };
}
