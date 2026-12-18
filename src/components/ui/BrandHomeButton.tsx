import React from 'react';

export interface BrandHomeButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  label?: string;
  children: React.ReactNode;
}

/**
 * Semantic native button for brand/home navigation logos
 * (WCAG 2.2 SC 2.1.1 Keyboard & SC 4.1.2 Name, Role, Value).
 */
export function BrandHomeButton({
  label = 'Go to BingeLog Library',
  type = 'button',
  className = '',
  children,
  ...rest
}: BrandHomeButtonProps): React.JSX.Element {
  return (
    <button
      type={type}
      aria-label={label}
      className={`text-left cursor-pointer select-none ${className}`.trim()}
      {...rest}
    >
      {children}
    </button>
  );
}
