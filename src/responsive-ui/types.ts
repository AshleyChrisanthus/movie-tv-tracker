export type TimeOfDay = 'dawn' | 'day' | 'goldenHour' | 'dusk' | 'night';

export type LocationSourceMode = 'auto' | 'once' | 'manual';

export interface SavedLocation {
  name: string;
  region?: string;
  country?: string;
  lat: number;
  lon: number;
  timezone?: string;
}

export interface HourlyForecastItem {
  time: string;
  temp: number;
  code: number;
  isDay: boolean;
}

export interface WeatherCondition {
  temperature: number;
  conditionCode: number;
  conditionText: string;
  isDay: boolean;
  high: number;
  low: number;
  humidity: number;
  windSpeed: number;
  city: string;
  hourly: HourlyForecastItem[];
  sunriseIso?: string;
  sunsetIso?: string;
  utcOffsetSeconds?: number;
  timezone?: string;
  fetchedAt?: number;
}

export interface ResponsiveUiConfig {
  locationMode: LocationSourceMode;
  manualLocation: SavedLocation | null;
  detectedLocation: SavedLocation | null;
  skyOverride: 'auto' | TimeOfDay;
  weatherEffects: boolean;
  showWeatherPill: boolean;
  showAmbientHeader: boolean;
}

export interface SkyPalette {
  baseGradient: string;
  horizonGlow: string;
  cloudTint: string;
  sunGlow: string;
  sunPosition: {
    top: string;
    right: string;
  };
}
