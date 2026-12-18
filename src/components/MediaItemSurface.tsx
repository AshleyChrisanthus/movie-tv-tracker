import React from 'react';

export interface MediaItemSurfaceProps extends React.HTMLAttributes<HTMLElement> {
  children: React.ReactNode;
}

/**
 * Semantic <article> card/row surface with relative positioning and a
 * card-level focus-within ring for WCAG 2.2 SC 2.4.7 Focus Visible.
 */
export function MediaItemSurface({
  children,
  className = '',
  ...rest
}: MediaItemSurfaceProps): React.JSX.Element {
  return (
    <article
      className={`relative focus-within:ring-2 focus-within:ring-[var(--accent)] focus-within:border-[var(--accent)] has-[[data-primary-trigger]:focus-visible]:outline-2 has-[[data-primary-trigger]:focus-visible]:outline-[var(--focus-ring,var(--accent))] has-[[data-primary-trigger]:focus-visible]:outline-offset-2 ${className}`.trim()}
      {...rest}
    >
      {children}
    </article>
  );
}

export interface MediaPrimaryTriggerProps {
  onClick: () => void;
  children: React.ReactNode;
  title?: string;
  headingClassName?: string;
  buttonClassName?: string;
  textClassName?: string;
}

/**
 * Primary heading button inside MediaItemSurface.
 * Uses a stretched ::after pseudo-element (after:absolute after:inset-0 after:z-0)
 * so pointer clicks anywhere on the card surface activate this native button
 * without nesting interactive controls.
 *
 * Guardrail: Neither <h3> nor <button> applies position:relative or overflow:hidden
 * so the ::after overlay always spans the full <article> surface.
 */
export function MediaPrimaryTrigger({
  onClick,
  children,
  title,
  headingClassName = '',
  buttonClassName = '',
  textClassName = '',
}: MediaPrimaryTriggerProps): React.JSX.Element {
  return (
    <h3 className={headingClassName}>
      <button
        type="button"
        data-primary-trigger="true"
        onClick={onClick}
        title={title}
        className={`text-left cursor-pointer focus-visible:outline-none focus-visible:shadow-none after:content-[''] after:absolute after:inset-0 after:z-0 ${buttonClassName}`.trim()}
      >
        <span className={textClassName}>{children}</span>
      </button>
    </h3>
  );
}

export interface MediaActionSlotProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
}

/**
 * Elevated container (relative z-10) for sibling action buttons (pin, quick increment,
 * watched toggle) so they sit above MediaPrimaryTrigger's stretched ::after overlay
 * without being nested inside another interactive control.
 */
export function MediaActionSlot({
  children,
  className = '',
  ...rest
}: MediaActionSlotProps): React.JSX.Element {
  return (
    <div
      className={`relative z-10 pointer-events-auto ${className}`.trim()}
      {...rest}
    >
      {children}
    </div>
  );
}
