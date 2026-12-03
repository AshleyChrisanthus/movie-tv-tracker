import React, { useEffect, useState } from 'react';
import { MapPin } from 'lucide-react';
import { getLocationLocalTimeLabel, getTimeOfDayLabel } from './atmosphereService';
import { useResponsiveUi } from './ResponsiveUiContext';
import { renderWeatherGlyph } from './ResponsiveWeatherPill';

export const ResponsiveAmbientBanner: React.FC = () => {
  const { isActive, config, weather, timeOfDay } = useResponsiveUi();
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    if (!isActive || !config.showAmbientHeader) return;
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, [isActive, config.showAmbientHeader]);

  if (!isActive || !config.showAmbientHeader) return null;

  const clock = getLocationLocalTimeLabel(weather.utcOffsetSeconds, now);

  return (
    <section
      className="rui-card rounded-[28px] px-5 py-4 mb-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rui-animate-fade-in"
      aria-label="Ambient atmosphere summary"
    >
      <div className="flex items-center gap-4 min-w-0">
        <div
          className="font-normal tracking-[-0.025em] leading-[1.08] tabular-nums select-none"
          style={{ color: 'var(--text-primary)' }}
        >
          <span className="block text-sm font-medium opacity-75">{clock.day}</span>
          <span className="block text-lg font-semibold">
            {clock.monthDay} · {clock.time}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <div className="text-right">
          <div
            className="flex items-center sm:justify-end gap-1.5 text-xs font-semibold"
            style={{ color: 'var(--text-primary)' }}
          >
            <MapPin size={12} style={{ color: 'var(--accent)' }} />
            <span>{weather.city}</span>
            <span className="opacity-50">·</span>
            <span>{getTimeOfDayLabel(timeOfDay)}</span>
          </div>
          <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            {weather.conditionText} · H {weather.high}° / L {weather.low}°
          </p>
        </div>

        <div
          className="flex items-center gap-1.5 px-3 py-2 rounded-2xl border"
          style={{
            backgroundColor: 'var(--bg-hover)',
            borderColor: 'var(--border-light)',
          }}
        >
          {renderWeatherGlyph(weather.conditionCode, weather.isDay, 20)}
          <span
            className="text-lg font-light tabular-nums"
            style={{ color: 'var(--text-primary)' }}
          >
            {weather.temperature}°
          </span>
        </div>
      </div>
    </section>
  );
};
