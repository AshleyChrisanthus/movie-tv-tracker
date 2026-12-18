import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useFocusTrap } from '../hooks/useFocusTrap';

const modalStack: string[] = [];
const stackListeners = new Set<() => void>();

function notifyStackListeners(): void {
  const shell = typeof document !== 'undefined' ? document.getElementById('bingelog-app-shell') : null;
  if (shell) {
    const hasModal = modalStack.length > 0;
    if ('inert' in shell) {
      (shell as HTMLElement & { inert: boolean }).inert = hasModal;
    }
    if (hasModal) {
      shell.setAttribute('aria-hidden', 'true');
    } else {
      shell.removeAttribute('aria-hidden');
    }
  }
  stackListeners.forEach((cb) => cb());
}

function pushModal(id: string): void {
  if (!modalStack.includes(id)) {
    modalStack.push(id);
    notifyStackListeners();
  }
}

function removeModal(id: string): void {
  const idx = modalStack.indexOf(id);
  if (idx !== -1) {
    modalStack.splice(idx, 1);
    notifyStackListeners();
  }
}

export interface ModalDialogProps {
  isOpen: boolean;
  onClose: () => void;
  labelledBy?: string;
  ariaLabel?: string;
  describedBy?: string;
  backdropClassName?: string;
  panelClassName?: string;
  initialFocusRef?: React.RefObject<HTMLElement | null>;
  closeOnBackdropClick?: boolean;
  children: React.ReactNode;
}

/**
 * Accessible modal dialog primitive with role="dialog", aria-modal="true",
 * nested modal stack coordination, background inertness, Escape handling,
 * focus trapping, and focus restoration.
 */
export function ModalDialog({
  isOpen,
  onClose,
  labelledBy,
  ariaLabel,
  describedBy,
  backdropClassName = 'fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-md',
  panelClassName = '',
  initialFocusRef,
  closeOnBackdropClick = true,
  children,
}: ModalDialogProps): React.JSX.Element | null {
  const modalId = useId();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const [topId, setTopId] = useState<string | undefined>(() => modalStack[modalStack.length - 1]);

  useEffect(() => {
    const syncTop = () => setTopId(modalStack[modalStack.length - 1]);
    stackListeners.add(syncTop);
    if (isOpen) {
      pushModal(modalId);
    } else {
      removeModal(modalId);
    }
    syncTop();

    return () => {
      stackListeners.delete(syncTop);
      removeModal(modalId);
    };
  }, [isOpen, modalId]);

  const isTopMost = isOpen && (topId === modalId || modalStack[modalStack.length - 1] === modalId);

  // Mark lower modals in stack inert when a nested modal opens above them
  useEffect(() => {
    const backdropEl = backdropRef.current;
    if (!backdropEl || !isOpen) return;
    if ('inert' in backdropEl) {
      (backdropEl as HTMLElement & { inert: boolean }).inert = !isTopMost;
    }
  }, [isOpen, isTopMost]);

  useFocusTrap({
    containerRef: panelRef,
    isActive: isTopMost,
    onEscape: onClose,
    initialFocusRef,
    restoreFocus: true,
  });

  if (!isOpen) return null;

  const content = (
    <div
      ref={backdropRef}
      aria-hidden={!isTopMost ? 'true' : undefined}
      onClick={(e) => {
        if (closeOnBackdropClick && isTopMost && e.target === e.currentTarget) {
          onClose();
        }
      }}
      className={backdropClassName}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-label={ariaLabel}
        aria-describedby={describedBy}
        tabIndex={-1}
        className={panelClassName}
      >
        {children}
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(content, document.body);
  }
  return content;
}
