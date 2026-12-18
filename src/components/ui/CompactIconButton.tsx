import React, { forwardRef } from 'react';

export interface CompactIconButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> {
  label: string;
  pressed?: boolean;
  size?: 'desktop' | 'mobile';
  children: React.ReactNode;
}

/**
 * Accessible icon button enforcing WCAG 2.2 SC 2.5.8 minimum pointer targets:
 * >= 24x24px (`min-w-6 min-h-6`) on desktop and >= 36x36px (`min-w-9 min-h-9`) on mobile.
 */
export const CompactIconButton = forwardRef<HTMLButtonElement, CompactIconButtonProps>(
  function CompactIconButton(
    { label, pressed, size = 'desktop', title, type = 'button', className = '', children, ...rest },
    ref
  ) {
    const sizeClasses =
      size === 'mobile'
        ? 'min-w-9 min-h-9 flex items-center justify-center'
        : 'min-w-6 min-h-6 flex items-center justify-center';

    return (
      <button
        ref={ref}
        type={type}
        aria-label={label}
        aria-pressed={pressed}
        title={title ?? label}
        className={`${sizeClasses} ${className}`.trim()}
        {...rest}
      >
        {children}
      </button>
    );
  }
);
