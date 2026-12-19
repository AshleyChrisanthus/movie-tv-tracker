import React, { useState, useMemo, useRef } from 'react';
import {
  Folder,
  FolderOpen,
  FolderPlus,
  Plus,
  ChevronRight,
  ChevronDown,
  Network,
  CornerDownRight,
  MoreHorizontal,
  Search,
  X,
  Upload,
  Download,
  ChevronsDownUp,
  ChevronsUpDown,
  GitMerge,
  Edit3,
  Trash2,
  MoveRight,
  Crosshair
} from 'lucide-react';
import { IconButton } from '../ui/IconButton';
import { ActionMenu } from '../ui/ActionMenu';
import {
  buildCanvasTree,
  isDescendantEntity,
  type CanvasBoardTreeNode,
  type CanvasFolderTreeNode,
  type BridgedBoardSummary
} from '../../utils/canvasHierarchy';
import type { CanvasFocusView, CanvasFolder, FranchiseCanvas } from '../../types';

export interface CanvasSidebarProps {
  isOpen: boolean;
  onClose: () => void;
  folders: CanvasFolder[];
  canvases: FranchiseCanvas[];
  activeCanvasId?: string;
  activeFocusViewId?: string | null;
  bridgedBoards: BridgedBoardSummary[];
  onSelectCanvas: (canvasId: string) => void;
  onSelectFocusView: (canvasId: string, focusViewId: string) => void;
  onCreateFolder: (target?: {
    parentFolderId?: string | null;
    parentCanvasId?: string | null;
  }) => void;
  onEditFolder: (folder: CanvasFolder) => void;
  onDeleteFolder: (folder: CanvasFolder) => void;
  onCreateBoard: (target?: { folderId?: string | null; parentCanvasId?: string | null }) => void;
  onCreateFocusView: (canvas: FranchiseCanvas) => void;
  onEditFocusView: (canvas: FranchiseCanvas, view: CanvasFocusView) => void;
  onDeleteFocusView: (canvas: FranchiseCanvas, view: CanvasFocusView) => void;
  onMoveBoard: (canvas: FranchiseCanvas) => void;
  onDirectMoveBoard: (
    canvasId: string,
    target: { folderId?: string | null; parentCanvasId?: string | null }
  ) => void;
  onRenameBoard: (canvas: FranchiseCanvas) => void;
  onDeleteBoard: (canvas: FranchiseCanvas) => void;
  onImportOrganizationFile: (file: File) => void;
  onExportOrganization: () => void;
}

const DRAG_BOARD_MIME = 'application/x-bingelog-canvas-id';

function filterBoardNode(
  node: CanvasBoardTreeNode,
  query: string
): CanvasBoardTreeNode | null {
  const selfMatch = node.canvas.name.toLowerCase().includes(query);
  const focusMatch = (node.canvas.focusViews || []).some((v) =>
    v.name.toLowerCase().includes(query)
  );
  if (selfMatch) return node;

  const matchingChildren = node.children
    .map((child) => filterBoardNode(child, query))
    .filter((child): child is CanvasBoardTreeNode => Boolean(child));
  const matchingFolders = node.folders
    .map((folder) => filterFolderNode(folder, query))
    .filter((folder): folder is CanvasFolderTreeNode => Boolean(folder));

  if (focusMatch || matchingChildren.length > 0 || matchingFolders.length > 0) {
    return {
      canvas: node.canvas,
      children: matchingChildren,
      folders: matchingFolders,
      totalDescendantBoards: node.totalDescendantBoards
    };
  }
  return null;
}

function filterFolderNode(
  node: CanvasFolderTreeNode,
  query: string
): CanvasFolderTreeNode | null {
  if (node.folder.name.toLowerCase().includes(query)) return node;

  const matchingSubfolders = node.subfolders
    .map((sf) => filterFolderNode(sf, query))
    .filter((sf): sf is CanvasFolderTreeNode => Boolean(sf));
  const matchingBoards = node.boards
    .map((b) => filterBoardNode(b, query))
    .filter((b): b is CanvasBoardTreeNode => Boolean(b));

  if (matchingSubfolders.length > 0 || matchingBoards.length > 0) {
    return {
      folder: node.folder,
      subfolders: matchingSubfolders,
      boards: matchingBoards,
      totalBoards: node.totalBoards
    };
  }
  return null;
}

export const CanvasSidebar: React.FC<CanvasSidebarProps> = ({
  isOpen,
  onClose,
  folders,
  canvases,
  activeCanvasId,
  activeFocusViewId = null,
  bridgedBoards,
  onSelectCanvas,
  onSelectFocusView,
  onCreateFolder,
  onEditFolder,
  onDeleteFolder,
  onCreateBoard,
  onCreateFocusView,
  onEditFocusView,
  onDeleteFocusView,
  onMoveBoard,
  onDirectMoveBoard,
  onRenameBoard,
  onDeleteBoard,
  onImportOrganizationFile,
  onExportOrganization
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedFolderIds, setExpandedFolderIds] = useState<Set<string>>(() => new Set());
  const [expandedBoardIds, setExpandedBoardIds] = useState<Set<string>>(() => new Set());
  const [showBridgedSection, setShowBridgedSection] = useState(true);
  const [draggingCanvasId, setDraggingCanvasId] = useState<string | null>(null);
  const [dropTargetKey, setDropTargetKey] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const tree = useMemo(() => buildCanvasTree(folders, canvases), [folders, canvases]);

  const trimmedQuery = searchQuery.trim().toLowerCase();
  const isFiltering = trimmedQuery.length > 0;

  const filteredTree = useMemo(() => {
    if (!isFiltering) return tree;
    return {
      folders: tree.folders
        .map((f) => filterFolderNode(f, trimmedQuery))
        .filter((f): f is CanvasFolderTreeNode => Boolean(f)),
      rootBoards: tree.rootBoards
        .map((b) => filterBoardNode(b, trimmedQuery))
        .filter((b): b is CanvasBoardTreeNode => Boolean(b))
    };
  }, [tree, isFiltering, trimmedQuery]);

  const toggleFolder = (folderId: string) => {
    setExpandedFolderIds((prev) => {
      const next = new Set(prev);
      if (next.has(folderId)) next.delete(folderId);
      else next.add(folderId);
      return next;
    });
  };

  const toggleBoardExpand = (boardId: string) => {
    setExpandedBoardIds((prev) => {
      const next = new Set(prev);
      if (next.has(boardId)) next.delete(boardId);
      else next.add(boardId);
      return next;
    });
  };

  const expandAll = () => {
    setExpandedFolderIds(new Set(folders.map((f) => f.id)));
    setExpandedBoardIds(new Set(canvases.map((c) => c.id)));
  };

  const collapseAll = () => {
    setExpandedFolderIds(new Set());
    setExpandedBoardIds(new Set());
  };

  const handleDragStart = (e: React.DragEvent, canvasId: string) => {
    setDraggingCanvasId(canvasId);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData(DRAG_BOARD_MIME, canvasId);
    e.dataTransfer.setData('text/plain', canvasId);
  };

  const handleDragEnd = () => {
    setDraggingCanvasId(null);
    setDropTargetKey(null);
  };

  const readDraggedId = (e: React.DragEvent): string | null => {
    return draggingCanvasId || e.dataTransfer.getData(DRAG_BOARD_MIME) || null;
  };

  const renderFocusViewRow = (canvas: FranchiseCanvas, view: CanvasFocusView, depth: number) => {
    const isActive = canvas.id === activeCanvasId && activeFocusViewId === view.id;
    const focusMenuItems = [
      {
        id: 'edit-focus',
        label: 'Edit Focus View',
        icon: <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />,
        onSelect: () => onEditFocusView(canvas, view)
      },
      {
        id: 'delete-focus',
        label: 'Delete Focus View',
        icon: <Trash2 className="w-3.5 h-3.5 text-rose-400" aria-hidden="true" />,
        onSelect: () => onDeleteFocusView(canvas, view)
      }
    ];

    return (
      <div
        key={`focus:${canvas.id}:${view.id}`}
        style={{ paddingLeft: `${16 + depth * 14}px` }}
        className={`group flex items-center gap-1 pr-1.5 py-0.5 rounded-lg transition-colors ${
          isActive
            ? 'bg-[var(--accent)]/20 text-[var(--accent-text)]'
            : 'hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
        }`}
      >
        <button
          type="button"
          aria-current={isActive ? 'page' : undefined}
          onClick={() => onSelectFocusView(canvas.id, view.id)}
          className="flex-1 min-w-0 flex items-center gap-1.5 py-1 text-left"
        >
          <Crosshair
            className="w-3 h-3 shrink-0"
            style={{ color: view.color || 'var(--accent-text)' }}
            aria-hidden="true"
          />
          <span className={`text-[11px] truncate ${isActive ? 'font-bold' : 'font-medium'}`}>
            {view.name}
          </span>
        </button>

        <span className="text-[10px] font-semibold text-[var(--text-tertiary)] px-1 shrink-0">
          {view.nodeIds?.length || 0}
        </span>

        <div className="opacity-70 md:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity shrink-0">
          <ActionMenu
            label={`Actions for focus view ${view.name}`}
            triggerContent={<MoreHorizontal className="w-3 h-3" aria-hidden="true" />}
            triggerClassName="min-w-6 min-h-6 flex items-center justify-center rounded-md text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)]"
            items={focusMenuItems}
            align="right"
          />
        </div>
      </div>
    );
  };

  const renderBoardNode = (node: CanvasBoardTreeNode, depth: number, isSubBoard: boolean) => {
    const { canvas, children, folders: boardFolders } = node;
    const focusViews = Array.isArray(canvas.focusViews) ? canvas.focusViews : [];
    const isActive = canvas.id === activeCanvasId && !activeFocusViewId;
    const hasNestedContent = children.length > 0 || boardFolders.length > 0 || focusViews.length > 0;
    const isExpanded = isFiltering || expandedBoardIds.has(canvas.id);
    const dropKey = `board:${canvas.id}`;
    const isDropOver = dropTargetKey === dropKey;

    const menuItems = [
      {
        id: 'new-focus-view',
        label: 'New Focus View',
        icon: <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />,
        onSelect: () => {
          setExpandedBoardIds((prev) => new Set(prev).add(canvas.id));
          onCreateFocusView(canvas);
        }
      },
      {
        id: 'new-subboard',
        label: 'New Sub-board',
        icon: <Plus className="w-3.5 h-3.5" aria-hidden="true" />,
        onSelect: () => {
          setExpandedBoardIds((prev) => new Set(prev).add(canvas.id));
          onCreateBoard({ parentCanvasId: canvas.id, folderId: null });
        }
      },
      {
        id: 'new-folder-inside',
        label: 'New Folder Inside',
        icon: <FolderPlus className="w-3.5 h-3.5" aria-hidden="true" />,
        onSelect: () => {
          setExpandedBoardIds((prev) => new Set(prev).add(canvas.id));
          onCreateFolder({ parentCanvasId: canvas.id, parentFolderId: null });
        }
      },
      {
        id: 'move',
        label: 'Move to…',
        icon: <MoveRight className="w-3.5 h-3.5" aria-hidden="true" />,
        onSelect: () => onMoveBoard(canvas)
      },
      {
        id: 'rename',
        label: 'Rename Board',
        icon: <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />,
        onSelect: () => onRenameBoard(canvas)
      },
      ...(canvases.length > 1
        ? [
            {
              id: 'delete',
              label: 'Delete Board',
              icon: <Trash2 className="w-3.5 h-3.5 text-rose-400" aria-hidden="true" />,
              onSelect: () => onDeleteBoard(canvas)
            }
          ]
        : [])
    ];

    return (
      <div key={canvas.id}>
        <div
          draggable
          onDragStart={(e) => handleDragStart(e, canvas.id)}
          onDragEnd={handleDragEnd}
          onDragOver={(e) => {
            const draggedId = readDraggedId(e);
            if (!draggedId || isDescendantEntity(folders, canvases, 'canvas', canvas.id, 'canvas', draggedId)) {
              return;
            }
            e.preventDefault();
            e.stopPropagation();
            e.dataTransfer.dropEffect = 'move';
            if (dropTargetKey !== dropKey) setDropTargetKey(dropKey);
          }}
          onDragLeave={() => {
            if (dropTargetKey === dropKey) setDropTargetKey(null);
          }}
          onDrop={(e) => {
            const draggedId = readDraggedId(e);
            setDropTargetKey(null);
            setDraggingCanvasId(null);
            if (!draggedId || isDescendantEntity(folders, canvases, 'canvas', canvas.id, 'canvas', draggedId)) {
              return;
            }
            e.preventDefault();
            e.stopPropagation();
            setExpandedBoardIds((prev) => new Set(prev).add(canvas.id));
            onDirectMoveBoard(draggedId, { parentCanvasId: canvas.id, folderId: null });
          }}
          style={{ paddingLeft: `${8 + depth * 14}px` }}
          className={`group flex items-center gap-1 pr-1.5 py-1 rounded-xl transition-colors ${
            isDropOver
              ? 'ring-2 ring-[var(--accent)] bg-[var(--accent)]/15'
              : isActive
              ? 'bg-[var(--accent)]/15 text-[var(--accent-text)]'
              : 'hover:bg-[var(--bg-hover)] text-[var(--text-primary)]'
          }`}
        >
          {hasNestedContent ? (
            <button
              type="button"
              aria-label={`${isExpanded ? 'Collapse' : 'Expand'} contents of ${canvas.name}`}
              aria-expanded={isExpanded}
              onClick={() => toggleBoardExpand(canvas.id)}
              className="min-w-6 min-h-6 flex items-center justify-center rounded-md text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)] shrink-0"
            >
              {isExpanded ? (
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </button>
          ) : (
            <span className="w-6 h-6 flex items-center justify-center shrink-0 text-[var(--text-tertiary)]">
              {isSubBoard && <CornerDownRight className="w-3 h-3" aria-hidden="true" />}
            </span>
          )}

          <button
            type="button"
            aria-current={isActive ? 'page' : undefined}
            onClick={() => onSelectCanvas(canvas.id)}
            className="flex-1 min-w-0 flex items-center gap-1.5 py-0.5 text-left"
          >
            <Network
              className={`w-3.5 h-3.5 shrink-0 ${
                isActive ? 'text-[var(--accent-text)]' : 'text-[var(--text-secondary)]'
              }`}
              aria-hidden="true"
            />
            <span className={`text-xs truncate ${isActive ? 'font-bold' : 'font-medium'}`}>
              {canvas.name}
            </span>
          </button>

          <span className="text-[10px] font-semibold text-[var(--text-tertiary)] px-1 shrink-0">
            {canvas.nodes?.length || 0}
          </span>

          <div className="opacity-70 md:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity shrink-0">
            <ActionMenu
              label={`Actions for board ${canvas.name}`}
              triggerContent={<MoreHorizontal className="w-3.5 h-3.5" aria-hidden="true" />}
              triggerClassName="min-w-6 min-h-6 flex items-center justify-center rounded-md text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)]"
              items={menuItems}
              align="right"
            />
          </div>
        </div>

        {hasNestedContent && isExpanded && (
          <div className="space-y-0.5 mt-0.5">
            {focusViews.map((view) => renderFocusViewRow(canvas, view, depth + 1))}
            {children.map((child) => renderBoardNode(child, depth + 1, true))}
            {boardFolders.map((bf) => renderFolderNode(bf, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  const renderFolderNode = (node: CanvasFolderTreeNode, depth: number) => {
    const { folder, subfolders, boards, totalBoards } = node;
    const isExpanded = isFiltering || expandedFolderIds.has(folder.id);
    const dropKey = `folder:${folder.id}`;
    const isDropOver = dropTargetKey === dropKey;

    const folderMenuItems = [
      {
        id: 'new-board',
        label: 'New Board in Folder',
        icon: <Plus className="w-3.5 h-3.5" aria-hidden="true" />,
        onSelect: () => {
          setExpandedFolderIds((prev) => new Set(prev).add(folder.id));
          onCreateBoard({ folderId: folder.id, parentCanvasId: null });
        }
      },
      {
        id: 'new-subfolder',
        label: 'New Subfolder',
        icon: <FolderPlus className="w-3.5 h-3.5" aria-hidden="true" />,
        onSelect: () => {
          setExpandedFolderIds((prev) => new Set(prev).add(folder.id));
          onCreateFolder({ parentFolderId: folder.id, parentCanvasId: null });
        }
      },
      {
        id: 'edit-folder',
        label: 'Edit Folder',
        icon: <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />,
        onSelect: () => onEditFolder(folder)
      },
      {
        id: 'delete-folder',
        label: 'Delete Folder',
        icon: <Trash2 className="w-3.5 h-3.5 text-rose-400" aria-hidden="true" />,
        onSelect: () => onDeleteFolder(folder)
      }
    ];

    return (
      <div key={folder.id}>
        <div
          onDragOver={(e) => {
            const draggedId = readDraggedId(e);
            if (!draggedId || isDescendantEntity(folders, canvases, 'folder', folder.id, 'canvas', draggedId)) {
              return;
            }
            e.preventDefault();
            e.stopPropagation();
            e.dataTransfer.dropEffect = 'move';
            if (dropTargetKey !== dropKey) setDropTargetKey(dropKey);
          }}
          onDragLeave={() => {
            if (dropTargetKey === dropKey) setDropTargetKey(null);
          }}
          onDrop={(e) => {
            const draggedId = readDraggedId(e);
            setDropTargetKey(null);
            setDraggingCanvasId(null);
            if (!draggedId || isDescendantEntity(folders, canvases, 'folder', folder.id, 'canvas', draggedId)) {
              return;
            }
            e.preventDefault();
            e.stopPropagation();
            setExpandedFolderIds((prev) => new Set(prev).add(folder.id));
            onDirectMoveBoard(draggedId, { folderId: folder.id, parentCanvasId: null });
          }}
          style={{ paddingLeft: `${8 + depth * 14}px` }}
          className={`group flex items-center gap-1 pr-1.5 py-1 rounded-xl transition-colors ${
            isDropOver
              ? 'ring-2 ring-[var(--accent)] bg-[var(--accent)]/15'
              : 'hover:bg-[var(--bg-hover)] text-[var(--text-primary)]'
          }`}
        >
          <button
            type="button"
            aria-label={`${isExpanded ? 'Collapse' : 'Expand'} folder ${folder.name}`}
            aria-expanded={isExpanded}
            onClick={() => toggleFolder(folder.id)}
            className="min-w-6 min-h-6 flex items-center justify-center rounded-md text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)] shrink-0"
          >
            {isExpanded ? (
              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={() => toggleFolder(folder.id)}
            className="flex-1 min-w-0 flex items-center gap-1.5 py-0.5 text-left"
          >
            {isExpanded ? (
              <FolderOpen
                className="w-3.5 h-3.5 shrink-0"
                style={{ color: folder.color || 'var(--accent-text)' }}
                aria-hidden="true"
              />
            ) : (
              <Folder
                className="w-3.5 h-3.5 shrink-0"
                style={{ color: folder.color || 'var(--accent-text)' }}
                aria-hidden="true"
              />
            )}
            <span className="text-xs font-bold truncate">{folder.name}</span>
          </button>

          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-[var(--bg-tertiary)] text-[var(--text-secondary)] shrink-0">
            {totalBoards}
          </span>

          <div className="opacity-70 md:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity shrink-0">
            <ActionMenu
              label={`Actions for folder ${folder.name}`}
              triggerContent={<MoreHorizontal className="w-3.5 h-3.5" aria-hidden="true" />}
              triggerClassName="min-w-6 min-h-6 flex items-center justify-center rounded-md text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)]"
              items={folderMenuItems}
              align="right"
            />
          </div>
        </div>

        {isExpanded && (
          <div className="space-y-0.5 mt-0.5">
            {subfolders.map((sub) => renderFolderNode(sub, depth + 1))}
            {boards.map((board) => renderBoardNode(board, depth + 1, false))}
            {subfolders.length === 0 && boards.length === 0 && (
              <div
                style={{ paddingLeft: `${36 + depth * 14}px` }}
                className="py-1 text-[11px] text-[var(--text-tertiary)] italic"
              >
                Empty folder
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  if (!isOpen) return null;

  const organizeMenuItems = [
    {
      id: 'import-layout',
      label: 'Import Layout JSON',
      icon: <Upload className="w-3.5 h-3.5" aria-hidden="true" />,
      onSelect: () => fileInputRef.current?.click()
    },
    {
      id: 'export-layout',
      label: 'Export Layout JSON',
      icon: <Download className="w-3.5 h-3.5" aria-hidden="true" />,
      onSelect: onExportOrganization
    },
    {
      id: 'expand-all',
      label: 'Expand All',
      icon: <ChevronsUpDown className="w-3.5 h-3.5" aria-hidden="true" />,
      onSelect: expandAll
    },
    {
      id: 'collapse-all',
      label: 'Collapse All',
      icon: <ChevronsDownUp className="w-3.5 h-3.5" aria-hidden="true" />,
      onSelect: collapseAll
    }
  ];

  const isEmptySearch =
    isFiltering && filteredTree.folders.length === 0 && filteredTree.rootBoards.length === 0;

  return (
    <>
      {/* Mobile Drawer Backdrop */}
      <div
        aria-hidden="true"
        onClick={onClose}
        className="md:hidden fixed inset-0 z-20 bg-black/50 backdrop-blur-xs"
      />

      <aside
        aria-label="Boards and folders"
        className="franchise-canvas-sidebar fixed md:static inset-y-3 left-3 md:inset-auto md:my-3 md:ml-3 z-30 w-72 max-w-[85vw] shrink-0 rounded-[22px] border border-[var(--border-light)] bg-[var(--bg-secondary)]/85 backdrop-blur-xl flex flex-col min-h-0 overflow-hidden shadow-2xl md:shadow-lg"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) {
              onImportOrganizationFile(file);
            }
            e.target.value = '';
          }}
        />

        {/* Sidebar Header */}
        <div className="px-3 py-2.5 border-b border-[var(--border-light)] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)] truncate">
              Boards
            </h2>
            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-[var(--bg-tertiary)] text-[var(--text-secondary)] border border-[var(--border-light)]">
              {canvases.length}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <IconButton
              label="New Folder"
              title="New Folder"
              onClick={() => onCreateFolder({ parentFolderId: null, parentCanvasId: null })}
              className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--accent-text)] hover:bg-[var(--bg-hover)] transition-colors"
            >
              <FolderPlus className="w-3.5 h-3.5" aria-hidden="true" />
            </IconButton>
            <IconButton
              label="New Board"
              title="New Board"
              onClick={() => onCreateBoard({ folderId: null, parentCanvasId: null })}
              className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--accent-text)] hover:bg-[var(--bg-hover)] transition-colors"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            </IconButton>
            <ActionMenu
              label="Organize boards menu"
              triggerContent={<MoreHorizontal className="w-3.5 h-3.5" aria-hidden="true" />}
              triggerClassName="min-w-6 min-h-6 flex items-center justify-center rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors"
              items={organizeMenuItems}
              align="right"
            />
            <IconButton
              label="Close boards sidebar"
              title="Collapse sidebar"
              onClick={onClose}
              className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </IconButton>
          </div>
        </div>

        {/* Search Input */}
        <div className="px-2.5 py-2 border-b border-[var(--border-light)] shrink-0">
          <div className="relative flex items-center">
            <Search
              className="w-3.5 h-3.5 absolute left-2.5 pointer-events-none text-[var(--text-tertiary)]"
              aria-hidden="true"
            />
            <input
              type="text"
              aria-label="Filter folders and boards"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter folders, boards & focus…"
              className="w-full pl-8 pr-7 py-1.5 rounded-xl bg-[var(--input-bg)] border border-[var(--input-border)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]"
            />
            {searchQuery && (
              <IconButton
                label="Clear sidebar filter"
                onClick={() => setSearchQuery('')}
                className="absolute right-1 p-1 rounded-md text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              >
                <X className="w-3 h-3" aria-hidden="true" />
              </IconButton>
            )}
          </div>
        </div>

        {/* Scrollable Hierarchy Tree */}
        <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-0.5">
          {draggingCanvasId && (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                if (dropTargetKey !== 'root') setDropTargetKey('root');
              }}
              onDragLeave={() => {
                if (dropTargetKey === 'root') setDropTargetKey(null);
              }}
              onDrop={(e) => {
                const draggedId = readDraggedId(e);
                setDropTargetKey(null);
                setDraggingCanvasId(null);
                if (!draggedId) return;
                e.preventDefault();
                onDirectMoveBoard(draggedId, { folderId: null, parentCanvasId: null });
              }}
              className={`mb-2 px-3 py-2 rounded-xl border border-dashed text-[11px] font-semibold text-center transition-colors ${
                dropTargetKey === 'root'
                  ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--accent-text)]'
                  : 'border-[var(--input-border)] text-[var(--text-secondary)] bg-[var(--bg-tertiary)]/50'
              }`}
            >
              Drop here for Top Level
            </div>
          )}

          {filteredTree.folders.map((folderNode) => renderFolderNode(folderNode, 0))}
          {filteredTree.rootBoards.map((boardNode) => renderBoardNode(boardNode, 0, false))}

          {isEmptySearch && (
            <p className="px-3 py-6 text-center text-xs text-[var(--text-tertiary)]">
              No folders or boards match “{searchQuery.trim()}”.
            </p>
          )}
        </div>

        {/* Bridged with this Board Panel */}
        {bridgedBoards.length > 0 && (
          <div className="border-t border-[var(--border-light)] shrink-0 bg-transparent">
            <button
              type="button"
              aria-expanded={showBridgedSection}
              onClick={() => setShowBridgedSection((prev) => !prev)}
              className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-[var(--bg-hover)] transition-colors"
            >
              <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--badge-purple-text)]">
                <GitMerge className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Bridged ({bridgedBoards.length})</span>
              </span>
              {showBridgedSection ? (
                <ChevronDown className="w-3.5 h-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
              )}
            </button>

            {showBridgedSection && (
              <div className="max-h-40 overflow-y-auto px-2 pb-2 space-y-1">
                {bridgedBoards.map((linked) => (
                  <button
                    key={linked.canvasId}
                    type="button"
                    onClick={() => onSelectCanvas(linked.canvasId)}
                    title={`Shared: ${linked.sharedTitles.join(', ')}`}
                    className="w-full px-2.5 py-1.5 rounded-xl bg-[var(--bg-tertiary)]/60 hover:bg-[var(--bg-hover)] border border-[var(--border-light)] text-left transition-colors"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                        {linked.canvasName}
                      </span>
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-fuchsia-500/15 text-[var(--badge-purple-text)] border border-fuchsia-500/30 shrink-0">
                        {linked.sharedCount}
                      </span>
                    </div>
                    <div className="text-[10px] text-[var(--text-tertiary)] truncate">
                      {linked.locationLabel}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </aside>
    </>
  );
};
