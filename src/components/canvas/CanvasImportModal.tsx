import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  X,
  Upload,
  FileJson,
  GitMerge,
  FolderPlus,
  AlertCircle,
  CheckCircle2
} from 'lucide-react';
import {
  parseCanvasImportJson,
  mergeCanvasGraphs,
  type ParsedCanvasImport
} from '../../utils/canvasTransfer';
import type { CanvasEdge, CanvasNode } from '../../types';

export interface CanvasImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeCanvasName?: string;
  existingNodes: CanvasNode[];
  existingEdges: CanvasEdge[];
  onImportAsNewBoard: (parsed: ParsedCanvasImport) => void;
  onMergeIntoCurrentBoard: (parsed: ParsedCanvasImport, autoLayout: boolean) => void;
}

export const CanvasImportModal: React.FC<CanvasImportModalProps> = ({
  isOpen,
  onClose,
  activeCanvasName,
  existingNodes,
  existingEdges,
  onImportAsNewBoard,
  onMergeIntoCurrentBoard
}) => {
  const [rawJson, setRawJson] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);
  const [autoLayoutOnMerge, setAutoLayoutOnMerge] = useState(true);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const { parsed, error } = useMemo<{ parsed: ParsedCanvasImport | null; error: string | null }>(() => {
    if (!rawJson.trim()) return { parsed: null, error: null };
    try {
      return { parsed: parseCanvasImportJson(rawJson), error: null };
    } catch (err) {
      return {
        parsed: null,
        error: err instanceof Error ? err.message : 'Unable to parse canvas JSON.'
      };
    }
  }, [rawJson]);

  const previewCounts = useMemo(() => {
    if (!parsed) return null;
    let movies = 0;
    let tv = 0;
    let books = 0;
    let groups = 0;

    for (const node of parsed.nodes) {
      if (node.type === 'groupNode' || node.data?.type === 'group') {
        groups++;
      } else if (node.data?.type === 'tv') {
        tv++;
      } else if (node.data?.type === 'book') {
        books++;
      } else {
        movies++;
      }
    }

    const mergePreview = mergeCanvasGraphs(
      existingNodes,
      existingEdges,
      parsed,
      activeCanvasName
    );

    return {
      movies,
      tv,
      books,
      groups,
      edges: parsed.edges.length,
      mergeStats: mergePreview.stats
    };
  }, [parsed, existingNodes, existingEdges, activeCanvasName]);

  if (!isOpen) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    const text = await file.text();
    setRawJson(text);
    e.target.value = '';
  };

  const resetAndClose = () => {
    setRawJson('');
    setFileName(null);
    onClose();
  };

  const handleNewBoard = () => {
    if (!parsed) return;
    onImportAsNewBoard(parsed);
    resetAndClose();
  };

  const handleMerge = () => {
    if (!parsed) return;
    onMergeIntoCurrentBoard(parsed, autoLayoutOnMerge);
    resetAndClose();
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) resetAndClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs animate-in fade-in duration-200"
    >
      <div className="w-full max-w-2xl bg-[var(--bg-secondary)] border border-[var(--border-light)] rounded-3xl shadow-2xl flex flex-col max-h-[88vh] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between p-5 border-b border-[var(--border-light)]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-2xl bg-[var(--accent)]/15 text-[var(--accent)] flex items-center justify-center">
              <FileJson className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-[var(--text-primary)]">Import Franchise Canvas JSON</h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Load a standalone board or merge a universe with automatic crossover deduplication
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            className="p-2 rounded-xl bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-all"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* File Upload Row */}
          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-2xl bg-[var(--bg-tertiary)]/70 border border-dashed border-[var(--border-light)]">
            <div className="flex items-center gap-2.5 min-w-0">
              <Upload className="w-4 h-4 text-[var(--accent)] shrink-0" />
              <span className="text-xs font-medium text-[var(--text-primary)] truncate">
                {fileName ? `Loaded: ${fileName}` : 'Upload a .json canvas file or paste JSON below'}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {rawJson && (
                <button
                  type="button"
                  onClick={() => {
                    setRawJson('');
                    setFileName(null);
                  }}
                  className="px-2.5 py-1.5 rounded-xl text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors"
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--card-bg)] hover:bg-[var(--bg-hover)] border border-[var(--border-light)] text-xs font-bold text-[var(--text-primary)] transition-all"
              >
                <Upload className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span>Choose .json File</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleFileChange}
                className="hidden"
              />
            </div>
          </div>

          {/* Raw JSON Paste Input */}
          <div>
            <label className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
              Canvas JSON Payload
            </label>
            <textarea
              value={rawJson}
              onChange={(e) => {
                setRawJson(e.target.value);
                if (!e.target.value) setFileName(null);
              }}
              placeholder='{"schemaVersion":1,"app":"BingeLog","canvas":{"name":"Marvel Cinematic Universe","nodes":[...],"edges":[...]}}'
              rows={7}
              className="w-full p-3 rounded-2xl bg-[var(--input-bg)] border border-[var(--input-border)] focus:border-[var(--accent)] focus:outline-none text-xs font-mono text-[var(--text-primary)] resize-y"
            />
          </div>

          {/* Error Banner */}
          {error && (
            <div className="flex items-start gap-2.5 p-3 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-400">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Validated Preview Card */}
          {parsed && previewCounts && (
            <div className="p-4 rounded-2xl bg-[var(--bg-tertiary)] border border-[var(--border-light)] space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <h3 className="text-sm font-bold text-[var(--text-primary)]">{parsed.name}</h3>
                  </div>
                  {parsed.description && (
                    <p className="text-xs text-[var(--text-secondary)] mt-1">{parsed.description}</p>
                  )}
                </div>
                <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-[var(--accent)]/15 text-[var(--accent)] shrink-0">
                  {parsed.nodes.length} nodes • {previewCounts.edges} links
                </span>
              </div>

              <div className="flex flex-wrap gap-2 text-[11px] font-semibold text-[var(--text-secondary)]">
                {previewCounts.movies > 0 && (
                  <span className="px-2.5 py-1 rounded-lg bg-[var(--card-bg)] border border-[var(--border-light)]">
                    {previewCounts.movies} Movies
                  </span>
                )}
                {previewCounts.tv > 0 && (
                  <span className="px-2.5 py-1 rounded-lg bg-[var(--card-bg)] border border-[var(--border-light)]">
                    {previewCounts.tv} TV Shows
                  </span>
                )}
                {previewCounts.books > 0 && (
                  <span className="px-2.5 py-1 rounded-lg bg-[var(--card-bg)] border border-[var(--border-light)]">
                    {previewCounts.books} Books
                  </span>
                )}
                {previewCounts.groups > 0 && (
                  <span className="px-2.5 py-1 rounded-lg bg-[var(--card-bg)] border border-[var(--border-light)]">
                    {previewCounts.groups} Era/Phase Groups
                  </span>
                )}
              </div>

              {/* Live Crossover Merge Preview */}
              {activeCanvasName && (
                <div className="pt-2.5 border-t border-[var(--border-light)] space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[var(--text-secondary)]">
                      If merged into <strong className="text-[var(--text-primary)]">{activeCanvasName}</strong>:
                    </span>
                    <span className="font-bold text-[var(--accent)]">
                      +{previewCounts.mergeStats.addedNodes} new • {previewCounts.mergeStats.mergedBridgeNodes} crossover bridge{previewCounts.mergeStats.mergedBridgeNodes === 1 ? '' : 's'}
                    </span>
                  </div>

                  {previewCounts.mergeStats.bridgeTitles.length > 0 && (
                    <div className="p-2.5 rounded-xl bg-fuchsia-500/10 border border-fuchsia-500/30 text-[11px] text-fuchsia-300">
                      <span className="font-bold">Shared Bridge Nodes detected: </span>
                      <span>{previewCounts.mergeStats.bridgeTitles.join(', ')}</span>
                    </div>
                  )}

                  <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer select-none pt-1">
                    <input
                      type="checkbox"
                      checked={autoLayoutOnMerge}
                      onChange={(e) => setAutoLayoutOnMerge(e.target.checked)}
                      className="rounded border-[var(--border-light)] accent-[var(--accent)]"
                    />
                    <span>Auto-arrange timeline layout after merging</span>
                  </label>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-end gap-2.5 p-5 border-t border-[var(--border-light)] bg-[var(--bg-primary)]/40">
          <button
            type="button"
            onClick={resetAndClose}
            className="px-4 py-2 rounded-xl bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-all"
          >
            Cancel
          </button>

          <button
            type="button"
            disabled={!parsed}
            onClick={handleNewBoard}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--card-bg)] hover:bg-[var(--bg-hover)] disabled:opacity-40 disabled:pointer-events-none border border-[var(--border-light)] text-xs font-bold text-[var(--text-primary)] transition-all"
          >
            <FolderPlus className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>Import as New Board</span>
          </button>

          <button
            type="button"
            disabled={!parsed || !activeCanvasName}
            onClick={handleMerge}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--accent)] hover:brightness-110 disabled:opacity-40 disabled:pointer-events-none text-white text-xs font-bold shadow-md shadow-[var(--accent)]/25 transition-all active:scale-95"
          >
            <GitMerge className="w-3.5 h-3.5" />
            <span>Merge into Current Board</span>
          </button>
        </div>
      </div>
    </div>
  );
};
