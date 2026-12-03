import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_WEATHER,
  calculateSolarTimeOfDay,
  fetchLiveWeather,
  getSkyPolarity,
  loadCachedWeather,
  loadResponsiveUiConfig,
  saveResponsiveUiConfig,
} from './atmosphereService';
import type { ResponsiveUiConfig, SavedLocation, TimeOfDay, WeatherCondition } from './types';
import { applyResponsiveUiPalette } from '../styles/theme';

interface ResponsiveUiContextValue {
  isActive: boolean;
  config: ResponsiveUiConfig;
  weather: WeatherCondition;
  isRefreshingWeather: boolean;
  autoTimeOfDay: TimeOfDay;
  timeOfDay: TimeOfDay;
  effectivePolarity: 'light' | 'dark';
  updateConfig: (patch: Partial<ResponsiveUiConfig>) => void;
  refreshWeather: () => Promise<void>;
  selectManualLocation: (loc: SavedLocation) => Promise<void>;
  enableAutoLocation: () => Promise<void>;
}

const ResponsiveUiContext = createContext<ResponsiveUiContextValue | null>(null);

export function useResponsiveUi(): ResponsiveUiContextValue {
  const ctx = useContext(ResponsiveUiContext);
  if (!ctx) {
    throw new Error('useResponsiveUi must be used inside ResponsiveUiProvider');
  }
  return ctx;
}

interface ResponsiveUiProviderProps {
  isActive: boolean;
  children: React.ReactNode;
}

export const ResponsiveUiProvider: React.FC<ResponsiveUiProviderProps> = ({
  isActive,
  children,
}) => {
  const [config, setConfig] = useState<ResponsiveUiConfig>(() => loadResponsiveUiConfig());
  const [weather, setWeather] = useState<WeatherCondition>(
    () => loadCachedWeather() || DEFAULT_WEATHER
  );
  const [isRefreshingWeather, setIsRefreshingWeather] = useState(false);
  const [tickNow, setTickNow] = useState(() => new Date());

  const autoTimeOfDay = useMemo(
    () => calculateSolarTimeOfDay(weather, tickNow),
    [weather, tickNow]
  );

  const timeOfDay: TimeOfDay =
    config.skyOverride === 'auto' ? autoTimeOfDay : config.skyOverride;

  const effectivePolarity = useMemo(() => getSkyPolarity(timeOfDay), [timeOfDay]);

  const refreshWeatherForConfig = useCallback(
    async (targetConfig: ResponsiveUiConfig) => {
      setIsRefreshingWeather(true);
      try {
        if (targetConfig.locationMode === 'manual' && targetConfig.manualLocation) {
          const loc = targetConfig.manualLocation;
          const next = await fetchLiveWeather(loc.lat, loc.lon, loc.name);
          setWeather(next);
          return;
        }

        if (typeof navigator !== 'undefined' && navigator.geolocation) {
          await new Promise<void>((resolve) => {
            navigator.geolocation.getCurrentPosition(
              async (pos) => {
                const next = await fetchLiveWeather(pos.coords.latitude, pos.coords.longitude);
                setWeather(next);
                resolve();
              },
              async () => {
                const next = await fetchLiveWeather();
                setWeather(next);
                resolve();
              },
              { timeout: 6000 }
            );
          });
        } else {
          const next = await fetchLiveWeather();
          setWeather(next);
        }
      } finally {
        setIsRefreshingWeather(false);
      }
    },
    []
  );

  const refreshWeather = useCallback(async () => {
    await refreshWeatherForConfig(config);
  }, [config, refreshWeatherForConfig]);

  const updateConfig = useCallback((patch: Partial<ResponsiveUiConfig>) => {
    setConfig((prev) => {
      const next = { ...prev, ...patch };
      saveResponsiveUiConfig(next);
      return next;
    });
  }, []);

  const selectManualLocation = useCallback(
    async (loc: SavedLocation) => {
      const nextConfig: ResponsiveUiConfig = {
        ...config,
        locationMode: 'manual',
        manualLocation: loc,
      };
      setConfig(nextConfig);
      saveResponsiveUiConfig(nextConfig);
      await refreshWeatherForConfig(nextConfig);
    },
    [config, refreshWeatherForConfig]
  );

  const enableAutoLocation = useCallback(async () => {
    const nextConfig: ResponsiveUiConfig = {
      ...config,
      locationMode: 'auto',
    };
    setConfig(nextConfig);
    saveResponsiveUiConfig(nextConfig);
    await refreshWeatherForConfig(nextConfig);
  }, [config, refreshWeatherForConfig]);

  const configRef = useRef(config);
  useEffect(() => {
    configRef.current = config;
  }, [config]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    if (!isActive) {
      root.removeAttribute('data-mode');
      return;
    }
    root.setAttribute('data-mode', 'responsive-ui');
    root.setAttribute('data-theme', effectivePolarity);
    root.classList?.toggle('dark', effectivePolarity === 'dark');
    applyResponsiveUiPalette(effectivePolarity);
  }, [isActive, effectivePolarity]);

  useEffect(() => {
    if (!isActive) return;
    const initialRefresh = setTimeout(() => {
      setTickNow(new Date());
      void refreshWeatherForConfig(configRef.current);
    }, 0);

    let clockTimer: ReturnType<typeof setInterval> | null = null;
    const startClockTimer = () => {
      if (clockTimer) clearInterval(clockTimer);
      if (typeof document !== 'undefined' && document.hidden) return;
      clockTimer = setInterval(() => setTickNow(new Date()), 60_000);
    };

    const handleVisibilityOrFocus = () => {
      if (typeof document !== 'undefined' && document.hidden) {
        if (clockTimer) {
          clearInterval(clockTimer);
          clockTimer = null;
        }
        return;
      }
      setTickNow(new Date());
      startClockTimer();
    };

    startClockTimer();
    const weatherTimer = setInterval(() => {
      if (typeof document === 'undefined' || !document.hidden) {
        void refreshWeatherForConfig(configRef.current);
      }
    }, 15 * 60_000);

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', handleVisibilityOrFocus);
    }

    return () => {
      clearTimeout(initialRefresh);
      if (clockTimer) clearInterval(clockTimer);
      clearInterval(weatherTimer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', handleVisibilityOrFocus);
      }
    };
  }, [isActive, config.locationMode, config.manualLocation?.lat, config.manualLocation?.lon, refreshWeatherForConfig]);

  const value = useMemo<ResponsiveUiContextValue>(
    () => ({
      isActive,
      config,
      weather,
      isRefreshingWeather,
      autoTimeOfDay,
      timeOfDay,
      effectivePolarity,
      updateConfig,
      refreshWeather,
      selectManualLocation,
      enableAutoLocation,
    }),
    [
      isActive,
      config,
      weather,
      isRefreshingWeather,
      autoTimeOfDay,
      timeOfDay,
      effectivePolarity,
      updateConfig,
      refreshWeather,
      selectManualLocation,
      enableAutoLocation,
    ]
  );

  return (
    <ResponsiveUiContext.Provider value={value}>{children}</ResponsiveUiContext.Provider>
  );
};
