import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LiveAnnouncerContext, type AnnounceOptions } from '../../hooks/useLiveAnnouncer';

export interface LiveAnnouncerProviderProps {
  children: React.ReactNode;
}

/**
 * Mounts persistent screen-reader live regions (`role="status"` and `role="alert"`)
 * at the application root so dynamically mounted banners or background sync steps
 * are reliably announced across assistive technologies.
 */
export const LiveAnnouncerProvider: React.FC<LiveAnnouncerProviderProps> = ({ children }) => {
  const [politeMessage, setPoliteMessage] = useState('');
  const [assertiveMessage, setAssertiveMessage] = useState('');
  const throttleTimestampsRef = useRef<Map<string, number>>(new Map());
  const clearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (clearTimerRef.current) clearTimeout(clearTimerRef.current);
    };
  }, []);

  const announce = useCallback((message: string, options: AnnounceOptions = {}) => {
    const trimmed = message.trim();
    if (!trimmed) return;

    const { politeness = 'polite', throttleKey, throttleMs = 2000 } = options;
    if (throttleKey) {
      const now = Date.now();
      const last = throttleTimestampsRef.current.get(throttleKey) ?? 0;
      if (now - last < throttleMs) return;
      throttleTimestampsRef.current.set(throttleKey, now);
    }

    const setter = politeness === 'assertive' ? setAssertiveMessage : setPoliteMessage;
    // Resetting before setting ensures identical consecutive announcements still fire.
    setter('');
    requestAnimationFrame(() => {
      setter(trimmed);
    });

    if (clearTimerRef.current) clearTimeout(clearTimerRef.current);
    clearTimerRef.current = setTimeout(() => {
      setPoliteMessage('');
      setAssertiveMessage('');
    }, 6000);
  }, []);

  const value = useMemo(() => ({ announce }), [announce]);

  return (
    <LiveAnnouncerContext.Provider value={value}>
      {children}
      <div className="sr-only" aria-live="polite" aria-atomic="true" role="status">
        {politeMessage}
      </div>
      <div className="sr-only" aria-live="assertive" aria-atomic="true" role="alert">
        {assertiveMessage}
      </div>
    </LiveAnnouncerContext.Provider>
  );
};
