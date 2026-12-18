import React from 'react';
import { CheckCircle, AlertCircle, Info, X } from 'lucide-react';
import { IconButton } from './IconButton';

export type StatusBannerTone = 'success' | 'error' | 'info' | 'warning';

export interface StatusBannerProps {
  tone?: StatusBannerTone;
  title?: string;
  message: React.ReactNode;
  icon?: React.ReactNode;
  onDismiss?: () => void;
  dismissLabel?: string;
  className?: string;
}

const TONE_CLASSES: Record<StatusBannerTone, string> = {
  success: 'bg-emerald-950/60 text-emerald-300 border-emerald-800/60',
  error: 'bg-rose-950/60 text-rose-300 border-rose-800/60',
  info: 'bg-sky-950/60 text-sky-300 border-sky-800/60',
  warning: 'bg-amber-950/60 text-amber-300 border-amber-800/60'
};

/**
 * Accessible notification banner with semantic `status` or `alert` live-region role
 * and an optional labelled dismiss button.
 */
export const StatusBanner: React.FC<StatusBannerProps> = ({
  tone = 'info',
  title,
  message,
  icon,
  onDismiss,
  dismissLabel = 'Dismiss notice',
  className = ''
}) => {
  const isError = tone === 'error';
  const defaultIcon =
    tone === 'success' ? (
      <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
    ) : tone === 'error' ? (
      <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" aria-hidden="true" />
    ) : tone === 'warning' ? (
      <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
    ) : (
      <Info className="w-4 h-4 text-sky-400 shrink-0" aria-hidden="true" />
    );

  return (
    <div
      role={isError ? 'alert' : 'status'}
      aria-live={isError ? 'assertive' : 'polite'}
      aria-atomic="true"
      className={`p-2.5 rounded-xl border text-xs flex items-start justify-between gap-2 ${TONE_CLASSES[tone]} ${className}`}
    >
      <div className="flex items-start gap-2 min-w-0">
        {icon ?? defaultIcon}
        <div className="min-w-0">
          {title && <span className="font-bold block mb-0.5">{title}</span>}
          <span className="leading-relaxed block">{message}</span>
        </div>
      </div>

      {onDismiss && (
        <IconButton
          label={dismissLabel}
          title={dismissLabel}
          onClick={onDismiss}
          className="p-1 rounded-lg opacity-80 hover:opacity-100 hover:bg-black/20 transition-colors shrink-0"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </IconButton>
      )}
    </div>
  );
};
