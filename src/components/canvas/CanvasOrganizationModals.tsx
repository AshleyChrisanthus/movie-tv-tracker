import React, { useState, useEffect, useMemo, useId } from 'react';
import { Folder, FolderPlus, MoveRight, Network, X, Check } from 'lucide-react';
import { ModalDialog } from '../ModalDialog';
import { IconButton } from '../ui/IconButton';
import { FormField } from '../ui/FormField';
import { SelectField } from '../ui/SelectField';
import {
  flattenFoldersForSelect,
  flattenTreeForSelect,
  isDescendantFolder,
  isDescendantCanvas
} from '../../utils/canvasHierarchy';
import type { CanvasFolder, FranchiseCanvas } from '../../types';

const FOLDER_COLOR_SWATCHES = [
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
  editingFolder?: CanvasFolder | null;
  initialParentFolderId?: string | null;
  onSave: (input: {
    id?: string;
    name: string;
    parentFolderId: string | null;
    color?: string;
  }) => Promise<void> | void;
}

export const CanvasFolderModal: React.FC<CanvasFolderModalProps> = ({
  isOpen,
  onClose,
  folders,
  editingFolder,
  initialParentFolderId = null,
  onSave
}) => {
  const titleId = useId();
  const [name, setName] = useState('');
  const [parentFolderId, setParentFolderId] = useState<string>('');
  const [color, setColor] = useState<string>(FOLDER_COLOR_SWATCHES[5].value);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setName(editingFolder?.name || '');
    setParentFolderId(editingFolder ? (editingFolder.parentFolderId || '') : (initialParentFolderId || ''));
    setColor(editingFolder?.color || FOLDER_COLOR_SWATCHES[5].value);
    setError(null);
  }, [isOpen, editingFolder, initialParentFolderId]);

  const availableParents = useMemo(() => {
    const flattened = flattenFoldersForSelect(folders);
    if (!editingFolder) return flattened;
    return flattened.filter(
      (item) => !isDescendantFolder(folders, item.folder.id, editingFolder.id)
    );
  }, [folders, editingFolder]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Please enter a folder name.');
      return;
    }
    setError(null);
    setIsSaving(true);
    try {
      await onSave({
        ...(editingFolder ? { id: editingFolder.id } : {}),
        name: trimmed,
        parentFolderId: parentFolderId || null,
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
                placeholder="e.g. Main Continuity, Spin-offs, Phase 1"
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
          label="Parent Folder"
          value={parentFolderId}
          onChange={(e) => setParentFolderId(e.target.value)}
          className="w-full px-3 py-2 rounded-xl bg-[var(--input-bg)] border border-[var(--input-border)] text-sm text-[var(--text-primary)]"
        >
          <option value="">Top Level (No Parent Folder)</option>
          {availableParents.map((item) => (
            <option key={item.folder.id} value={item.folder.id}>
              {item.label}
            </option>
          ))}
        </SelectField>

        <fieldset className="space-y-2">
          <legend className="text-xs font-semibold text-[var(--text-secondary)]">
            Folder Color
          </legend>
          <div className="flex flex-wrap gap-2">
            {FOLDER_COLOR_SWATCHES.map((swatch) => {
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
                    isSelected ? 'ring-2 ring-offset-2 ring-offset-[var(--modal-bg)] ring-[var(--focus-ring)] scale-105' : 'opacity-80 hover:opacity-100'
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

  const flattenedFolders = useMemo(() => flattenFoldersForSelect(folders), [folders]);

  const availableParentBoards = useMemo(() => {
    if (!canvas) return [];
    return flattenTreeForSelect(folders, canvases).filter(
      (item) => !isDescendantCanvas(canvases, item.canvas.id, canvas.id)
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
            <p className="text-[11px] text-[var(--text-secondary)] truncate">
              {canvas?.name}
            </p>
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
        <div role="group" aria-label="Destination type" className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[var(--bg-tertiary)] border border-[var(--border-light)]">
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
            ? 'This board will appear nested under the selected parent board as a sub-board. Any cross-board bridges stay linked automatically.'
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
