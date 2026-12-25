import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_WEATHER,
  WEATHER_CACHE_TTL_MS,
  calculateSolarTimeOfDay,
  fetchLiveWeather,
  getMsUntilNextMinute,
  getSkyPolarity,
  isWeatherCacheFresh,
  loadCachedWeather,
  loadResponsiveUiConfig,
  reverseGeocodeLocation,
  saveCachedWeather,
  saveResponsiveUiConfig,
} from './atmosphereService';
import type { ResponsiveUiConfig, SavedLocation, TimeOfDay, WeatherCondition } from './types';
import { applyResponsiveUiPalette } from '../styles/theme';

interface ResponsiveUiContextValue {
  isActive: boolean;
  config: ResponsiveUiConfig;
  weather: WeatherCondition;
  isRefreshingWeather: boolean;
  isDetectingLocation: boolean;
  locationError: string | null;
  autoTimeOfDay: TimeOfDay;
  timeOfDay: TimeOfDay;
  effectivePolarity: 'light' | 'dark';
  updateConfig: (patch: Partial<ResponsiveUiConfig>) => void;
  refreshWeather: () => Promise<void>;
  selectManualLocation: (loc: SavedLocation) => Promise<void>;
  enableManualLocationMode: () => Promise<void>;
  enableAutoLocation: () => Promise<void>;
  enableOneTimeLocation: () => Promise<void>;
  detectOneTimeLocation: () => Promise<void>;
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
  const [isDetectingLocation, setIsDetectingLocation] = useState(false);
  const isDetectingLocationRef = useRef(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [tickNow, setTickNow] = useState(() => new Date());
  const configRef = useRef(config);
  useEffect(() => {
    configRef.current = config;
  }, [config]);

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
        if (targetConfig.locationMode === 'manual') {
          const loc = targetConfig.manualLocation;
          const next = loc
            ? await fetchLiveWeather(loc.lat, loc.lon, loc.name)
            : await fetchLiveWeather();
          setWeather(next);
          return;
        }

        if (targetConfig.locationMode === 'once') {
          const loc = targetConfig.detectedLocation;
          const next = loc
            ? await fetchLiveWeather(loc.lat, loc.lon, loc.name)
            : await fetchLiveWeather();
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
    await refreshWeatherForConfig(configRef.current);
  }, [refreshWeatherForConfig]);

  const updateConfig = useCallback((patch: Partial<ResponsiveUiConfig>) => {
    const next = { ...configRef.current, ...patch };
    configRef.current = next;
    saveResponsiveUiConfig(next);
    setConfig(next);
  }, []);

  const selectManualLocation = useCallback(
    async (loc: SavedLocation) => {
      setLocationError(null);
      const nextConfig: ResponsiveUiConfig = {
        ...configRef.current,
        locationMode: 'manual',
        manualLocation: loc,
      };
      configRef.current = nextConfig;
      setConfig(nextConfig);
      saveResponsiveUiConfig(nextConfig);
      await refreshWeatherForConfig(nextConfig);
    },
    [refreshWeatherForConfig]
  );

  const enableManualLocationMode = useCallback(async () => {
    setLocationError(null);
    const nextConfig: ResponsiveUiConfig = {
      ...configRef.current,
      locationMode: 'manual',
    };
    configRef.current = nextConfig;
    setConfig(nextConfig);
    saveResponsiveUiConfig(nextConfig);
    if (nextConfig.manualLocation) {
      await refreshWeatherForConfig(nextConfig);
    }
  }, [refreshWeatherForConfig]);

  const enableAutoLocation = useCallback(async () => {
    setLocationError(null);
    const nextConfig: ResponsiveUiConfig = {
      ...configRef.current,
      locationMode: 'auto',
    };
    configRef.current = nextConfig;
    setConfig(nextConfig);
    saveResponsiveUiConfig(nextConfig);
    await refreshWeatherForConfig(nextConfig);
  }, [refreshWeatherForConfig]);

  const detectOneTimeLocation = useCallback(async () => {
    if (isDetectingLocationRef.current) return;
    setLocationError(null);
    const modeConfig: ResponsiveUiConfig = {
      ...configRef.current,
      locationMode: 'once',
    };
    configRef.current = modeConfig;
    setConfig(modeConfig);
    saveResponsiveUiConfig(modeConfig);

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setLocationError('Geolocation is not supported in this browser.');
      return;
    }

    isDetectingLocationRef.current = true;
    setIsDetectingLocation(true);

    try {
      const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 10000 });
      });
      const [loc, liveWeather] = await Promise.all([
        reverseGeocodeLocation(pos.coords.latitude, pos.coords.longitude, 'Local'),
        fetchLiveWeather(pos.coords.latitude, pos.coords.longitude, 'Local'),
      ]);
      const resolvedWeather: WeatherCondition = {
        ...liveWeather,
        city: loc.name || liveWeather.city,
        fetchedAt: Date.now(),
      };
      saveCachedWeather(resolvedWeather);
      setWeather(resolvedWeather);
      const updated: ResponsiveUiConfig = {
        ...configRef.current,
        locationMode: 'once',
        detectedLocation: loc,
      };
      configRef.current = updated;
      setConfig(updated);
      saveResponsiveUiConfig(updated);
      setLocationError(null);
    } catch (err) {
      const geoErr = err as { code?: number } | null;
      switch (geoErr?.code) {
        case 1:
          setLocationError('Location permission denied. Allow access and try again.');
          break;
        case 2:
          setLocationError('Location unavailable. Please check device location settings.');
          break;
        case 3:
          setLocationError('Location request timed out. Please try again.');
          break;
        default:
          setLocationError('Unable to detect your location.');
          break;
      }
    } finally {
      isDetectingLocationRef.current = false;
      setIsDetectingLocation(false);
    }
  }, [refreshWeatherForConfig]);

  const enableOneTimeLocation = useCallback(async () => {
    setLocationError(null);
    if (configRef.current.detectedLocation) {
      const nextConfig: ResponsiveUiConfig = {
        ...configRef.current,
        locationMode: 'once',
      };
      configRef.current = nextConfig;
      setConfig(nextConfig);
      saveResponsiveUiConfig(nextConfig);
      await refreshWeatherForConfig(nextConfig);
      return;
    }

    await detectOneTimeLocation();
  }, [detectOneTimeLocation, refreshWeatherForConfig]);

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
    if (!isActive) {
      isDetectingLocationRef.current = false;
      return;
    }
    const initialRefresh = setTimeout(() => {
      setTickNow(new Date());
      const activeCfg = configRef.current;
      const cached = loadCachedWeather();
      const expectedCity =
        activeCfg.locationMode === 'manual'
          ? activeCfg.manualLocation?.name
          : activeCfg.locationMode === 'once'
            ? activeCfg.detectedLocation?.name
            : undefined;
      const matchesExpectedCity = !expectedCity || cached?.city === expectedCity;
      if (isWeatherCacheFresh(cached, Date.now(), WEATHER_CACHE_TTL_MS) && matchesExpectedCity) {
        if (cached) setWeather(cached);
        return;
      }
      void refreshWeatherForConfig(activeCfg);
    }, 0);

    let clockTimer: ReturnType<typeof setTimeout> | null = null;
    const clearClockTimer = () => {
      if (clockTimer !== null) {
        clearTimeout(clockTimer);
        clockTimer = null;
      }
    };
    const startClockTimer = () => {
      clearClockTimer();
      if (typeof document !== 'undefined' && document.hidden) return;
      clockTimer = setTimeout(() => {
        setTickNow(new Date());
        startClockTimer();
      }, getMsUntilNextMinute());
    };

    const handleVisibilityOrFocus = () => {
      if (typeof document !== 'undefined' && document.hidden) {
        clearClockTimer();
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
    }, WEATHER_CACHE_TTL_MS);

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', handleVisibilityOrFocus);
    }

    return () => {
      clearTimeout(initialRefresh);
      clearClockTimer();
      clearInterval(weatherTimer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', handleVisibilityOrFocus);
      }
    };
  }, [isActive, refreshWeatherForConfig]);

  const value = useMemo<ResponsiveUiContextValue>(
    () => ({
      isActive,
      config,
      weather,
      isRefreshingWeather,
      isDetectingLocation: isActive && isDetectingLocation,
      locationError: isActive ? locationError : null,
      autoTimeOfDay,
      timeOfDay,
      effectivePolarity,
      updateConfig,
      refreshWeather,
      selectManualLocation,
      enableManualLocationMode,
      enableAutoLocation,
      enableOneTimeLocation,
      detectOneTimeLocation,
    }),
    [
      isActive,
      config,
      weather,
      isRefreshingWeather,
      isDetectingLocation,
      locationError,
      autoTimeOfDay,
      timeOfDay,
      effectivePolarity,
      updateConfig,
      refreshWeather,
      selectManualLocation,
      enableManualLocationMode,
      enableAutoLocation,
      enableOneTimeLocation,
      detectOneTimeLocation,
    ]
  );

  return (
    <ResponsiveUiContext.Provider value={value}>{children}</ResponsiveUiContext.Provider>
  );
};
