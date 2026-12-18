import React, { forwardRef } from 'react';

export interface IconButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> {
  label: string;
  children: React.ReactNode;
}

/**
 * Accessible icon-only button primitive requiring an explicit `label`
 * mapped to `aria-label` and optional `title` tooltip.
 */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, title, type = 'button', children, ...rest },
  ref
) {
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      title={title ?? label}
      {...rest}
    >
      {children}
    </button>
  );
});
