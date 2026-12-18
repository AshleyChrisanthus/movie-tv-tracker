import React, { useState, useRef, useEffect, useId } from 'react';

export interface ActionMenuItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  disabled?: boolean;
  onSelect: () => void;
}

export interface ActionMenuProps {
  label: string;
  triggerContent: React.ReactNode;
  items: ActionMenuItem[];
  triggerClassName?: string;
  align?: 'left' | 'right';
}

/**
 * Accessible overflow action menu popover (`aria-haspopup="menu"`,
 * ArrowUp/ArrowDown keyboard navigation, Escape dismissal, and focus restoration).
 */
export function ActionMenu({
  label,
  triggerContent,
  items,
  triggerClassName = '',
  align = 'right',
}: ActionMenuProps): React.JSX.Element {
  const [isOpen, setIsOpen] = useState(false);
  const menuId = useId();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setIsOpen(false);
        triggerRef.current?.focus();
        return;
      }

      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
        const buttons = Array.from(
          menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([disabled])') || []
        );
        if (buttons.length === 0) return;
        e.preventDefault();

        const idx = buttons.indexOf(document.activeElement as HTMLButtonElement);
        if (e.key === 'Home') {
          buttons[0].focus();
        } else if (e.key === 'End') {
          buttons[buttons.length - 1].focus();
        } else if (e.key === 'ArrowDown') {
          buttons[(idx + 1) % buttons.length].focus();
        } else if (e.key === 'ArrowUp') {
          buttons[(idx - 1 + buttons.length) % buttons.length].focus();
        }
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const raf = window.requestAnimationFrame(() => {
      const first = menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not([disabled])');
      first?.focus();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [isOpen]);

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? menuId : undefined}
        onClick={() => setIsOpen((prev) => !prev)}
        className={triggerClassName}
      >
        {triggerContent}
      </button>

      {isOpen && (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label={label}
          className={`absolute top-full mt-2 ${
            align === 'right' ? 'right-0' : 'left-0'
          } min-w-52 rounded-2xl bg-[var(--card-bg)] border border-[var(--border-light)] shadow-2xl p-1.5 z-50 flex flex-col gap-0.5`}
        >
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onClick={() => {
                setIsOpen(false);
                item.onSelect();
                triggerRef.current?.focus();
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              {item.icon && <span className="shrink-0">{item.icon}</span>}
              <span className="truncate">{item.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
