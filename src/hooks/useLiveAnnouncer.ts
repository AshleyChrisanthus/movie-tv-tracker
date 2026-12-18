import { createContext, useContext } from 'react';

export type LivePoliteness = 'polite' | 'assertive';

export interface AnnounceOptions {
  politeness?: LivePoliteness;
  /** Minimum interval in ms before another announcement with the same throttleKey fires. */
  throttleKey?: string;
  throttleMs?: number;
}

export interface LiveAnnouncerContextValue {
  announce: (message: string, options?: AnnounceOptions) => void;
}

const NOOP_ANNOUNCER: LiveAnnouncerContextValue = {
  announce: () => {}
};

export const LiveAnnouncerContext = createContext<LiveAnnouncerContextValue>(NOOP_ANNOUNCER);

/**
 * Announces status updates and alerts to screen readers via the root
 * LiveAnnouncerProvider's persistent polite and assertive live regions.
 */
export function useLiveAnnouncer(): LiveAnnouncerContextValue {
  return useContext(LiveAnnouncerContext);
}
