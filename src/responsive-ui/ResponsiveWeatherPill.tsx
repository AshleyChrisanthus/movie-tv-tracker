import React, { useEffect, useRef, useState } from 'react';
import {
  Cloud,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  Droplets,
  LocateFixed,
  MapPin,
  Moon,
  RefreshCw,
  SlidersHorizontal,
  Sun,
  Wind,
} from 'lucide-react';
import { getTimeOfDayLabel } from './atmosphereService';
import { useResponsiveUi } from './ResponsiveUiContext';
import type { TimeOfDay } from './types';

const SKY_OPTIONS: Array<{ value: 'auto' | TimeOfDay; label: string }> = [
  { value: 'auto', label: 'Auto' },
  { value: 'dawn', label: 'Dawn' },
  { value: 'day', label: 'Day' },
  { value: 'goldenHour', label: 'Golden' },
  { value: 'dusk', label: 'Dusk' },
  { value: 'night', label: 'Night' },
];

export function renderWeatherGlyph(code: number, isDay: boolean, size: number = 16) {
  if (code === 0) {
    return isDay ? (
      <Sun size={size} style={{ color: '#f59e0b' }} />
    ) : (
      <Moon size={size} style={{ color: '#c7d2fe' }} />
    );
  }
  if (code >= 1 && code <= 2) {
    return isDay ? (
      <CloudSun size={size} style={{ color: '#fbbf24' }} />
    ) : (
      <Cloud size={size} style={{ color: '#cbd5e1' }} />
    );
  }
  if (code === 3 || code === 45 || code === 48) {
    return <Cloud size={size} style={{ color: '#94a3b8' }} />;
  }
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
    return <CloudRain size={size} style={{ color: '#38bdf8' }} />;
  }
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
    return <CloudSnow size={size} style={{ color: '#bfdbfe' }} />;
  }
  if (code >= 95) {
    return <CloudLightning size={size} style={{ color: '#fbbf24' }} />;
  }
  return <CloudSun size={size} style={{ color: '#fbbf24' }} />;
}

interface ResponsiveWeatherPillProps {
  onOpenSettings?: () => void;
}

export const ResponsiveWeatherPill: React.FC<ResponsiveWeatherPillProps> = ({
  onOpenSettings,
}) => {
  const {
    isActive,
    config,
    weather,
    isRefreshingWeather,
    isDetectingLocation,
    locationError,
    timeOfDay,
    updateConfig,
    refreshWeather,
    detectOneTimeLocation,
  } = useResponsiveUi();
  const [isOpen, setIsOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [isOpen]);

  if (!isActive || !config.showWeatherPill) return null;

  const locBadgeLabel =
    config.locationMode === 'manual'
      ? 'Manual'
      : config.locationMode === 'once'
        ? 'Saved GPS'
        : 'GPS';

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className="rui-pill inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer transition-transform hover:scale-[1.02] active:scale-[0.98]"
        style={{ color: 'var(--text-primary)' }}
        title={`${weather.city}: ${weather.temperature}° · ${weather.conditionText} (${getTimeOfDayLabel(timeOfDay)})`}
      >
        {renderWeatherGlyph(weather.conditionCode, weather.isDay, 15)}
        <span className="tabular-nums">{weather.temperature}°</span>
        <span
          className="hidden lg:inline max-w-[100px] truncate opacity-80 font-medium"
          style={{ color: 'var(--text-secondary)' }}
        >
          {weather.city}
        </span>
      </button>

      {isOpen && (
        <div className="rui-sheet absolute right-0 mt-2.5 w-80 p-5 z-50 rui-animate-fade-in rounded-[28px]">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-1.5 min-w-0">
              <MapPin size={13} style={{ color: 'var(--accent)' }} className="shrink-0" />
              <span
                className="text-xs font-semibold uppercase tracking-wide truncate"
                style={{ color: 'var(--text-primary)' }}
              >
                {weather.city}
              </span>
              <span
                className="text-[10px] px-1.5 py-0.5 rounded-full font-medium shrink-0"
                style={{
                  backgroundColor: 'var(--accent-bg)',
                  color: 'var(--accent)',
                }}
              >
                {locBadgeLabel}
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {config.locationMode === 'once' && (
                <button
                  type="button"
                  onClick={() => void detectOneTimeLocation()}
                  disabled={isDetectingLocation}
                  className="p-1.5 rounded-full transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  style={{ color: 'var(--text-secondary)' }}
                  title="Reload device location (One-Time GPS)"
                  aria-label="Reload device location (One-Time GPS)"
                >
                  <LocateFixed size={13} className={isDetectingLocation ? 'animate-pulse' : ''} />
                </button>
              )}
              <button
                type="button"
                onClick={() => void refreshWeather()}
                className="p-1.5 rounded-full transition-colors cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
                title="Refresh live weather"
              >
                <RefreshCw size={13} className={isRefreshingWeather ? 'animate-spin' : ''} />
              </button>
            </div>
          </div>

          {config.locationMode === 'once' && locationError && (
            <div
              role="alert"
              className="mb-3 px-2.5 py-1.5 rounded-xl border text-[11px] leading-snug"
              style={{
                borderColor: 'rgba(239, 68, 68, 0.35)',
                backgroundColor: 'rgba(239, 68, 68, 0.1)',
                color: '#ef4444',
              }}
            >
              {locationError}
            </div>
          )}

          <div className="flex items-center justify-between">
            <div>
              <div
                className="text-4xl font-light tracking-tight leading-none tabular-nums"
                style={{ color: 'var(--text-primary)' }}
              >
                {weather.temperature}°
              </div>
              <p className="text-xs font-medium mt-1.5" style={{ color: 'var(--text-primary)' }}>
                {weather.conditionText}
              </p>
              <div
                className="flex items-center gap-2 text-[11px] mt-0.5"
                style={{ color: 'var(--text-secondary)' }}
              >
                <span>H: {weather.high}°</span>
                <span>·</span>
                <span>L: {weather.low}°</span>
              </div>
            </div>

            <div
              className="p-3 rounded-2xl border"
              style={{
                backgroundColor: 'var(--bg-hover)',
                borderColor: 'var(--border-light)',
              }}
            >
              {renderWeatherGlyph(weather.conditionCode, weather.isDay, 36)}
            </div>
          </div>

          <div
            className="grid grid-cols-2 gap-2 mt-3.5 pt-3 border-t text-[11px]"
            style={{ borderColor: 'var(--border-light)', color: 'var(--text-secondary)' }}
          >
            <div className="flex items-center gap-1.5">
              <Droplets size={12} style={{ color: '#0ea5e9' }} />
              <span>Humidity {weather.humidity}%</span>
            </div>
            <div className="flex items-center gap-1.5">
              <Wind size={12} style={{ color: '#14b8a6' }} />
              <span>Wind {weather.windSpeed} km/h</span>
            </div>
          </div>

          <div className="mt-3 pt-3 border-t" style={{ borderColor: 'var(--border-light)' }}>
            <div className="flex items-center gap-1.5 overflow-x-auto rui-no-scrollbar py-0.5">
              {weather.hourly.map((hour, idx) => (
                <div
                  key={idx}
                  className="shrink-0 flex flex-col items-center gap-1 px-2 py-1.5 rounded-2xl min-w-[46px] text-center"
                  style={{ backgroundColor: 'var(--bg-hover)' }}
                >
                  <span className="text-[10px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    {hour.time}
                  </span>
                  {renderWeatherGlyph(hour.code, hour.isDay, 15)}
                  <span
                    className="text-[11px] font-semibold tabular-nums"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {hour.temp}°
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-3 pt-3 border-t" style={{ borderColor: 'var(--border-light)' }}>
            <div className="flex items-center justify-between mb-1.5">
              <span
                className="text-[10px] font-semibold uppercase tracking-wider"
                style={{ color: 'var(--text-secondary)' }}
              >
                Sky Atmosphere ({getTimeOfDayLabel(timeOfDay)})
              </span>
              {onOpenSettings && (
                <button
                  type="button"
                  onClick={() => {
                    setIsOpen(false);
                    onOpenSettings();
                  }}
                  className="inline-flex items-center gap-1 text-[10px] font-semibold cursor-pointer"
                  style={{ color: 'var(--accent)' }}
                >
                  <SlidersHorizontal size={11} />
                  <span>Location & FX</span>
                </button>
              )}
            </div>
            <div className="grid grid-cols-3 gap-1">
              {SKY_OPTIONS.map((opt) => {
                const active = config.skyOverride === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => updateConfig({ skyOverride: opt.value })}
                    className="px-2 py-1 rounded-xl text-[11px] font-medium transition-all cursor-pointer"
                    style={
                      active
                        ? { backgroundColor: 'var(--accent)', color: '#ffffff' }
                        : { backgroundColor: 'var(--bg-hover)', color: 'var(--text-secondary)' }
                    }
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
