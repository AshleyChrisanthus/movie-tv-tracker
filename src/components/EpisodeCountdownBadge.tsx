import React from 'react';
import { Clock } from 'lucide-react';
import { getEpisodeCountdown } from '../utils/timezone';
import { useLiveTicker } from '../hooks/useLiveTicker';
import type { GridDensity } from '../types';

export interface EpisodeCountdownBadgeProps {
  nextAirDate?: string | null;
  nextAirstamp?: string | null;
  networkTimezone?: string;
  nextEpisodeSeason?: number | null;
  nextEpisodeNumber?: number | null;
  variant: 'card' | 'list' | 'carousel';
  density?: GridDensity;
  fallbackTag?: string;
}

export default function EpisodeCountdownBadge({
  nextAirDate,
  nextAirstamp,
  networkTimezone,
  nextEpisodeSeason,
  nextEpisodeNumber,
  variant,
  density = 'comfortable',
  fallbackTag
}: EpisodeCountdownBadgeProps): React.JSX.Element | null {
  const hasAirInfo = Boolean(nextAirDate || nextAirstamp);
  const liveTick = useLiveTicker(hasAirInfo);

  const countdown = hasAirInfo
    ? getEpisodeCountdown(nextAirDate || undefined, nextAirstamp, networkTimezone, liveTick)
    : null;

  if (variant === 'carousel') {
    if (countdown && !countdown.isAired) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500/85 backdrop-blur-md text-white text-[10px] font-semibold max-w-full truncate shadow-sm">
          <Clock className="w-2.5 h-2.5 shrink-0" />
          <span className="truncate">
            {nextEpisodeSeason && nextEpisodeNumber
              ? `S${nextEpisodeSeason} E${nextEpisodeNumber} in ${countdown.label}`
              : `Drops in ${countdown.label}`}
          </span>
        </span>
      );
    }

    if (!fallbackTag) return null;
    return (
      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-amber-500/80 backdrop-blur-md text-white text-[10px] font-bold tracking-wide shadow-sm">
        <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
        <span>{fallbackTag}</span>
      </span>
    );
  }

  if (!countdown || countdown.isAired) {
    return null;
  }

  if (variant === 'list') {
    return (
      <span className="flex items-center gap-1 text-[10px] text-[var(--badge-sky-text)] font-medium truncate">
        <Clock className="w-2.5 h-2.5" />
        <span>Next: {countdown.label}</span>
      </span>
    );
  }

  return (
    <div
      className={`flex items-center gap-1 rounded-md bg-[var(--badge-sky-bg)] border border-[var(--badge-sky-border)] text-[var(--badge-sky-text)] font-medium ${
        density === 'compact' ? 'mt-1 px-1.5 py-0.5 text-[9px]' : 'mt-2 px-2 py-1 text-[10px]'
      }`}
    >
      <Clock className="w-2.5 h-2.5 shrink-0 text-current" />
      <span className="truncate">
        {nextEpisodeSeason && nextEpisodeNumber
          ? `S${nextEpisodeSeason}E${nextEpisodeNumber} drops ${countdown.label}`
          : `Next ep drops ${countdown.label}`}
      </span>
    </div>
  );
}
