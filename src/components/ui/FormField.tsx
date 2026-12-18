import React, { useId } from 'react';

export interface FormFieldProps {
  label: string;
  id?: string;
  srOnlyLabel?: boolean;
  labelClassName?: string;
  wrapperClassName?: string;
  hint?: string;
  hintClassName?: string;
  children: (inputId: string) => React.ReactNode;
}

/**
 * Accessible form field wrapper that generates a stable id via `useId()`
 * and associates a `<label htmlFor>` (optionally `sr-only`) with the input control.
 */
export function FormField({
  label,
  id,
  srOnlyLabel = false,
  labelClassName = 'block text-xs font-medium text-[var(--text-secondary)] mb-1',
  wrapperClassName,
  hint,
  hintClassName = 'mt-1 text-[11px] text-[var(--text-secondary)]',
  children,
}: FormFieldProps): React.JSX.Element {
  const generatedId = useId();
  const fieldId = id || generatedId;

  const content = (
    <>
      <label
        htmlFor={fieldId}
        className={srOnlyLabel ? 'sr-only' : labelClassName}
      >
        {label}
      </label>
      {children(fieldId)}
      {hint && <p className={hintClassName}>{hint}</p>}
    </>
  );

  if (wrapperClassName !== undefined) {
    return <div className={wrapperClassName}>{content}</div>;
  }
  return <>{content}</>;
}
