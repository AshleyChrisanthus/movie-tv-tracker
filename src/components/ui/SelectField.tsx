import React, { useId } from 'react';

export interface SelectFieldProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
  srOnlyLabel?: boolean;
  labelClassName?: string;
  wrapperClassName?: string;
  leadingIcon?: React.ReactNode;
  trailingIcon?: React.ReactNode;
}

/**
 * Accessible `<select>` primitive requiring a `label` prop associated via `useId()`.
 */
export function SelectField({
  label,
  id,
  srOnlyLabel = false,
  labelClassName = 'block text-xs font-medium text-[var(--text-secondary)] mb-1',
  wrapperClassName,
  leadingIcon,
  trailingIcon,
  children,
  ...selectProps
}: SelectFieldProps): React.JSX.Element {
  const generatedId = useId();
  const selectId = id || generatedId;

  const selectEl = (
    <select id={selectId} {...selectProps}>
      {children}
    </select>
  );

  if (wrapperClassName !== undefined || leadingIcon || trailingIcon) {
    return (
      <div className={wrapperClassName}>
        <label htmlFor={selectId} className={srOnlyLabel ? 'sr-only' : labelClassName}>
          {label}
        </label>
        {leadingIcon}
        {selectEl}
        {trailingIcon}
      </div>
    );
  }

  return (
    <>
      <label htmlFor={selectId} className={srOnlyLabel ? 'sr-only' : labelClassName}>
        {label}
      </label>
      {selectEl}
    </>
  );
}
