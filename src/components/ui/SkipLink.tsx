import React from 'react';

export interface SkipLinkProps {
  targetId?: string;
  label?: string;
}

/**
 * Keyboard skip link revealed on focus to bypass sticky navigation blocks
 * (WCAG 2.2 SC 2.4.1 Bypass Blocks).
 */
export function SkipLink({
  targetId = 'main-content',
  label = 'Skip to main content',
}: SkipLinkProps): React.JSX.Element {
  return (
    <a
      href={`#${targetId}`}
      onClick={(e) => {
        const target = document.getElementById(targetId);
        if (target) {
          e.preventDefault();
          target.focus({ preventScroll: false });
          target.scrollIntoView({ block: 'start' });
        }
      }}
      className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:px-4 focus:py-2 focus:rounded-xl focus:bg-[var(--accent)] focus:text-[var(--accent-fg)] focus:font-bold focus:text-xs focus:shadow-xl"
    >
      {label}
    </a>
  );
}
