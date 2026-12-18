import React, { useState, useEffect, useId } from 'react';
import { X, Trash2, ArrowRight, Sparkles, Check, Link2 } from 'lucide-react';
import type { CanvasEdge, CanvasEdgeType } from '../../types';
import { ModalDialog } from '../ModalDialog';
import { IconButton } from '../ui/IconButton';
import { FormField } from '../ui/FormField';
import { SelectField } from '../ui/SelectField';

export interface CanvasConnectableNode {
  id: string;
  title: string;
  year?: string | number | null;
}

export interface CanvasEdgeEditModalProps {
  mode?: 'edit' | 'create';
  edge?: CanvasEdge | null;
  availableNodes?: CanvasConnectableNode[];
  initialSourceId?: string;
  isOpen: boolean;
  onClose: () => void;
  onSave: (updatedEdge: CanvasEdge) => void;
  onCreate?: (newEdge: Omit<CanvasEdge, 'id'> & { id?: string }) => void;
  onDelete: (edgeId: string) => void;
}

const RELATION_TYPES: { type: CanvasEdgeType; label: string; description: string; color: string }[] = [
  { type: 'sequel', label: 'Sequel', description: 'Direct continuation / next chapter', color: '#6366f1' },
  { type: 'prequel', label: 'Prequel', description: 'Story set prior in the universe', color: '#8b5cf6' },
  { type: 'chronological', label: 'Story Timeline', description: 'In-universe chronological sequence', color: '#10b981' },
  { type: 'release', label: 'Release Order', description: 'Theatrical / broadcast release sequence', color: '#3b82f6' },
  { type: 'spinoff', label: 'Spin-off', description: 'Branching character or side story', color: '#f59e0b' },
  { type: 'crossover', label: 'Crossover', description: 'Character or universe crossover event', color: '#ec4899' },
  { type: 'custom', label: 'Custom', description: 'User-specified relationship', color: '#64748b' }
];

export const CanvasEdgeEditModal: React.FC<CanvasEdgeEditModalProps> = ({
  mode = 'edit',
  edge = null,
  availableNodes = [],
  initialSourceId,
  isOpen,
  onClose,
  onSave,
  onCreate,
  onDelete
}) => {
  const titleId = useId();
  const [sourceId, setSourceId] = useState<string>(initialSourceId || availableNodes[0]?.id || '');
  const [targetId, setTargetId] = useState<string>('');
  const [relationType, setRelationType] = useState<CanvasEdgeType>(edge?.relationType || 'sequel');
  const [label, setLabel] = useState<string>(edge?.label || (mode === 'create' ? 'Sequel' : ''));
  const [isAnimated, setIsAnimated] = useState<boolean>(edge?.animated ?? false);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setValidationError(null);
    if (mode === 'create') {
      const resolvedSource =
        initialSourceId && availableNodes.some(n => n.id === initialSourceId)
          ? initialSourceId
          : (availableNodes[0]?.id || '');
      const resolvedTarget =
        availableNodes.find(n => n.id !== resolvedSource)?.id || resolvedSource;
      setSourceId(resolvedSource);
      setTargetId(resolvedTarget);
      setRelationType('sequel');
      setLabel('Sequel');
      setIsAnimated(false);
    } else if (edge) {
      setSourceId(edge.source);
      setTargetId(edge.target);
      setRelationType(edge.relationType || 'sequel');
      setLabel(edge.label || '');
      setIsAnimated(edge.animated ?? false);
    }
  }, [isOpen, mode, edge, initialSourceId, availableNodes]);

  if (!isOpen || (mode === 'edit' && !edge)) return null;

  const isCreateMode = mode === 'create';

  const handleSelectType = (t: CanvasEdgeType, defaultLabel: string) => {
    setRelationType(t);
    if (!label || RELATION_TYPES.some(r => r.label === label)) {
      setLabel(defaultLabel);
    }
  };

  const handleSave = () => {
    if (isCreateMode) {
      if (availableNodes.length < 2) {
        setValidationError('Add at least two nodes to the board before creating a connection.');
        return;
      }
      if (!sourceId || !targetId || sourceId === targetId) {
        setValidationError('Source and target nodes must be different.');
        return;
      }
      onCreate?.({
        source: sourceId,
        target: targetId,
        sourceHandle: 'right-source',
        targetHandle: 'left-target',
        relationType,
        label: label.trim() || undefined,
        animated: isAnimated
      });
      onClose();
      return;
    }

    if (!edge) return;
    onSave({
      ...edge,
      relationType,
      label: label.trim() || undefined,
      animated: isAnimated
    });
    onClose();
  };

  const formatNodeOption = (node: CanvasConnectableNode): string => {
    return node.year && String(node.year) !== 'N/A'
      ? `${node.title} (${node.year})`
      : node.title;
  };

  return (
    <ModalDialog
      isOpen={isOpen}
      onClose={onClose}
      labelledBy={titleId}
      backdropClassName="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200"
      panelClassName="w-full max-w-md bg-[var(--bg-secondary)] border border-[var(--border-light)] rounded-3xl shadow-2xl p-6 relative"
    >
      {/* Header */}
      <div className="flex items-center justify-between pb-4 border-b border-[var(--border-light)] mb-4">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-[var(--accent)]/15 text-[var(--accent-text)] flex items-center justify-center">
            {isCreateMode ? (
              <Link2 className="w-4 h-4" aria-hidden="true" />
            ) : (
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            )}
          </div>
          <div>
            <h2 id={titleId} className="text-base font-bold text-[var(--text-primary)]">
              {isCreateMode ? 'Connect Nodes' : 'Edit Connection'}
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              {isCreateMode
                ? 'Link two titles on this board using keyboard or mouse'
                : 'Define relation between media nodes'}
            </p>
          </div>
        </div>
        <IconButton
          label={isCreateMode ? 'Close connection creator' : 'Close connection editor'}
          onClick={onClose}
          className="p-2 rounded-xl bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-all"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </IconButton>
      </div>

      {/* Source & Target selectors in Create mode */}
      {isCreateMode && (
        <div className="space-y-3 mb-4">
          <SelectField
            label="Source Node (From)"
            labelClassName="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-1.5"
            value={sourceId}
            onChange={(e) => {
              setSourceId(e.target.value);
              setValidationError(null);
            }}
            disabled={availableNodes.length === 0}
            className="w-full px-3 py-2 rounded-xl bg-[var(--input-bg)] border border-[var(--input-border)] focus:border-[var(--accent)] text-xs text-[var(--text-primary)]"
          >
            {availableNodes.length === 0 ? (
              <option value="">No media nodes on board</option>
            ) : (
              availableNodes.map((n) => (
                <option key={n.id} value={n.id}>
                  {formatNodeOption(n)}
                </option>
              ))
            )}
          </SelectField>

          <SelectField
            label="Target Node (To)"
            labelClassName="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-1.5"
            value={targetId}
            onChange={(e) => {
              setTargetId(e.target.value);
              setValidationError(null);
            }}
            disabled={availableNodes.length === 0}
            className="w-full px-3 py-2 rounded-xl bg-[var(--input-bg)] border border-[var(--input-border)] focus:border-[var(--accent)] text-xs text-[var(--text-primary)]"
          >
            {availableNodes.length === 0 ? (
              <option value="">No media nodes on board</option>
            ) : (
              availableNodes.map((n) => (
                <option key={n.id} value={n.id}>
                  {formatNodeOption(n)}
                </option>
              ))
            )}
          </SelectField>

          {validationError && (
            <div
              role="alert"
              className="p-2.5 rounded-xl bg-rose-950/60 text-rose-300 border border-rose-800/60 text-xs font-medium"
            >
              {validationError}
            </div>
          )}
        </div>
      )}

      {/* Relation Types */}
      <div className="mb-4">
        <span className="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-2">
          Relationship Type
        </span>
        <div role="group" aria-label="Relationship type" className="grid grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-1">
          {RELATION_TYPES.map(rel => {
            const isSelected = relationType === rel.type;
            return (
              <button
                key={rel.type}
                type="button"
                aria-pressed={isSelected}
                onClick={() => handleSelectType(rel.type, rel.label)}
                className={`flex flex-col items-start p-2.5 rounded-xl border text-left transition-all ${
                  isSelected
                    ? 'bg-[var(--accent)]/15 border-[var(--accent)] ring-1 ring-[var(--accent)]'
                    : 'bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] border-[var(--border-light)]'
                }`}
              >
                <div className="flex items-center justify-between w-full mb-0.5">
                  <span className="text-xs font-bold text-[var(--text-primary)]">{rel.label}</span>
                  {isSelected && <Check className="w-3.5 h-3.5 text-[var(--accent-text)]" aria-hidden="true" />}
                </div>
                <span className="text-[10px] text-[var(--text-secondary)] line-clamp-1">{rel.description}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Custom Label */}
      <div className="mb-4">
        <FormField
          label="Display Label"
          labelClassName="block text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider mb-1.5"
        >
          {(id) => (
            <input
              id={id}
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. Sequel, Watch after S2, Alternate Timeline"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--input-bg)] border border-[var(--input-border)] focus:border-[var(--accent)] text-xs text-[var(--text-primary)] transition-all"
            />
          )}
        </FormField>
      </div>

      {/* Animated Flow Toggle */}
      <label className="mb-6 flex items-center justify-between p-3 rounded-2xl bg-[var(--bg-tertiary)] border border-[var(--border-light)] cursor-pointer">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-[var(--accent-text)]" aria-hidden="true" />
          <div>
            <span className="text-xs font-bold text-[var(--text-primary)]">Animated Pulse</span>
            <p className="text-[10px] text-[var(--text-secondary)]">Shows animated flow along connection arrow</p>
          </div>
        </div>
        <input
          type="checkbox"
          checked={isAnimated}
          onChange={(e) => setIsAnimated(e.target.checked)}
          className="w-4 h-4 accent-[var(--accent)] cursor-pointer"
        />
      </label>

      {/* Action Buttons */}
      <div className="flex items-center justify-between gap-3 pt-2">
        {!isCreateMode && edge ? (
          <button
            type="button"
            onClick={() => {
              onDelete(edge.id);
              onClose();
            }}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 border border-rose-500/30 text-xs font-semibold transition-all active:scale-95"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Delete Connection</span>
          </button>
        ) : (
          <span />
        )}

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] text-xs font-semibold transition-all"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="px-5 py-2 rounded-xl bg-[var(--accent)] hover:brightness-110 text-[var(--accent-fg)] text-xs font-bold shadow-md shadow-[var(--accent)]/30 transition-all active:scale-95"
          >
            {isCreateMode ? 'Create Connection' : 'Apply Changes'}
          </button>
        </div>
      </div>
    </ModalDialog>
  );
};
