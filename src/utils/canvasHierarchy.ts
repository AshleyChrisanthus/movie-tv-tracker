import type {
  CanvasFolder,
  CanvasNodeData,
  CanvasOrganizationAssignment,
  CanvasOrganizationFolderSpec,
  CanvasOrganizationPayload,
  FranchiseCanvas
} from '../types';
import { getCanonicalMediaKeys } from './canvasTransfer';

export interface CanvasBoardTreeNode {
  canvas: FranchiseCanvas;
  children: CanvasBoardTreeNode[];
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
  kind: 'folder' | 'canvas';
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

const compareByName = (a: string, b: string): number =>
  (a || '').localeCompare(b || '', undefined, { sensitivity: 'base', numeric: true });

function normalizePathSegments(path: unknown): string[] {
  if (!Array.isArray(path)) return [];
  return path
    .filter((seg): seg is string => typeof seg === 'string')
    .map((seg) => seg.trim())
    .filter((seg) => seg.length > 0);
}

/**
 * Returns true if `candidateParentId` is `folderId` itself or a descendant of `folderId`.
 * Protects against cyclic folder hierarchies.
 */
export function isDescendantFolder(
  folders: CanvasFolder[],
  candidateParentId: string | null | undefined,
  folderId: string
): boolean {
  if (!candidateParentId) return false;
  if (candidateParentId === folderId) return true;

  const byId = new Map(folders.map((f) => [f.id, f]));
  const visited = new Set<string>();
  let current: string | null | undefined = candidateParentId;

  while (current) {
    if (current === folderId) return true;
    if (visited.has(current)) return true;
    visited.add(current);
    current = byId.get(current)?.parentFolderId ?? null;
  }

  return false;
}

/**
 * Returns true if `candidateParentId` is `canvasId` itself or a descendant sub-board of `canvasId`.
 * Protects against cyclic sub-board hierarchies.
 */
export function isDescendantCanvas(
  canvases: FranchiseCanvas[],
  candidateParentId: string | null | undefined,
  canvasId: string
): boolean {
  if (!candidateParentId) return false;
  if (candidateParentId === canvasId) return true;

  const byId = new Map(canvases.map((c) => [c.id, c]));
  const visited = new Set<string>();
  let current: string | null | undefined = candidateParentId;

  while (current) {
    if (current === canvasId) return true;
    if (visited.has(current)) return true;
    visited.add(current);
    current = byId.get(current)?.parentCanvasId ?? null;
  }

  return false;
}

function wouldFolderHaveCycle(folderId: string, byId: Map<string, CanvasFolder>): boolean {
  const visited = new Set<string>([folderId]);
  let current = byId.get(folderId)?.parentFolderId ?? null;
  while (current) {
    if (visited.has(current)) return true;
    visited.add(current);
    current = byId.get(current)?.parentFolderId ?? null;
  }
  return false;
}

function wouldCanvasHaveCycle(canvasId: string, byId: Map<string, FranchiseCanvas>): boolean {
  const visited = new Set<string>([canvasId]);
  let current = byId.get(canvasId)?.parentCanvasId ?? null;
  while (current) {
    if (visited.has(current)) return true;
    visited.add(current);
    current = byId.get(current)?.parentCanvasId ?? null;
  }
  return false;
}

/**
 * Builds a cycle-safe, alphabetically ordered hybrid tree of nested folders and boards/sub-boards.
 * Orphaned or cyclic parents fall back gracefully to the root level so no item becomes unreachable.
 */
export function buildCanvasTree(
  folders: CanvasFolder[],
  canvases: FranchiseCanvas[]
): CanvasTree {
  const folderById = new Map(folders.map((f) => [f.id, f]));
  const canvasById = new Map(canvases.map((c) => [c.id, c]));

  // Normalize effective folder parents (orphan or cyclic -> null/root)
  const effectiveFolderParent = new Map<string, string | null>();
  for (const folder of folders) {
    const rawParent = folder.parentFolderId ?? null;
    if (!rawParent || rawParent === folder.id || !folderById.has(rawParent) || wouldFolderHaveCycle(folder.id, folderById)) {
      effectiveFolderParent.set(folder.id, null);
    } else {
      effectiveFolderParent.set(folder.id, rawParent);
    }
  }

  // Normalize effective canvas parents (orphan or cyclic -> null)
  const effectiveCanvasParent = new Map<string, string | null>();
  const effectiveCanvasFolder = new Map<string, string | null>();
  for (const canvas of canvases) {
    const rawParent = canvas.parentCanvasId ?? null;
    if (rawParent && rawParent !== canvas.id && canvasById.has(rawParent) && !wouldCanvasHaveCycle(canvas.id, canvasById)) {
      effectiveCanvasParent.set(canvas.id, rawParent);
      effectiveCanvasFolder.set(canvas.id, null);
    } else {
      effectiveCanvasParent.set(canvas.id, null);
      const rawFolder = canvas.folderId ?? null;
      effectiveCanvasFolder.set(canvas.id, rawFolder && folderById.has(rawFolder) ? rawFolder : null);
    }
  }

  const subfoldersByParent = new Map<string | null, CanvasFolder[]>();
  for (const folder of folders) {
    const parentId = effectiveFolderParent.get(folder.id) ?? null;
    const list = subfoldersByParent.get(parentId) || [];
    list.push(folder);
    subfoldersByParent.set(parentId, list);
  }

  const childCanvasesByParent = new Map<string, FranchiseCanvas[]>();
  const topCanvasesByFolder = new Map<string | null, FranchiseCanvas[]>();
  for (const canvas of canvases) {
    const parentId = effectiveCanvasParent.get(canvas.id);
    if (parentId) {
      const list = childCanvasesByParent.get(parentId) || [];
      list.push(canvas);
      childCanvasesByParent.set(parentId, list);
    } else {
      const folderId = effectiveCanvasFolder.get(canvas.id) ?? null;
      const list = topCanvasesByFolder.get(folderId) || [];
      list.push(canvas);
      topCanvasesByFolder.set(folderId, list);
    }
  }

  const buildBoardNode = (canvas: FranchiseCanvas, guard: Set<string>): CanvasBoardTreeNode => {
    const rawChildren = (childCanvasesByParent.get(canvas.id) || [])
      .filter((child) => !guard.has(child.id))
      .sort((a, b) => compareByName(a.name, b.name));

    const nextGuard = new Set(guard);
    nextGuard.add(canvas.id);

    const children = rawChildren.map((child) => buildBoardNode(child, nextGuard));
    const totalDescendantBoards = children.reduce(
      (sum, child) => sum + 1 + child.totalDescendantBoards,
      0
    );

    return { canvas, children, totalDescendantBoards };
  };

  const buildFolderNode = (folder: CanvasFolder, guard: Set<string>): CanvasFolderTreeNode => {
    const nextGuard = new Set(guard);
    nextGuard.add(folder.id);

    const subfolders = (subfoldersByParent.get(folder.id) || [])
      .filter((sub) => !guard.has(sub.id))
      .sort((a, b) => compareByName(a.name, b.name))
      .map((sub) => buildFolderNode(sub, nextGuard));

    const boards = (topCanvasesByFolder.get(folder.id) || [])
      .sort((a, b) => compareByName(a.name, b.name))
      .map((c) => buildBoardNode(c, new Set([c.id])));

    const ownBoardsCount = boards.reduce((sum, b) => sum + 1 + b.totalDescendantBoards, 0);
    const subfolderBoardsCount = subfolders.reduce((sum, sf) => sum + sf.totalBoards, 0);

    return {
      folder,
      subfolders,
      boards,
      totalBoards: ownBoardsCount + subfolderBoardsCount
    };
  };

  const rootFolders = (subfoldersByParent.get(null) || [])
    .sort((a, b) => compareByName(a.name, b.name))
    .map((f) => buildFolderNode(f, new Set([f.id])));

  const rootBoards = (topCanvasesByFolder.get(null) || [])
    .sort((a, b) => compareByName(a.name, b.name))
    .map((c) => buildBoardNode(c, new Set([c.id])));

  return { folders: rootFolders, rootBoards };
}

/**
 * Returns the ordered array of folder names from root down to `folderId`.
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
    current = folder.parentFolderId ?? null;
  }

  return names;
}

/**
 * Returns the full breadcrumb trail (folders -> parent boards -> target board).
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

  const boardChain: CanvasBreadcrumbItem[] = [];
  const visitedCanvases = new Set<string>();
  let currentCanvas: FranchiseCanvas | undefined = target;
  let topCanvas: FranchiseCanvas = target;

  while (currentCanvas && !visitedCanvases.has(currentCanvas.id)) {
    visitedCanvases.add(currentCanvas.id);
    topCanvas = currentCanvas;
    boardChain.unshift({
      kind: 'canvas',
      id: currentCanvas.id,
      name: currentCanvas.name
    });
    const parentId: string | null = currentCanvas.parentCanvasId ?? null;
    currentCanvas = parentId ? canvasById.get(parentId) : undefined;
  }

  const folderChain: CanvasBreadcrumbItem[] = [];
  const visitedFolders = new Set<string>();
  let currentFolderId: string | null | undefined = topCanvas.folderId ?? null;

  while (currentFolderId && !visitedFolders.has(currentFolderId)) {
    visitedFolders.add(currentFolderId);
    const folder = folderById.get(currentFolderId);
    if (!folder) break;
    folderChain.unshift({
      kind: 'folder',
      id: folder.id,
      name: folder.name,
      ...(folder.color ? { color: folder.color } : {})
    });
    currentFolderId = folder.parentFolderId ?? null;
  }

  return [...folderChain, ...boardChain];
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
  const folderPath = getFolderPathNames(canvas.folderId, folders);
  if (folderPath.length > 0) {
    return { folderPath };
  }
  return {};
}

/**
 * Returns a compact human-readable location label for a board (excluding the board itself).
 * Example: "Folder A / Subfolder" or "Folder A / Parent Board".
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
 * Flattens folders into indented tree order for `<SelectField>` dropdowns.
 */
export function flattenFoldersForSelect(
  folders: CanvasFolder[],
  excludeFolderId?: string
): Array<{ folder: CanvasFolder; depth: number; label: string }> {
  const { folders: roots } = buildCanvasTree(folders, []);
  const result: Array<{ folder: CanvasFolder; depth: number; label: string }> = [];

  const visit = (node: CanvasFolderTreeNode, depth: number) => {
    if (excludeFolderId && node.folder.id === excludeFolderId) return;
    const indent = depth > 0 ? `${'\u00A0\u00A0'.repeat(depth)}└ ` : '';
    result.push({
      folder: node.folder,
      depth,
      label: `${indent}${node.folder.name}`
    });
    for (const sub of node.subfolders) {
      visit(sub, depth + 1);
    }
  };

  for (const root of roots) {
    visit(root, 0);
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

  const visitBoard = (node: CanvasBoardTreeNode, depth: number, pathPrefix?: string) => {
    const indent = depth > 0 ? `${'\u00A0\u00A0'.repeat(depth)}└ ` : '';
    const suffix = pathPrefix ? ` — ${pathPrefix}` : '';
    result.push({
      canvas: node.canvas,
      depth,
      label: `${indent}${node.canvas.name}${suffix}`
    });
    for (const child of node.children) {
      visitBoard(child, depth + 1);
    }
  };

  const visitFolder = (node: CanvasFolderTreeNode, depth: number, ancestorNames: string[]) => {
    const nextPath = [...ancestorNames, node.folder.name];
    const pathLabel = nextPath.join(' / ');
    for (const board of node.boards) {
      visitBoard(board, depth, pathLabel);
    }
    for (const sub of node.subfolders) {
      visitFolder(sub, depth + 1, nextPath);
    }
  };

  for (const rootBoard of tree.rootBoards) {
    visitBoard(rootBoard, 0);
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
 * Serializes the current folder tree and board placements into a portable organization layout JSON.
 */
export function serializeCanvasOrganization(
  folders: CanvasFolder[],
  canvases: FranchiseCanvas[]
): CanvasOrganizationPayload {
  const folderSpecs: CanvasOrganizationFolderSpec[] = folders
    .map((folder) => {
      const path = getFolderPathNames(folder.id, folders);
      if (path.length === 0) return null;
      return {
        path,
        ...(folder.color ? { color: folder.color } : {})
      };
    })
    .filter((spec): spec is CanvasOrganizationFolderSpec => Boolean(spec))
    .sort((a, b) => {
      if (a.path.length !== b.path.length) return a.path.length - b.path.length;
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
        const folderPath = getFolderPathNames(canvas.folderId, folders);
        if (folderPath.length > 0) {
          return {
            boardName: canvas.name,
            folderPath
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
      folders.push({
        path,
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
 * Reuses existing folders case-insensitively along each path segment and safely skips missing boards.
 */
export function planCanvasOrganization(
  payload: CanvasOrganizationPayload,
  existingFolders: CanvasFolder[],
  existingCanvases: FranchiseCanvas[]
): PlannedCanvasOrganization {
  const now = new Date().toISOString();
  const nextFolders: CanvasFolder[] = existingFolders.map((f) => ({ ...f }));
  let createdFoldersCount = 0;

  const findFolderByParentAndName = (parentFolderId: string | null, name: string): CanvasFolder | undefined => {
    const targetLower = name.trim().toLowerCase();
    return nextFolders.find(
      (f) => (f.parentFolderId ?? null) === parentFolderId && f.name.trim().toLowerCase() === targetLower
    );
  };

  const ensureFolderPath = (segments: string[], leafColor?: string): string | null => {
    const clean = normalizePathSegments(segments);
    if (clean.length === 0) return null;

    let parentId: string | null = null;
    for (let i = 0; i < clean.length; i++) {
      const seg = clean[i];
      const isLeaf = i === clean.length - 1;
      let folder = findFolderByParentAndName(parentId, seg);
      if (!folder) {
        createdFoldersCount += 1;
        const slug = seg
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
          parentFolderId: parentId,
          ...(isLeaf && leafColor ? { color: leafColor } : {}),
          createdAt: now,
          updatedAt: now
        };
        nextFolders.push(folder);
      } else if (isLeaf && leafColor && !folder.color) {
        folder.color = leafColor;
        folder.updatedAt = now;
      }
      parentId = folder.id;
    }

    return parentId;
  };

  // Ensure explicitly declared folders first (sorted shallow -> deep)
  const declaredFolders = [...(payload.folders || [])].sort(
    (a, b) => a.path.length - b.path.length
  );
  for (const spec of declaredFolders) {
    ensureFolderPath(spec.path, spec.color);
  }

  const workingCanvases: FranchiseCanvas[] = existingCanvases.map((c) => ({ ...c }));
  const canvasByNameLower = new Map<string, FranchiseCanvas[]>();
  for (const canvas of workingCanvases) {
    const key = (canvas.name || '').trim().toLowerCase();
    if (!key) continue;
    const list = canvasByNameLower.get(key) || [];
    list.push(canvas);
    canvasByNameLower.set(key, list);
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

    let resolvedParentCanvasId: string | null = null;
    let resolvedFolderId: string | null = null;

    if (assignment.parentBoardName) {
      const parentKey = assignment.parentBoardName.trim().toLowerCase();
      const parentMatches = canvasByNameLower.get(parentKey);
      if (parentMatches && parentMatches.length > 0) {
        resolvedParentCanvasId = parentMatches[0].id;
      }
    }

    if (!resolvedParentCanvasId && assignment.folderPath && assignment.folderPath.length > 0) {
      resolvedFolderId = ensureFolderPath(assignment.folderPath);
    }

    for (const target of matches) {
      let nextParentCanvasId = resolvedParentCanvasId;
      let nextFolderId = resolvedFolderId;

      if (nextParentCanvasId) {
        if (isDescendantCanvas(workingCanvases, nextParentCanvasId, target.id)) {
          // Guard against self/cyclic parent assignment
          nextParentCanvasId = null;
          nextFolderId = assignment.folderPath && assignment.folderPath.length > 0
            ? ensureFolderPath(assignment.folderPath)
            : (target.folderId ?? null);
        } else {
          nextFolderId = null;
        }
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
