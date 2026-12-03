import React from 'react';
import { SKY_PALETTES } from './atmosphereService';
import { useResponsiveUi } from './ResponsiveUiContext';

export const ResponsiveAtmosphere: React.FC = () => {
  const { isActive, timeOfDay, weather, config } = useResponsiveUi();
  if (!isActive) return null;

  const palette = SKY_PALETTES[timeOfDay] || SKY_PALETTES.dusk;
  const code = weather.conditionCode;
  const isOvercast = code === 3 || code === 45 || code === 48;
  const isRain = (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95;
  const isSnow = (code >= 71 && code <= 77) || code === 85 || code === 86;
  const isStorm = code >= 95;
  const fxEnabled = config.weatherEffects;

  return (
    <div
      className="rui-atmosphere fixed inset-0 pointer-events-none -z-10 overflow-hidden select-none"
      aria-hidden="true"
    >
      <div
        className="absolute inset-0 transition-all duration-1000 ease-out"
        style={{ background: palette.baseGradient }}
      />
      <div
        className="absolute inset-0 transition-all duration-1000"
        style={{ background: palette.horizonGlow }}
      />
      <div
        className="absolute w-[560px] h-[560px] rounded-full blur-[130px] transition-all duration-1000"
        style={{
          top: palette.sunPosition.top,
          right: palette.sunPosition.right,
          background: palette.sunGlow,
        }}
      />
      <div
        className={`absolute -top-24 -left-24 w-[70vw] h-[48vh] rounded-full blur-[110px] ${
          fxEnabled ? 'rui-animate-cloud-drift' : ''
        }`}
        style={{ background: palette.cloudTint }}
      />
      <div
        className={`absolute top-[22%] -right-24 w-[60vw] h-[44vh] rounded-full blur-[120px] ${
          fxEnabled ? 'rui-animate-cloud-drift' : ''
        }`}
        style={{ background: palette.cloudTint, animationDelay: '-12s' }}
      />

      {(isOvercast || isRain) && (
        <div
          className="absolute inset-0 transition-opacity duration-700"
          style={{
            backgroundColor:
              timeOfDay === 'night' ? 'rgba(2, 6, 23, 0.30)' : 'rgba(100, 116, 139, 0.18)',
          }}
        />
      )}

      {fxEnabled && timeOfDay === 'night' && !isRain && !isOvercast && (
        <div className="absolute inset-0">
          {Array.from({ length: 32 }).map((_, i) => (
            <div
              key={i}
              className="absolute rounded-full bg-white rui-animate-star"
              style={{
                top: `${(i * 19 + 7) % 72}%`,
                left: `${(i * 31 + 11) % 94}%`,
                width: `${(i % 2) + 1.5}px`,
                height: `${(i % 2) + 1.5}px`,
                animationDelay: `${(i % 7) * 0.6}s`,
              }}
            />
          ))}
        </div>
      )}

      {fxEnabled && isRain && (
        <div className="absolute inset-0 opacity-45">
          {Array.from({ length: 24 }).map((_, i) => (
            <div
              key={i}
              className="absolute w-[1px] h-14 rounded-full bg-white/60 rui-animate-rain"
              style={{
                left: `${(i * 4.3) % 100}%`,
                animationDuration: `${0.95 + (i % 4) * 0.15}s`,
                animationDelay: `${(i % 9) * 0.12}s`,
              }}
            />
          ))}
        </div>
      )}

      {fxEnabled && isSnow && (
        <div className="absolute inset-0 opacity-70">
          {Array.from({ length: 20 }).map((_, i) => (
            <div
              key={i}
              className="absolute rounded-full bg-white/85 blur-[0.5px] rui-animate-snow"
              style={{
                left: `${(i * 5.2) % 100}%`,
                width: `${(i % 3) + 2.5}px`,
                height: `${(i % 3) + 2.5}px`,
                animationDuration: `${6 + (i % 4)}s`,
                animationDelay: `${(i % 6) * 0.8}s`,
              }}
            />
          ))}
        </div>
      )}

      {fxEnabled && isStorm && (
        <div
          className="absolute inset-0 mix-blend-multiply"
          style={{ backgroundColor: 'rgba(30, 27, 75, 0.22)' }}
        />
      )}

      <svg className="absolute inset-0 w-full h-full opacity-[0.03] mix-blend-overlay">
        <filter id="rui-sky-grain">
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.8"
            numOctaves="3"
            stitchTiles="stitch"
          />
        </filter>
        <rect width="100%" height="100%" filter="url(#rui-sky-grain)" />
      </svg>
    </div>
  );
};
