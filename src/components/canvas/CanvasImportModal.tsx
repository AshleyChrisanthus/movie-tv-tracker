import React, { useState, useMemo, useRef, useId } from 'react';
import {
  X,
  Upload,
  FileJson,
  GitMerge,
  FolderPlus,
  AlertCircle,
  CheckCircle2,
  Search,
  Layers,
  CheckSquare,
  Square
} from 'lucide-react';
import {
  parseCanvasImportJson,
  mergeCanvasGraphs,
  mergeMultipleCanvasGraphs,
  type ParsedCanvasImport
} from '../../utils/canvasTransfer';
import {
  isCanvasOrganizationJson,
  parseCanvasOrganizationJson,
  getCanvasLocationLabel
} from '../../utils/canvasHierarchy';
import type {
  CanvasEdge,
  CanvasFolder,
  CanvasNode,
  CanvasOrganizationPayload,
  FranchiseCanvas
} from '../../types';
import { ModalDialog } from '../ModalDialog';
import { IconButton } from '../ui/IconButton';
import { FormField } from '../ui/FormField';

export interface CanvasImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeCanvasId?: string;
  activeCanvasName?: string;
  availableBoards?: FranchiseCanvas[];
  folders?: CanvasFolder[];
  existingNodes: CanvasNode[];
  existingEdges: CanvasEdge[];
  onImportAsNewBoard: (parsed: ParsedCanvasImport) => void;
  onMergeIntoCurrentBoard: (parsed: ParsedCanvasImport, autoLayout: boolean) => void;
  onMergeMultipleIntoCurrentBoard?: (boards: ParsedCanvasImport[], autoLayout: boolean) => void;
  onImportOrganization?: (payload: CanvasOrganizationPayload) => Promise<void> | void;
}

export const CanvasImportModal: React.FC<CanvasImportModalProps> = ({
  isOpen,
  onClose,
  activeCanvasId,
  activeCanvasName,
  availableBoards = [],
  folders = [],
  existingNodes,
  existingEdges,
  onImportAsNewBoard,
  onMergeIntoCurrentBoard,
  onMergeMultipleIntoCurrentBoard,
  onImportOrganization
}) => {
  const titleId = useId();
  const [mode, setMode] = useState<'json' | 'saved'>('json');
  const [rawJson, setRawJson] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);
  const [savedSearch, setSavedSearch] = useState('');
  const [selectedBoardIds, setSelectedBoardIds] = useState<string[]>([]);
  const [autoLayoutOnMerge, setAutoLayoutOnMerge] = useState(true);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const { parsed, orgPayload, error } = useMemo<{
    parsed: ParsedCanvasImport | null;
    orgPayload: CanvasOrganizationPayload | null;
    error: string | null;
  }>(() => {
    if (!rawJson.trim()) return { parsed: null, orgPayload: null, error: null };
    if (isCanvasOrganizationJson(rawJson)) {
      try {
        return {
          parsed: null,
          orgPayload: parseCanvasOrganizationJson(rawJson),
          error: null
        };
      } catch (err) {
        return {
          parsed: null,
          orgPayload: null,
          error: err instanceof Error ? err.message : 'Unable to parse organization layout JSON.'
        };
      }
    }
    try {
      return { parsed: parseCanvasImportJson(rawJson), orgPayload: null, error: null };
    } catch (err) {
      return {
        parsed: null,
        orgPayload: null,
        error: err instanceof Error ? err.message : 'Unable to parse canvas JSON.'
      };
    }
  }, [rawJson]);

  const otherBoards = useMemo(
    () => availableBoards.filter((b) => b.id !== activeCanvasId),
    [availableBoards, activeCanvasId]
  );

  const savedBoardEntries = useMemo(() => {
    if (!isOpen || mode !== 'saved') return [];
    const mapped = otherBoards.map((board) => {
      const asParsed: ParsedCanvasImport = {
        name: board.name,
        ...(board.description ? { description: board.description } : {}),
        nodes: board.nodes || [],
        edges: board.edges || [],
        ...(board.viewport ? { viewport: board.viewport } : {})
      };
      const mergePreview = mergeCanvasGraphs(
        existingNodes,
        existingEdges,
        asParsed,
        activeCanvasName
      );
      return {
        board,
        asParsed,
        locationLabel: getCanvasLocationLabel(board, folders, availableBoards),
        mergeStats: mergePreview.stats
      };
    });

    return mapped.sort((a, b) => {
      const bDiff = b.mergeStats.mergedBridgeNodes - a.mergeStats.mergedBridgeNodes;
      if (bDiff !== 0) return bDiff;
      return a.board.name.localeCompare(b.board.name);
    });
  }, [isOpen, mode, otherBoards, folders, availableBoards, existingNodes, existingEdges, activeCanvasName]);

  const filteredSavedBoards = useMemo(() => {
    const q = savedSearch.trim().toLowerCase();
    if (!q) return savedBoardEntries;
    return savedBoardEntries.filter(
      (entry) =>
        entry.board.name.toLowerCase().includes(q) ||
        entry.locationLabel.toLowerCase().includes(q) ||
        entry.mergeStats.bridgeTitles.some((t) => t.toLowerCase().includes(q))
    );
  }, [savedBoardEntries, savedSearch]);

  const selectedSavedEntries = useMemo(
    () =>
      selectedBoardIds
        .map((id) => savedBoardEntries.find((e) => e.board.id === id))
        .filter((e): e is (typeof savedBoardEntries)[number] => Boolean(e)),
    [savedBoardEntries, selectedBoardIds]
  );

  const selectedSavedParsed = useMemo(
    () => selectedSavedEntries.map((e) => e.asParsed),
    [selectedSavedEntries]
  );

  const filteredBridgedIds = useMemo(
    () =>
      filteredSavedBoards
        .filter((e) => e.mergeStats.mergedBridgeNodes > 0)
        .map((e) => e.board.id),
    [filteredSavedBoards]
  );

  const filteredAllIds = useMemo(
    () => filteredSavedBoards.map((e) => e.board.id),
    [filteredSavedBoards]
  );

  const toggleBoardSelection = (boardId: string) => {
    setSelectedBoardIds((prev) =>
      prev.includes(boardId) ? prev.filter((id) => id !== boardId) : [...prev, boardId]
    );
  };

  const previewCounts = useMemo(() => {
    const targetBoards: ParsedCanvasImport[] =
      mode === 'saved' ? selectedSavedParsed : parsed ? [parsed] : [];
    if (targetBoards.length === 0) return null;

    let totalNodes = 0;
    let totalEdges = 0;
    let movies = 0;
    let tv = 0;
    let books = 0;
    let groups = 0;

    for (const board of targetBoards) {
      totalNodes += board.nodes.length;
      totalEdges += board.edges.length;
      for (const node of board.nodes) {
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
    }

    const mergePreview =
      targetBoards.length === 1 && mode === 'saved' && selectedSavedEntries.length === 1
        ? { stats: selectedSavedEntries[0].mergeStats }
        : mergeMultipleCanvasGraphs(existingNodes, existingEdges, targetBoards, activeCanvasName);

    const headline =
      targetBoards.length === 1
        ? targetBoards[0].name
        : `${targetBoards.length} boards selected`;
    const description = targetBoards.length === 1 ? targetBoards[0].description : undefined;

    return {
      headline,
      description,
      boardCount: targetBoards.length,
      selectedEntries: mode === 'saved' ? selectedSavedEntries : [],
      totalNodes,
      movies,
      tv,
      books,
      groups,
      edges: totalEdges,
      mergeStats: mergePreview.stats
    };
  }, [mode, parsed, selectedSavedParsed, selectedSavedEntries, existingNodes, existingEdges, activeCanvasName]);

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
    setMode('json');
    setRawJson('');
    setFileName(null);
    setSavedSearch('');
    setSelectedBoardIds([]);
    onClose();
  };

  const handleNewBoard = () => {
    if (!parsed || mode !== 'json') return;
    onImportAsNewBoard(parsed);
    resetAndClose();
  };

  const canMerge =
    Boolean(activeCanvasName) &&
    (mode === 'saved' ? selectedSavedParsed.length > 0 : Boolean(parsed));

  const handleMerge = () => {
    if (!canMerge) return;
    if (mode === 'saved') {
      if (selectedSavedParsed.length === 1) {
        onMergeIntoCurrentBoard(selectedSavedParsed[0], autoLayoutOnMerge);
      } else if (onMergeMultipleIntoCurrentBoard) {
        onMergeMultipleIntoCurrentBoard(selectedSavedParsed, autoLayoutOnMerge);
      } else {
        for (const board of selectedSavedParsed) {
          onMergeIntoCurrentBoard(board, autoLayoutOnMerge);
        }
      }
    } else if (parsed) {
      onMergeIntoCurrentBoard(parsed, autoLayoutOnMerge);
    }
    resetAndClose();
  };

  return (
    <ModalDialog
      isOpen={isOpen}
      onClose={resetAndClose}
      labelledBy={titleId}
      backdropClassName="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs animate-in fade-in duration-200"
      panelClassName="w-full max-w-2xl bg-[var(--bg-secondary)] border border-[var(--border-light)] rounded-3xl shadow-2xl flex flex-col max-h-[88vh] overflow-hidden"
    >
      {/* Header */}
      <div className="flex items-center justify-between p-5 border-b border-[var(--border-light)]">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-2xl bg-[var(--accent)]/15 text-[var(--accent-text)] flex items-center justify-center">
            <FileJson className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <h2 id={titleId} className="text-lg font-bold text-[var(--text-primary)]">Import Franchise Canvas JSON</h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Load a standalone board or merge a universe with automatic crossover deduplication
            </p>
          </div>
        </div>
        <IconButton
          label="Close canvas import modal"
          onClick={resetAndClose}
          className="p-2 rounded-xl bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-all"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </IconButton>
      </div>

        {/* Mode Tabs (Import JSON vs Merge Saved Board) */}
        {otherBoards.length > 0 && (
          <div className="px-5 pt-3 flex items-center gap-2 border-b border-[var(--border-light)] bg-[var(--bg-primary)]/30">
            <button
              type="button"
              onClick={() => setMode('json')}
              className={`flex items-center gap-1.5 px-3 py-2 text-xs font-bold border-b-2 transition-colors ${
                mode === 'json'
                  ? 'border-[var(--accent)] text-[var(--text-primary)]'
                  : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <FileJson className="w-3.5 h-3.5" />
              <span>Import JSON</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('saved')}
              className={`flex items-center gap-1.5 px-3 py-2 text-xs font-bold border-b-2 transition-colors ${
                mode === 'saved'
                  ? 'border-[var(--accent)] text-[var(--text-primary)]'
                  : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Merge Saved Board ({otherBoards.length})</span>
            </button>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {mode === 'json' ? (
            <>
              {/* File Upload Row */}
              <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-2xl bg-[var(--bg-tertiary)]/70 border border-dashed border-[var(--border-light)]">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Upload className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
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
                    <Upload className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                    <span>Choose .json File</span>
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    aria-label="Choose .json canvas file"
                    accept=".json,application/json"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </div>
              </div>

              {/* Raw JSON Paste Input */}
              <FormField
                label="Canvas JSON Payload"
                labelClassName="block text-xs font-bold text-[var(--text-secondary)] mb-1.5"
                wrapperClassName=""
              >
                {(id) => (
                  <textarea
                    id={id}
                    value={rawJson}
                    onChange={(e) => {
                      setRawJson(e.target.value);
                      if (!e.target.value) setFileName(null);
                    }}
                    placeholder='{"schemaVersion":1,"app":"BingeLog","canvas":{"name":"Marvel Cinematic Universe","nodes":[...],"edges":[...]}}'
                    rows={7}
                    className="w-full p-3 rounded-2xl bg-[var(--input-bg)] border border-[var(--input-border)] focus:border-[var(--accent)] text-xs font-mono text-[var(--text-primary)] resize-y"
                  />
                )}
              </FormField>

              {/* Error Banner */}
              {error && (
                <div className="flex items-start gap-2.5 p-3 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-400">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}
            </>
          ) : (
            <div className="space-y-3">
              {/* Saved Board Filter & Quick Select Controls */}
              <div className="space-y-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[var(--text-secondary)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                  <input
                    type="text"
                    aria-label="Filter saved boards by universe or bridge title"
                    value={savedSearch}
                    onChange={(e) => setSavedSearch(e.target.value)}
                    placeholder="Filter saved boards by universe or bridge title (e.g. Deadpool)..."
                    className="w-full pl-8 pr-3 py-2 rounded-xl bg-[var(--input-bg)] border border-[var(--input-border)] focus:border-[var(--accent)] text-xs text-[var(--text-primary)]"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="text-[var(--text-secondary)] font-medium">
                    Click one or more boards to batch-merge
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {filteredBridgedIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedBoardIds((prev) =>
                            Array.from(new Set([...prev, ...filteredBridgedIds]))
                          )
                        }
                        className="px-2.5 py-1 rounded-lg bg-fuchsia-500/15 hover:bg-fuchsia-500/25 text-fuchsia-300 border border-fuchsia-500/30 font-bold transition-colors"
                      >
                        Select Bridges ({filteredBridgedIds.length})
                      </button>
                    )}
                    {filteredAllIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedBoardIds((prev) =>
                            Array.from(new Set([...prev, ...filteredAllIds]))
                          )
                        }
                        className="px-2.5 py-1 rounded-lg bg-[var(--card-bg)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-light)] font-semibold transition-colors"
                      >
                        Select All
                      </button>
                    )}
                    {selectedBoardIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedBoardIds([])}
                        className="px-2.5 py-1 rounded-lg bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-semibold transition-colors"
                      >
                        Clear ({selectedBoardIds.length})
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Selectable Saved Boards List */}
              <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                {filteredSavedBoards.length === 0 ? (
                  <p className="text-xs text-[var(--text-secondary)] text-center py-6">
                    No matching saved boards found.
                  </p>
                ) : (
                  filteredSavedBoards.map(({ board, locationLabel, mergeStats }) => {
                    const isSelected = selectedBoardIds.includes(board.id);
                    const bridgeCount = mergeStats.mergedBridgeNodes;
                    return (
                      <button
                        key={board.id}
                        type="button"
                        onClick={() => toggleBoardSelection(board.id)}
                        className={`w-full text-left p-3 rounded-2xl border transition-all flex items-center justify-between gap-3 ${
                          isSelected
                            ? 'bg-[var(--accent)]/12 border-[var(--accent)] shadow-xs'
                            : 'bg-[var(--bg-tertiary)]/60 border-[var(--border-light)] hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {isSelected ? (
                            <CheckSquare className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                          ) : (
                            <Square className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
                          )}
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-[var(--text-primary)] truncate">
                              {board.name}
                            </div>
                            <div className="text-[11px] text-[var(--text-secondary)] truncate mt-0.5 flex flex-wrap items-center gap-x-1.5">
                              {locationLabel !== 'Top Level' && (
                                <span className="px-1.5 py-0.2 rounded bg-[var(--card-bg)] border border-[var(--border-light)] text-[10px] font-semibold text-[var(--text-secondary)]">
                                  {locationLabel}
                                </span>
                              )}
                              <span>
                                {(board.nodes || []).length} node{(board.nodes || []).length === 1 ? '' : 's'}
                                {bridgeCount > 0 && mergeStats.bridgeTitles.length > 0
                                  ? ` • Bridges: ${mergeStats.bridgeTitles.slice(0, 2).join(', ')}${mergeStats.bridgeTitles.length > 2 ? '…' : ''}`
                                  : ''}
                              </span>
                            </div>
                          </div>
                        </div>
                        {bridgeCount > 0 ? (
                          <span className="shrink-0 px-2.5 py-1 rounded-full text-[11px] font-bold bg-fuchsia-500/15 text-fuchsia-300 border border-fuchsia-500/30">
                            Bridge • {bridgeCount}
                          </span>
                        ) : (
                          <span className="shrink-0 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[var(--card-bg)] text-[var(--text-secondary)] border border-[var(--border-light)]">
                            Standalone
                          </span>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* Organization Layout Preview Card */}
          {mode === 'json' && orgPayload && (
            <div className="p-4 rounded-2xl bg-[var(--bg-tertiary)] border border-emerald-500/40 space-y-2">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                  <h3 className="text-sm font-bold text-[var(--text-primary)] truncate">
                    Board Organization Layout
                  </h3>
                </div>
                <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 shrink-0">
                  {(orgPayload.folders || []).length} folders • {orgPayload.assignments.length} assignments
                  {(() => {
                    const totalFocus = orgPayload.assignments.reduce(
                      (sum, a) => sum + (Array.isArray(a.focusViews) ? a.focusViews.length : 0),
                      0
                    );
                    return totalFocus > 0 ? ` • ${totalFocus} focus views` : '';
                  })()}
                </span>
              </div>
              <p className="text-xs text-[var(--text-secondary)]">
                Creates any missing folders and moves matching saved boards into their assigned folders or sub-boards without altering nodes, edges, or watch progress.
              </p>
            </div>
          )}

          {/* Validated Preview Card */}
          {previewCounts && (
            <div className="p-4 rounded-2xl bg-[var(--bg-tertiary)] border border-[var(--border-light)] space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <h3 className="text-sm font-bold text-[var(--text-primary)] truncate">
                      {previewCounts.headline}
                    </h3>
                  </div>
                  {previewCounts.description && (
                    <p className="text-xs text-[var(--text-secondary)] mt-1">{previewCounts.description}</p>
                  )}
                </div>
                <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-[var(--accent)]/15 text-[var(--accent-text)] shrink-0">
                  {previewCounts.totalNodes} nodes • {previewCounts.edges} links
                </span>
              </div>

              {previewCounts.boardCount > 1 && previewCounts.selectedEntries.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {previewCounts.selectedEntries.map(({ board }) => (
                    <span
                      key={board.id}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[var(--card-bg)] border border-[var(--border-light)] text-[11px] font-semibold text-[var(--text-primary)]"
                    >
                      <span className="truncate max-w-[180px]">{board.name}</span>
                      <button
                        type="button"
                        onClick={() => toggleBoardSelection(board.id)}
                        className="text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        title={`Remove ${board.name}`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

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
                    <span className="font-bold text-[var(--accent-text)]">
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
                      className="rounded border-[var(--input-border)] accent-[var(--accent)]"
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

          {mode === 'json' && orgPayload && onImportOrganization ? (
            <button
              type="button"
              onClick={async () => {
                await onImportOrganization(orgPayload);
                resetAndClose();
              }}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--accent)] hover:brightness-110 text-[var(--accent-fg)] text-xs font-bold shadow-md shadow-[var(--accent)]/25 transition-all active:scale-95"
            >
              <FolderPlus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Apply Folder Layout</span>
            </button>
          ) : (
            <>
              {mode === 'json' && (
                <button
                  type="button"
                  disabled={!parsed}
                  onClick={handleNewBoard}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--card-bg)] hover:bg-[var(--bg-hover)] disabled:opacity-40 disabled:pointer-events-none border border-[var(--border-light)] text-xs font-bold text-[var(--text-primary)] transition-all"
                >
                  <FolderPlus className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                  <span>Import as New Board</span>
                </button>
              )}

              <button
                type="button"
                disabled={!canMerge}
                onClick={handleMerge}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--accent)] hover:brightness-110 disabled:opacity-40 disabled:pointer-events-none text-[var(--accent-fg)] text-xs font-bold shadow-md shadow-[var(--accent)]/25 transition-all active:scale-95"
              >
                <GitMerge className="w-3.5 h-3.5" />
                <span>
                  {mode === 'saved' && selectedSavedParsed.length > 1
                    ? `Merge ${selectedSavedParsed.length} Boards into Current Board`
                    : 'Merge into Current Board'}
                </span>
              </button>
            </>
          )}
        </div>
    </ModalDialog>
  );
};
