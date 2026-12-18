import React from 'react';

export interface SegmentedToggleOption<T extends string = string> {
  value: T;
  label: React.ReactNode;
  ariaLabel?: string;
  title?: string;
}

export interface SegmentedToggleGroupProps<T extends string = string> {
  label: string;
  options: SegmentedToggleOption<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
  buttonClassName?: (isActive: boolean) => string;
}

/**
 * Semantic segmented control group (`role="group"` with `aria-pressed` buttons)
 * and minimum target sizing support.
 */
export function SegmentedToggleGroup<T extends string = string>({
  label,
  options,
  value,
  onChange,
  className = '',
  buttonClassName,
}: SegmentedToggleGroupProps<T>): React.JSX.Element {
  return (
    <div role="group" aria-label={label} className={className}>
      {options.map((opt) => {
        const isActive = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={isActive}
            aria-label={opt.ariaLabel}
            title={opt.title}
            onClick={() => onChange(opt.value)}
            className={
              buttonClassName
                ? buttonClassName(isActive)
                : `min-w-6 min-h-6 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all ${
                    isActive
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`
            }
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
