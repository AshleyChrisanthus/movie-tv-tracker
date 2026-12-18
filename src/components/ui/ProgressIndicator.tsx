import React from 'react';

export interface ProgressIndicatorProps {
  value: number;
  max?: number;
  label: string;
  valueText?: string;
  trackClassName?: string;
  fillClassName?: string;
}

/**
 * Accessible progress bar exposing WAI-ARIA `progressbar` semantics (`aria-valuenow`,
 * `aria-valuemin`, `aria-valuemax`, `aria-label`, and optional `aria-valuetext`).
 */
export const ProgressIndicator: React.FC<ProgressIndicatorProps> = ({
  value,
  max = 100,
  label,
  valueText,
  trackClassName = 'w-full bg-[var(--bg-primary)] rounded-full h-2 overflow-hidden p-0.5 border border-[var(--border-light)]',
  fillClassName = 'h-full rounded-full bg-[var(--accent)] transition-all duration-300 ease-out'
}) => {
  const safeMax = max > 0 ? max : 100;
  const clamped = Math.max(0, Math.min(safeMax, value));
  const percent = Math.round((clamped / safeMax) * 100);

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={safeMax}
      aria-valuenow={clamped}
      aria-valuetext={valueText}
      className={trackClassName}
    >
      <div className={fillClassName} style={{ width: `${percent}%` }} />
    </div>
  );
};
