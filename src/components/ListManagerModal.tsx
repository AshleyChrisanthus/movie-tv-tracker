import React, { useState, useId } from 'react';
import { X, FolderPlus, Trash2, Folder, Tag, Plus } from 'lucide-react';
import { saveCustomList, deleteCustomList } from '../db';
import type { CustomList, MediaItem } from '../types';
import { ModalDialog } from './ModalDialog';
import { IconButton } from './ui/IconButton';
import { FormField } from './ui/FormField';

export interface ListManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  customLists: CustomList[];
  mediaList: MediaItem[];
  onListsChanged: () => void;
}

const PRESET_COLORS = [
  { hex: '#3b82f6', name: 'Blue' },
  { hex: '#10b981', name: 'Emerald' },
  { hex: '#f59e0b', name: 'Amber' },
  { hex: '#ef4444', name: 'Red' },
  { hex: '#8b5cf6', name: 'Purple' },
  { hex: '#ec4899', name: 'Pink' },
  { hex: '#06b6d4', name: 'Cyan' },
  { hex: '#84cc16', name: 'Lime' }
];

export default function ListManagerModal({
  isOpen,
  onClose,
  customLists,
  mediaList,
  onListsChanged
}: ListManagerModalProps): React.JSX.Element | null {
  const titleId = useId();
  const [newListName, setNewListName] = useState<string>('');
  const [selectedColor, setSelectedColor] = useState<string>(PRESET_COLORS[0].hex);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  if (!isOpen) return null;

  const handleCreateList = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newListName.trim()) return;

    setIsSubmitting(true);
    try {
      await saveCustomList({
        name: newListName.trim(),
        color: selectedColor
      });
      setNewListName('');
      onListsChanged();
    } catch (err) {
      console.error('Failed to create list:', err);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteList = async (listId: string, listName: string) => {
    if (confirm(`Delete list "${listName}"? Items will remain in your library.`)) {
      await deleteCustomList(listId);
      onListsChanged();
    }
  };

  return (
    <ModalDialog
      isOpen={isOpen}
      onClose={onClose}
      labelledBy={titleId}
      backdropClassName="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/65 backdrop-blur-md overflow-y-auto animate-fadeIn"
      panelClassName="relative w-full max-w-md bg-[var(--card-bg)] border border-[var(--border-light)] rounded-2xl shadow-2xl overflow-hidden my-auto"
    >
      {/* Header */}
      <div className="p-4 border-b border-[var(--border-light)] bg-[var(--bg-primary)] flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-[var(--accent-bg)] text-[var(--accent-text)]">
            <Folder className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <h2 id={titleId} className="text-base font-bold text-[var(--text-primary)]">
              Manage Folders & Lists
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Organize your shows and movies into custom collections
            </p>
          </div>
        </div>

        <IconButton
          label="Close folder manager"
          onClick={onClose}
          className="p-1.5 rounded-lg bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </IconButton>
      </div>

      {/* Create New List Form */}
      <form onSubmit={handleCreateList} className="p-4 border-b border-[var(--border-light)] bg-[var(--bg-secondary)] space-y-3">
        <FormField
          label="Create New Folder / List"
          labelClassName="block text-xs font-semibold text-[var(--text-secondary)]"
        >
          {(inputId) => (
            <div className="flex gap-2">
              <input
                id={inputId}
                type="text"
                required
                value={newListName}
                onChange={(e) => setNewListName(e.target.value)}
                placeholder="e.g. Halloween Favorites, Anime, Must Watch..."
                className="flex-1 px-3 py-2 bg-[var(--input-bg)] border border-[var(--input-border)] rounded-xl text-xs text-[var(--text-primary)] placeholder-[var(--text-secondary)] focus:border-[var(--input-focus)]"
              />
              <button
                type="submit"
                disabled={isSubmitting || !newListName.trim()}
                className="px-3 py-2 rounded-xl bg-[var(--accent)] hover:brightness-110 text-[var(--accent-fg)] text-xs font-bold transition-all disabled:opacity-50 flex items-center gap-1.5 shrink-0"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Add</span>
              </button>
            </div>
          )}
        </FormField>

        {/* Color tag picker */}
        <div role="group" aria-label="Folder color" className="flex items-center gap-1.5 pt-1">
          <span className="text-[11px] text-[var(--text-secondary)] mr-1">Color:</span>
          {PRESET_COLORS.map(color => (
            <button
              key={color.hex}
              type="button"
              onClick={() => setSelectedColor(color.hex)}
              aria-label={`Select ${color.name} folder color`}
              aria-pressed={selectedColor === color.hex}
              title={color.name}
              style={{ backgroundColor: color.hex }}
              className={`w-6 h-6 rounded-full transition-transform ${selectedColor === color.hex ? 'ring-2 ring-white scale-110' : 'hover:scale-105'}`}
            />
          ))}
        </div>
      </form>

      {/* Existing Lists */}
      <div className="p-4 space-y-2 max-h-72 overflow-y-auto">
        {customLists.length === 0 ? (
          <div className="text-center py-6 text-xs text-[var(--text-secondary)]">
            No custom lists yet. Create your first folder above!
          </div>
        ) : (
          customLists.map(list => {
            const itemCount = mediaList.filter(item => item.lists && item.lists.includes(list.name)).length;

            return (
              <div
                key={list.id}
                className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-light)] hover:border-[var(--accent)] transition-all"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className="w-3 h-3 rounded-full shrink-0"
                    style={{ backgroundColor: list.color || '#3b82f6' }}
                  />
                  <span className="font-semibold text-xs text-[var(--text-primary)] truncate">
                    {list.name}
                  </span>
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--bg-tertiary)] text-[var(--text-secondary)] font-mono">
                    {itemCount} {itemCount === 1 ? 'item' : 'items'}
                  </span>
                </div>

                <IconButton
                  label={`Delete "${list.name}" list`}
                  onClick={() => handleDeleteList(list.id, list.name)}
                  className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/10 transition-colors shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </IconButton>
              </div>
            );
          })
        )}
      </div>

      {/* Footer */}
      <div className="p-3 border-t border-[var(--border-light)] bg-[var(--bg-primary)] flex justify-end">
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-1.5 rounded-xl bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] text-xs font-semibold transition-all"
        >
          Done
        </button>
      </div>
    </ModalDialog>
  );
}
