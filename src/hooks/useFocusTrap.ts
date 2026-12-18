import { useEffect, useRef } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'iframe',
  '[tabindex]:not([tabindex="-1"])',
  '[contenteditable="true"]'
].join(', ');

function isVisibleFocusable(el: HTMLElement): boolean {
  if (el.hasAttribute('disabled') || el.getAttribute('aria-hidden') === 'true') {
    return false;
  }
  const style = typeof window !== 'undefined' ? window.getComputedStyle(el) : null;
  if (style && (style.display === 'none' || style.visibility === 'hidden')) {
    return false;
  }
  if (el.offsetParent === null && style && style.position !== 'fixed') {
    return false;
  }
  return true;
}

export function getFocusableElements(container: HTMLElement | null): HTMLElement[] {
  if (!container) return [];
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    isVisibleFocusable
  );
}

export interface UseFocusTrapOptions {
  containerRef: React.RefObject<HTMLElement | null>;
  isActive: boolean;
  onEscape?: () => void;
  initialFocusRef?: React.RefObject<HTMLElement | null>;
  restoreFocus?: boolean;
}

export function useFocusTrap({
  containerRef,
  isActive,
  onEscape,
  initialFocusRef,
  restoreFocus = true,
}: UseFocusTrapOptions): void {
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onEscapeRef = useRef(onEscape);
  onEscapeRef.current = onEscape;

  // Capture trigger element when trap activates and restore focus when deactivated
  useEffect(() => {
    if (!isActive || typeof document === 'undefined') return;

    const activeAtOpen = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (activeAtOpen && !containerRef.current?.contains(activeAtOpen)) {
      previousFocusRef.current = activeAtOpen;
    }

    const focusTimer = window.requestAnimationFrame(() => {
      const container = containerRef.current;
      if (!container) return;

      const activeNow = document.activeElement;
      if (activeNow instanceof HTMLElement && container.contains(activeNow)) {
        return;
      }

      if (initialFocusRef?.current && isVisibleFocusable(initialFocusRef.current)) {
        initialFocusRef.current.focus();
        return;
      }

      const focusables = getFocusableElements(container);
      if (focusables.length > 0) {
        focusables[0].focus();
      } else {
        container.focus();
      }
    });

    return () => {
      window.cancelAnimationFrame(focusTimer);
      if (restoreFocus && previousFocusRef.current && previousFocusRef.current.isConnected) {
        const target = previousFocusRef.current;
        window.requestAnimationFrame(() => {
          if (target.isConnected) {
            target.focus();
          }
        });
      }
    };
  }, [isActive, containerRef, initialFocusRef, restoreFocus]);

  // Trap Tab/Shift+Tab and handle Escape while active (topmost)
  useEffect(() => {
    if (!isActive || typeof document === 'undefined') return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const container = containerRef.current;
      if (!container) return;

      if (e.key === 'Escape') {
        if (onEscapeRef.current) {
          e.preventDefault();
          e.stopPropagation();
          onEscapeRef.current();
        }
        return;
      }

      if (e.key !== 'Tab') return;

      const focusables = getFocusableElements(container);
      if (focusables.length === 0) {
        e.preventDefault();
        container.focus();
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;

      if (!active || !container.contains(active)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
        return;
      }

      if (e.shiftKey) {
        if (active === first || active === container) {
          e.preventDefault();
          last.focus();
        }
      } else {
        if (active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);
    return () => document.removeEventListener('keydown', handleKeyDown, true);
  }, [isActive, containerRef]);
}
