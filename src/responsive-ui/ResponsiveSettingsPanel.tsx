import React, { useEffect, useState } from 'react';
import {
  CloudSun,
  Compass,
  LocateFixed,
  MapPin,
  RefreshCw,
  Search,
  Sparkles,
  Sun,
} from 'lucide-react';
import {
  formatLocationLabel,
  getTimeOfDayLabel,
  searchLocations,
} from './atmosphereService';
import { useResponsiveUi } from './ResponsiveUiContext';
import type { SavedLocation, TimeOfDay } from './types';

const SKY_OPTIONS: Array<{ value: 'auto' | TimeOfDay; label: string }> = [
  { value: 'auto', label: 'Auto (Solar)' },
  { value: 'dawn', label: 'Dawn' },
  { value: 'day', label: 'Day' },
  { value: 'goldenHour', label: 'Golden' },
  { value: 'dusk', label: 'Dusk' },
  { value: 'night', label: 'Night' },
];

export const ResponsiveSettingsPanel: React.FC = () => {
  const {
    config,
    weather,
    isRefreshingWeather,
    isDetectingLocation,
    locationError,
    autoTimeOfDay,
    timeOfDay,
    updateConfig,
    refreshWeather,
    selectManualLocation,
    enableManualLocationMode,
    enableAutoLocation,
    enableOneTimeLocation,
    detectOneTimeLocation,
  } = useResponsiveUi();

  const [cityQuery, setCityQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SavedLocation[]>([]);
  const [isSearching, setIsSearching] = useState(false);

  useEffect(() => {
    const trimmed = cityQuery.trim();
    if (trimmed.length < 2) {
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setIsSearching(true);
      const results = await searchLocations(trimmed);
      if (!cancelled) {
        setSearchResults(results);
        setIsSearching(false);
      }
    }, 300);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [cityQuery]);

  const handleCityQueryChange = (val: string) => {
    setCityQuery(val);
    if (val.trim().length < 2) {
      setSearchResults([]);
      setIsSearching(false);
    }
  };

  const handlePickLocation = async (loc: SavedLocation) => {
    setCityQuery('');
    setSearchResults([]);
    await selectManualLocation(loc);
  };

  const activeSavedLoc =
    config.locationMode === 'manual'
      ? config.manualLocation
      : config.locationMode === 'once'
        ? config.detectedLocation
        : null;

  return (
    <div
      className="p-4 rounded-2xl border space-y-4"
      style={{
        backgroundColor: 'var(--bg-secondary)',
        borderColor: 'var(--border-light)',
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CloudSun className="w-4 h-4" style={{ color: 'var(--accent)' }} />
          <div>
            <p className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
              Responsive UI Atmosphere
            </p>
            <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              {weather.city} · {weather.temperature}° {weather.conditionText} ·{' '}
              {getTimeOfDayLabel(timeOfDay)}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void refreshWeather()}
          className="px-2.5 py-1 rounded-full text-[11px] font-medium border flex items-center gap-1 cursor-pointer transition-colors"
          style={{
            backgroundColor: 'var(--bg-hover)',
            borderColor: 'var(--border-light)',
            color: 'var(--text-primary)',
          }}
          title="Refresh live weather"
        >
          <RefreshCw className={`w-3 h-3 ${isRefreshingWeather ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span
            className="text-[11px] font-semibold uppercase tracking-wider"
            style={{ color: 'var(--text-secondary)' }}
          >
            Location Source
          </span>
          {activeSavedLoc && (
            <span className="text-[11px] font-medium truncate" style={{ color: 'var(--accent)' }}>
              {formatLocationLabel(activeSavedLoc)}
            </span>
          )}
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={() => void enableAutoLocation()}
            className="px-2.5 py-2 rounded-xl text-xs font-medium border flex items-center justify-center gap-1.5 cursor-pointer transition-all"
            style={
              config.locationMode === 'auto'
                ? {
                    backgroundColor: 'var(--accent)',
                    borderColor: 'var(--accent)',
                    color: '#ffffff',
                  }
                : {
                    backgroundColor: 'var(--bg-hover)',
                    borderColor: 'var(--border-light)',
                    color: 'var(--text-primary)',
                  }
            }
          >
            <Compass className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Auto GPS</span>
          </button>

          <button
            type="button"
            onClick={() => void enableOneTimeLocation()}
            className="px-2.5 py-2 rounded-xl text-xs font-medium border flex items-center justify-center gap-1.5 cursor-pointer transition-all"
            style={
              config.locationMode === 'once'
                ? {
                    backgroundColor: 'var(--accent)',
                    borderColor: 'var(--accent)',
                    color: '#ffffff',
                  }
                : {
                    backgroundColor: 'var(--bg-hover)',
                    borderColor: 'var(--border-light)',
                    color: 'var(--text-primary)',
                  }
            }
          >
            <LocateFixed className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">One-Time GPS</span>
          </button>

          <button
            type="button"
            onClick={() => void enableManualLocationMode()}
            className="px-2.5 py-2 rounded-xl text-xs font-medium border flex items-center justify-center gap-1.5 cursor-pointer transition-all"
            style={
              config.locationMode === 'manual'
                ? {
                    backgroundColor: 'var(--accent)',
                    borderColor: 'var(--accent)',
                    color: '#ffffff',
                  }
                : {
                    backgroundColor: 'var(--bg-hover)',
                    borderColor: 'var(--border-light)',
                    color: 'var(--text-primary)',
                  }
            }
          >
            <MapPin className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Manual City</span>
          </button>
        </div>

        {config.locationMode === 'once' && (
          <div className="space-y-1.5 pt-1">
            <div
              className="flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl border"
              style={{
                backgroundColor: 'var(--bg-primary)',
                borderColor: 'var(--border-light)',
              }}
            >
              <div className="flex flex-col gap-0.5 min-w-0">
                <strong
                  className="text-xs font-semibold truncate"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {config.detectedLocation
                    ? formatLocationLabel(config.detectedLocation)
                    : 'No GPS location saved yet.'}
                </strong>
                <small className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  {config.detectedLocation
                    ? 'Reused until you manually reload it'
                    : 'Prompts device GPS once and saves your location'}
                </small>
              </div>
              <button
                type="button"
                onClick={() => void detectOneTimeLocation()}
                disabled={isDetectingLocation}
                className="shrink-0 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-colors disabled:opacity-55 disabled:cursor-not-allowed"
                style={{
                  backgroundColor: 'var(--bg-hover)',
                  borderColor: 'var(--border-light)',
                  color: 'var(--accent)',
                }}
              >
                <RefreshCw className={`w-3 h-3 ${isDetectingLocation ? 'animate-spin' : ''}`} />
                <span>
                  {isDetectingLocation
                    ? 'Detecting…'
                    : config.detectedLocation
                      ? 'Reload Location'
                      : 'Detect Location'}
                </span>
              </button>
            </div>
            {locationError && (
              <div
                role="alert"
                className="px-3 py-2 rounded-xl border text-[11px] leading-snug"
                style={{
                  borderColor: 'rgba(239, 68, 68, 0.35)',
                  backgroundColor: 'rgba(239, 68, 68, 0.1)',
                  color: '#ef4444',
                }}
              >
                {locationError}
              </div>
            )}
          </div>
        )}

        {config.locationMode === 'manual' && (
          <div className="space-y-1.5 pt-1">
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                style={{ color: 'var(--text-secondary)' }}
              />
              <input
                type="text"
                value={cityQuery}
                onChange={(e) => handleCityQueryChange(e.target.value)}
                placeholder="Search any city (e.g. Tokyo, London, Sydney)..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border text-xs focus:outline-none"
                style={{
                  backgroundColor: 'var(--input-bg)',
                  borderColor: 'var(--input-border)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>

            {isSearching && (
              <p className="text-[11px] px-1" style={{ color: 'var(--text-secondary)' }}>
                Searching cities...
              </p>
            )}

            {!isSearching && searchResults.length > 0 && (
              <div
                className="rounded-xl border divide-y max-h-40 overflow-y-auto"
                style={{
                  backgroundColor: 'var(--bg-primary)',
                  borderColor: 'var(--border-light)',
                }}
              >
                {searchResults.map((loc, idx) => (
                  <button
                    key={`${loc.lat}-${loc.lon}-${idx}`}
                    type="button"
                    onClick={() => void handlePickLocation(loc)}
                    className="w-full text-left px-3 py-2 text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors"
                    style={{
                      color: 'var(--text-primary)',
                      borderColor: 'var(--border-light)',
                    }}
                  >
                    <span className="truncate font-medium">{formatLocationLabel(loc)}</span>
                    <span
                      className="text-[10px] shrink-0"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {loc.timezone || `${loc.lat.toFixed(1)}, ${loc.lon.toFixed(1)}`}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {!isSearching && cityQuery.trim().length >= 2 && searchResults.length === 0 && (
              <p className="text-[11px] px-1" style={{ color: 'var(--text-secondary)' }}>
                No matching cities found.
              </p>
            )}
          </div>
        )}
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span
            className="text-[11px] font-semibold uppercase tracking-wider flex items-center gap-1"
            style={{ color: 'var(--text-secondary)' }}
          >
            <Sun className="w-3 h-3" /> Sky Phase
          </span>
          {config.skyOverride === 'auto' && (
            <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              Live: {getTimeOfDayLabel(autoTimeOfDay)}
            </span>
          )}
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {SKY_OPTIONS.map((opt) => {
            const active = config.skyOverride === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => updateConfig({ skyOverride: opt.value })}
                className="px-2.5 py-1.5 rounded-xl text-[11px] font-medium border cursor-pointer transition-all"
                style={
                  active
                    ? {
                        backgroundColor: 'var(--accent)',
                        borderColor: 'var(--accent)',
                        color: '#ffffff',
                      }
                    : {
                        backgroundColor: 'var(--bg-hover)',
                        borderColor: 'var(--border-light)',
                        color: 'var(--text-primary)',
                      }
                }
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-2 pt-1 border-t" style={{ borderColor: 'var(--border-light)' }}>
        <div
          className="text-[11px] font-semibold uppercase tracking-wider flex items-center gap-1 pt-1"
          style={{ color: 'var(--text-secondary)' }}
        >
          <Sparkles className="w-3 h-3" /> Surface & Effects
        </div>

        {(
          [
            {
              key: 'weatherEffects',
              label: 'Weather Particles & Stars',
              desc: 'Drifting clouds, rain streaks, snow & twinkling night stars',
            },
            {
              key: 'showWeatherPill',
              label: 'Header Weather & Sky Pill',
              desc: 'Compact live forecast popover in the top bar',
            },
            {
              key: 'showAmbientHeader',
              label: 'Ambient Clock & Sky Banner',
              desc: 'Location-synced date/time & weather strip above content',
            },
          ] as const
        ).map((item) => {
          const checked = config[item.key];
          return (
            <label
              key={item.key}
              className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl border cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-primary)',
                borderColor: 'var(--border-light)',
              }}
            >
              <div className="min-w-0">
                <p className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                  {item.label}
                </p>
                <p className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                  {item.desc}
                </p>
              </div>
              <input
                type="checkbox"
                checked={checked}
                onChange={(e) => updateConfig({ [item.key]: e.target.checked })}
                className="w-4 h-4 accent-[var(--accent)] cursor-pointer shrink-0"
              />
            </label>
          );
        })}
      </div>
    </div>
  );
};
