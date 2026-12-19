import React, { useState, useEffect, useMemo, useId } from 'react';
import {
  Folder,
  FolderPlus,
  MoveRight,
  Network,
  X,
  Check,
  Crosshair,
  Search,
  CheckSquare,
  Square,
  Trash2
} from 'lucide-react';
import { ModalDialog } from '../ModalDialog';
import { IconButton } from '../ui/IconButton';
import { FormField } from '../ui/FormField';
import { SelectField } from '../ui/SelectField';
import {
  flattenFoldersForSelect,
  flattenTreeForSelect,
  isDescendantEntity
} from '../../utils/canvasHierarchy';
import type {
  CanvasFocusView,
  CanvasFolder,
  CanvasNode,
  FranchiseCanvas
} from '../../types';

const COLOR_SWATCHES = [
  { id: 'rose', value: '#e11d48', label: 'Rose' },
  { id: 'orange', value: '#f97316', label: 'Orange' },
  { id: 'amber', value: '#eab308', label: 'Amber' },
  { id: 'emerald', value: '#10b981', label: 'Emerald' },
  { id: 'cyan', value: '#06b6d4', label: 'Cyan' },
  { id: 'blue', value: '#3b82f6', label: 'Blue' },
  { id: 'violet', value: '#8b5cf6', label: 'Violet' },
  { id: 'slate', value: '#64748b', label: 'Slate' }
];

export interface CanvasFolderModalProps {
  isOpen: boolean;
  onClose: () => void;
  folders: CanvasFolder[];
  canvases: FranchiseCanvas[];
  editingFolder?: CanvasFolder | null;
  initialParentFolderId?: string | null;
  initialParentCanvasId?: string | null;
  onSave: (input: {
    id?: string;
    name: string;
    parentFolderId: string | null;
    parentCanvasId: string | null;
    color?: string;
  }) => Promise<void> | void;
}

export const CanvasFolderModal: React.FC<CanvasFolderModalProps> = ({
  isOpen,
  onClose,
  folders,
  canvases,
  editingFolder,
  initialParentFolderId = null,
  initialParentCanvasId = null,
  onSave
}) => {
  const titleId = useId();
  const [name, setName] = useState('');
  const [parentKey, setParentKey] = useState<string>(''); // '', 'folder:<id>', or 'canvas:<id>'
  const [color, setColor] = useState<string>(COLOR_SWATCHES[5].value);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setName(editingFolder?.name || '');
    if (editingFolder) {
      if (editingFolder.parentCanvasId) setParentKey(`canvas:${editingFolder.parentCanvasId}`);
      else if (editingFolder.parentFolderId) setParentKey(`folder:${editingFolder.parentFolderId}`);
      else setParentKey('');
    } else if (initialParentCanvasId) {
      setParentKey(`canvas:${initialParentCanvasId}`);
    } else if (initialParentFolderId) {
      setParentKey(`folder:${initialParentFolderId}`);
    } else {
      setParentKey('');
    }
    setColor(editingFolder?.color || COLOR_SWATCHES[5].value);
    setError(null);
  }, [isOpen, editingFolder, initialParentFolderId, initialParentCanvasId]);

  const availableFolderParents = useMemo(() => {
    const flattened = flattenFoldersForSelect(folders, undefined, canvases);
    if (!editingFolder) return flattened;
    return flattened.filter(
      (item) =>
        !isDescendantEntity(folders, canvases, 'folder', item.folder.id, 'folder', editingFolder.id)
    );
  }, [folders, canvases, editingFolder]);

  const availableBoardParents = useMemo(() => {
    const flattened = flattenTreeForSelect(folders, canvases);
    if (!editingFolder) return flattened;
    return flattened.filter(
      (item) =>
        !isDescendantEntity(folders, canvases, 'canvas', item.canvas.id, 'folder', editingFolder.id)
    );
  }, [folders, canvases, editingFolder]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Please enter a folder name.');
      return;
    }

    let parentFolderId: string | null = null;
    let parentCanvasId: string | null = null;
    if (parentKey.startsWith('folder:')) {
      parentFolderId = parentKey.slice('folder:'.length) || null;
    } else if (parentKey.startsWith('canvas:')) {
      parentCanvasId = parentKey.slice('canvas:'.length) || null;
    }

    setError(null);
    setIsSaving(true);
    try {
      await onSave({
        ...(editingFolder ? { id: editingFolder.id } : {}),
        name: trimmed,
        parentFolderId,
        parentCanvasId,
        color
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save folder.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <ModalDialog
      isOpen={isOpen}
      onClose={onClose}
      labelledBy={titleId}
      backdropClassName="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
      panelClassName="w-full max-w-md rounded-2xl bg-[var(--modal-bg)] border border-[var(--border-light)] shadow-2xl overflow-hidden"
    >
      <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-light)] bg-[var(--bg-secondary)]/80">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-[var(--accent)]/15 text-[var(--accent-text)] flex items-center justify-center">
            <FolderPlus className="w-4 h-4" aria-hidden="true" />
          </div>
          <h2 id={titleId} className="text-sm font-bold text-[var(--text-primary)]">
            {editingFolder ? 'Edit Folder' : 'New Folder'}
          </h2>
        </div>
        <IconButton
          label="Close folder dialog"
          onClick={onClose}
          className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </IconButton>
      </div>

      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        <FormField
          label="Folder Name"
          labelClassName="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5"
          wrapperClassName=""
        >
          {(inputId) => (
            <>
              <input
                id={inputId}
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Classic Era, Animated, Spin-offs"
                autoFocus
                className="w-full px-3 py-2 rounded-xl bg-[var(--input-bg)] border border-[var(--input-border)] text-sm text-[var(--text-primary)]"
              />
              {error && (
                <p role="alert" className="mt-1.5 text-xs text-rose-400">
                  {error}
                </p>
              )}
            </>
          )}
        </FormField>

        <SelectField
          label="Parent Container"
          value={parentKey}
          onChange={(e) => setParentKey(e.target.value)}
          className="w-full px-3 py-2 rounded-xl bg-[var(--input-bg)] border border-[var(--input-border)] text-sm text-[var(--text-primary)]"
        >
          <option value="">Top Level (No Parent)</option>
          {availableBoardParents.length > 0 && (
            <optgroup label="Inside a Board">
              {availableBoardParents.map((item) => (
                <option key={`canvas:${item.canvas.id}`} value={`canvas:${item.canvas.id}`}>
                  {item.label}
                </option>
              ))}
            </optgroup>
          )}
          {availableFolderParents.length > 0 && (
            <optgroup label="Inside a Folder">
              {availableFolderParents.map((item) => (
                <option key={`folder:${item.folder.id}`} value={`folder:${item.folder.id}`}>
                  {item.label}
                </option>
              ))}
            </optgroup>
          )}
        </SelectField>

        <fieldset className="space-y-2">
          <legend className="text-xs font-semibold text-[var(--text-secondary)]">
            Folder Color
          </legend>
          <div className="flex flex-wrap gap-2">
            {COLOR_SWATCHES.map((swatch) => {
              const isSelected = color === swatch.value;
              return (
                <button
                  key={swatch.id}
                  type="button"
                  aria-label={`Color ${swatch.label}`}
                  aria-pressed={isSelected}
                  onClick={() => setColor(swatch.value)}
                  style={{ backgroundColor: swatch.value }}
                  className={`w-7 h-7 rounded-full flex items-center justify-center transition-transform ${
                    isSelected
                      ? 'ring-2 ring-offset-2 ring-offset-[var(--modal-bg)] ring-[var(--focus-ring)] scale-105'
                      : 'opacity-80 hover:opacity-100'
                  }`}
                >
                  {isSelected && <Check className="w-3.5 h-3.5 text-white drop-shadow" aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        </fieldset>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-light)]">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-xl bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] border border-[var(--border-light)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSaving}
            className="px-4 py-2 rounded-xl bg-[var(--accent)] hover:brightness-110 text-[var(--accent-fg)] text-xs font-bold shadow-sm transition-all disabled:opacity-60"
          >
            {editingFolder ? 'Save Folder' : 'Create Folder'}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
};

export interface CanvasMoveModalProps {
  isOpen: boolean;
  onClose: () => void;
  canvas: FranchiseCanvas | null;
  folders: CanvasFolder[];
  canvases: FranchiseCanvas[];
  onMove: (
    canvasId: string,
    target: { folderId?: string | null; parentCanvasId?: string | null }
  ) => Promise<void> | void;
}

export const CanvasMoveModal: React.FC<CanvasMoveModalProps> = ({
  isOpen,
  onClose,
  canvas,
  folders,
  canvases,
  onMove
}) => {
  const titleId = useId();
  const [mode, setMode] = useState<'folder' | 'board'>('folder');
  const [selectedFolderId, setSelectedFolderId] = useState<string>('');
  const [selectedParentCanvasId, setSelectedParentCanvasId] = useState<string>('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isOpen || !canvas) return;
    if (canvas.parentCanvasId) {
      setMode('board');
      setSelectedParentCanvasId(canvas.parentCanvasId);
      setSelectedFolderId('');
    } else {
      setMode('folder');
      setSelectedFolderId(canvas.folderId || '');
      setSelectedParentCanvasId('');
    }
  }, [isOpen, canvas]);

  const flattenedFolders = useMemo(() => {
    if (!canvas) return flattenFoldersForSelect(folders, undefined, canvases);
    return flattenFoldersForSelect(folders, undefined, canvases).filter(
      (item) =>
        !isDescendantEntity(folders, canvases, 'folder', item.folder.id, 'canvas', canvas.id)
    );
  }, [folders, canvases, canvas]);

  const availableParentBoards = useMemo(() => {
    if (!canvas) return [];
    return flattenTreeForSelect(folders, canvases).filter(
      (item) =>
        !isDescendantEntity(folders, canvases, 'canvas', item.canvas.id, 'canvas', canvas.id)
    );
  }, [folders, canvases, canvas]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canvas) return;
    if (mode === 'board' && !selectedParentCanvasId) return;

    setIsSaving(true);
    try {
      if (mode === 'board') {
        await onMove(canvas.id, { parentCanvasId: selectedParentCanvasId, folderId: null });
      } else {
        await onMove(canvas.id, { folderId: selectedFolderId || null, parentCanvasId: null });
      }
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <ModalDialog
      isOpen={isOpen && Boolean(canvas)}
      onClose={onClose}
      labelledBy={titleId}
      backdropClassName="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
      panelClassName="w-full max-w-md rounded-2xl bg-[var(--modal-bg)] border border-[var(--border-light)] shadow-2xl overflow-hidden"
    >
      <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-light)] bg-[var(--bg-secondary)]/80">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-[var(--accent)]/15 text-[var(--accent-text)] flex items-center justify-center shrink-0">
            <MoveRight className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 id={titleId} className="text-sm font-bold text-[var(--text-primary)] truncate">
              Move Board
            </h2>
            <p className="text-[11px] text-[var(--text-secondary)] truncate">{canvas?.name}</p>
          </div>
        </div>
        <IconButton
          label="Close move board dialog"
          onClick={onClose}
          className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </IconButton>
      </div>

      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        <div
          role="group"
          aria-label="Destination type"
          className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[var(--bg-tertiary)] border border-[var(--border-light)]"
        >
          <button
            type="button"
            aria-pressed={mode === 'folder'}
            onClick={() => setMode('folder')}
            className={`min-h-8 flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
              mode === 'folder'
                ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Folder className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Folder / Root</span>
          </button>
          <button
            type="button"
            aria-pressed={mode === 'board'}
            onClick={() => setMode('board')}
            disabled={availableParentBoards.length === 0}
            className={`min-h-8 flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all disabled:opacity-50 disabled:cursor-not-allowed ${
              mode === 'board'
                ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Network className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Sub-board of…</span>
          </button>
        </div>

        {mode === 'folder' ? (
          <SelectField
            label="Destination Folder"
            value={selectedFolderId}
            onChange={(e) => setSelectedFolderId(e.target.value)}
            className="w-full px-3 py-2 rounded-xl bg-[var(--input-bg)] border border-[var(--input-border)] text-sm text-[var(--text-primary)]"
          >
            <option value="">Top Level (No Folder)</option>
            {flattenedFolders.map((item) => (
              <option key={item.folder.id} value={item.folder.id}>
                {item.label}
              </option>
            ))}
          </SelectField>
        ) : (
          <SelectField
            label="Parent Board"
            value={selectedParentCanvasId}
            onChange={(e) => setSelectedParentCanvasId(e.target.value)}
            className="w-full px-3 py-2 rounded-xl bg-[var(--input-bg)] border border-[var(--input-border)] text-sm text-[var(--text-primary)]"
          >
            <option value="">Choose a parent board…</option>
            {availableParentBoards.map((item) => (
              <option key={item.canvas.id} value={item.canvas.id}>
                {item.label}
              </option>
            ))}
          </SelectField>
        )}

        <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
          {mode === 'board'
            ? 'This board will appear nested under the selected parent board as a sub-board. Cross-board bridges stay linked automatically.'
            : 'Choose a folder (or Top Level) as the primary home for this board.'}
        </p>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-light)]">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-xl bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] border border-[var(--border-light)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSaving || (mode === 'board' && !selectedParentCanvasId)}
            className="px-4 py-2 rounded-xl bg-[var(--accent)] hover:brightness-110 text-[var(--accent-fg)] text-xs font-bold shadow-sm transition-all disabled:opacity-50"
          >
            Move Board
          </button>
        </div>
      </form>
    </ModalDialog>
  );
};

export interface CanvasFocusViewModalProps {
  isOpen: boolean;
  onClose: () => void;
  boardName: string;
  nodes: CanvasNode[];
  editingFocusView?: CanvasFocusView | null;
  initialSelectedNodeIds?: string[];
  onSave: (view: CanvasFocusView) => Promise<void> | void;
  onDelete?: (viewId: string) => Promise<void> | void;
}

export const CanvasFocusViewModal: React.FC<CanvasFocusViewModalProps> = ({
  isOpen,
  onClose,
  boardName,
  nodes,
  editingFocusView,
  initialSelectedNodeIds = [],
  onSave,
  onDelete
}) => {
  const titleId = useId();
  const [name, setName] = useState('');
  const [color, setColor] = useState<string>(COLOR_SWATCHES[4].value);
  const [includeDirectCrossovers, setIncludeDirectCrossovers] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const selectableNodes = useMemo(
    () =>
      nodes
        .filter((n) => n.type !== 'groupNode' && n.data?.type !== 'group')
        .slice()
        .sort((a, b) => (a.data?.title || '').localeCompare(b.data?.title || '')),
    [nodes]
  );

  useEffect(() => {
    if (!isOpen) return;
    if (editingFocusView) {
      setName(editingFocusView.name || '');
      setColor(editingFocusView.color || COLOR_SWATCHES[4].value);
      setIncludeDirectCrossovers(Boolean(editingFocusView.includeDirectCrossovers));
      setSelectedIds(Array.isArray(editingFocusView.nodeIds) ? [...editingFocusView.nodeIds] : []);
    } else {
      setName('');
      setColor(COLOR_SWATCHES[4].value);
      setIncludeDirectCrossovers(false);
      setSelectedIds([...initialSelectedNodeIds]);
    }
    setQuery('');
    setError(null);
  }, [isOpen, editingFocusView, initialSelectedNodeIds]);

  const filteredNodes = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return selectableNodes;
    return selectableNodes.filter(
      (n) =>
        (n.data?.title || '').toLowerCase().includes(q) ||
        String(n.data?.year || '').includes(q)
    );
  }, [selectableNodes, query]);

  const toggleNodeId = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Please enter a name for this focus view.');
      return;
    }
    if (selectedIds.length === 0) {
      setError('Select at least one item to include in this focus view.');
      return;
    }
    setError(null);
    setIsSaving(true);
    try {
      const now = new Date().toISOString();
      const view: CanvasFocusView = {
        id: editingFocusView?.id || `focus_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: trimmed,
        color,
        nodeIds: Array.from(new Set(selectedIds)),
        includeDirectCrossovers,
        createdAt: editingFocusView?.createdAt || now,
        updatedAt: now
      };
      await onSave(view);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save focus view.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <ModalDialog
      isOpen={isOpen}
      onClose={onClose}
      labelledBy={titleId}
      backdropClassName="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
      panelClassName="w-full max-w-lg rounded-2xl bg-[var(--modal-bg)] border border-[var(--border-light)] shadow-2xl overflow-hidden flex flex-col max-h-[88vh]"
    >
      <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-light)] bg-[var(--bg-secondary)]/80 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-[var(--accent)]/15 text-[var(--accent-text)] flex items-center justify-center shrink-0">
            <Crosshair className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 id={titleId} className="text-sm font-bold text-[var(--text-primary)]">
              {editingFocusView ? 'Edit Focus View' : 'New Focus View'}
            </h2>
            <p className="text-[11px] text-[var(--text-secondary)] truncate">
              Slice of {boardName} (items can belong to multiple focus views)
            </p>
          </div>
        </div>
        <IconButton
          label="Close focus view dialog"
          onClick={onClose}
          className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </IconButton>
      </div>

      <form onSubmit={handleSubmit} className="flex-1 min-h-0 flex flex-col">
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <FormField
            label="Focus View Name"
            labelClassName="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5"
            wrapperClassName=""
          >
            {(inputId) => (
              <input
                id={inputId}
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Sub-Team Trilogy, Phase 1, Character Arc"
                autoFocus
                className="w-full px-3 py-2 rounded-xl bg-[var(--input-bg)] border border-[var(--input-border)] text-sm text-[var(--text-primary)]"
              />
            )}
          </FormField>

          <fieldset className="space-y-2">
            <legend className="text-xs font-semibold text-[var(--text-secondary)]">Accent Color</legend>
            <div className="flex flex-wrap gap-2">
              {COLOR_SWATCHES.map((swatch) => {
                const isSelected = color === swatch.value;
                return (
                  <button
                    key={swatch.id}
                    type="button"
                    aria-label={`Color ${swatch.label}`}
                    aria-pressed={isSelected}
                    onClick={() => setColor(swatch.value)}
                    style={{ backgroundColor: swatch.value }}
                    className={`w-6 h-6 rounded-full flex items-center justify-center transition-transform ${
                      isSelected
                        ? 'ring-2 ring-offset-2 ring-offset-[var(--modal-bg)] ring-[var(--focus-ring)] scale-105'
                        : 'opacity-80 hover:opacity-100'
                    }`}
                  >
                    {isSelected && <Check className="w-3 h-3 text-white drop-shadow" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeDirectCrossovers}
              onChange={(e) => setIncludeDirectCrossovers(e.target.checked)}
              className="rounded border-[var(--input-border)] accent-[var(--accent)]"
            />
            <span>Include directly connected 1-hop crossover neighbors by default</span>
          </label>

          {/* Item Multi-Select Checklist */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--text-secondary)]">
                Included Items ({selectedIds.length})
              </span>
              <div className="flex items-center gap-1.5 text-[11px]">
                {filteredNodes.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedIds((prev) =>
                        Array.from(new Set([...prev, ...filteredNodes.map((n) => n.id)]))
                      )
                    }
                    className="px-2 py-0.5 rounded-lg bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] border border-[var(--border-light)] text-[var(--text-primary)] font-semibold"
                  >
                    Select Visible
                  </button>
                )}
                {selectedIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedIds([])}
                    className="px-2 py-0.5 rounded-lg bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-semibold"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            <div className="relative">
              <Search
                className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none text-[var(--text-tertiary)]"
                aria-hidden="true"
              />
              <input
                type="text"
                aria-label="Filter board items for focus view"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter items by title or year…"
                className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-[var(--input-bg)] border border-[var(--input-border)] text-xs text-[var(--text-primary)]"
              />
            </div>

            <div className="max-h-52 overflow-y-auto space-y-1 pr-1">
              {filteredNodes.length === 0 ? (
                <p className="text-xs text-[var(--text-tertiary)] text-center py-4">
                  No matching items on this board.
                </p>
              ) : (
                filteredNodes.map((node) => {
                  const isChecked = selectedIds.includes(node.id);
                  return (
                    <button
                      key={node.id}
                      type="button"
                      onClick={() => toggleNodeId(node.id)}
                      className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl border text-left transition-colors ${
                        isChecked
                          ? 'bg-[var(--accent)]/12 border-[var(--accent)]'
                          : 'bg-[var(--bg-tertiary)]/50 border-[var(--border-light)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      {isChecked ? (
                        <CheckSquare className="w-4 h-4 text-[var(--accent-text)] shrink-0" aria-hidden="true" />
                      ) : (
                        <Square className="w-4 h-4 text-[var(--text-secondary)] shrink-0" aria-hidden="true" />
                      )}
                      <div className="min-w-0 flex-1 flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                          {node.data?.title || node.id}
                        </span>
                        <span className="text-[10px] text-[var(--text-tertiary)] shrink-0">
                          {node.data?.year || ''}
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {error && (
            <p role="alert" className="text-xs text-rose-400 font-medium">
              {error}
            </p>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 px-5 py-3.5 border-t border-[var(--border-light)] bg-[var(--bg-secondary)]/60 shrink-0">
          <div>
            {editingFocusView && onDelete && (
              <button
                type="button"
                onClick={async () => {
                  await onDelete(editingFocusView.id);
                  onClose();
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Delete</span>
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] border border-[var(--border-light)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="px-4 py-2 rounded-xl bg-[var(--accent)] hover:brightness-110 text-[var(--accent-fg)] text-xs font-bold shadow-sm transition-all disabled:opacity-60"
            >
              {editingFocusView ? 'Save Focus View' : 'Create Focus View'}
            </button>
          </div>
        </div>
      </form>
    </ModalDialog>
  );
};
