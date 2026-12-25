import type {
  HourlyForecastItem,
  LocationSourceMode,
  ResponsiveUiConfig,
  SavedLocation,
  SkyPalette,
  TimeOfDay,
  WeatherCondition,
} from './types';

export const RESPONSIVE_UI_CONFIG_KEY = 'responsive_ui_config_v1';
export const RESPONSIVE_UI_WEATHER_CACHE_KEY = 'responsive_ui_weather_cache_v1';
export const RESPONSIVE_UI_GEOCODE_CACHE_KEY = 'responsive_ui_geocode_cache_v1';
export const WEATHER_CACHE_TTL_MS = 15 * 60 * 1000;
const MAX_GEOCODE_CACHE_ENTRIES = 24;

export function isWeatherCacheFresh(
  weather: WeatherCondition | null | undefined,
  nowMs: number = Date.now(),
  ttlMs: number = WEATHER_CACHE_TTL_MS
): boolean {
  if (!weather || typeof weather.fetchedAt !== 'number' || !Number.isFinite(weather.fetchedAt)) {
    return false;
  }
  const age = nowMs - weather.fetchedAt;
  return age >= 0 && age < ttlMs;
}

export function getMsUntilNextMinute(nowMs: number = Date.now()): number {
  const remainder = nowMs % 60_000;
  return remainder === 0 ? 60_000 : 60_000 - remainder;
}

function getGeocodeCacheKey(lat: number, lon: number): string {
  return `${lat.toFixed(2)},${lon.toFixed(2)}`;
}

function loadGeocodeCache(): Record<string, SavedLocation> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(RESPONSIVE_UI_GEOCODE_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, SavedLocation>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveGeocodeCacheEntry(key: string, loc: SavedLocation): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const cache = loadGeocodeCache();
    delete cache[key];
    cache[key] = loc;
    const keys = Object.keys(cache);
    while (keys.length > MAX_GEOCODE_CACHE_ENTRIES) {
      const oldest = keys.shift();
      if (oldest) delete cache[oldest];
    }
    localStorage.setItem(RESPONSIVE_UI_GEOCODE_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Ignore storage errors
  }
}

export const DEFAULT_RESPONSIVE_UI_CONFIG: ResponsiveUiConfig = {
  locationMode: 'auto',
  manualLocation: null,
  detectedLocation: null,
  skyOverride: 'auto',
  weatherEffects: true,
  showWeatherPill: true,
  showAmbientHeader: false,
};

export const SKY_PALETTES: Record<TimeOfDay, SkyPalette> = {
  dawn: {
    baseGradient: 'linear-gradient(170deg, #5b6884 0%, #8e8fa8 48%, #e2cfc4 100%)',
    horizonGlow: 'radial-gradient(ellipse 85% 45% at 50% 95%, rgba(245, 198, 170, 0.55), transparent 72%)',
    cloudTint: 'rgba(255, 240, 234, 0.24)',
    sunGlow: 'rgba(255, 200, 145, 0.28)',
    sunPosition: { top: '44%', right: '20%' },
  },
  day: {
    baseGradient: 'linear-gradient(175deg, #5d95ce 0%, #8ebde4 52%, #dceaf7 100%)',
    horizonGlow: 'radial-gradient(ellipse 90% 45% at 50% 95%, rgba(255, 250, 240, 0.5), transparent 75%)',
    cloudTint: 'rgba(255, 255, 255, 0.28)',
    sunGlow: 'rgba(255, 246, 205, 0.38)',
    sunPosition: { top: '12%', right: '24%' },
  },
  goldenHour: {
    baseGradient: 'linear-gradient(172deg, #4b5d7a 0%, #98868f 44%, #dfb687 100%)',
    horizonGlow: 'radial-gradient(ellipse 90% 50% at 45% 96%, rgba(244, 177, 112, 0.55), transparent 72%)',
    cloudTint: 'rgba(255, 224, 189, 0.24)',
    sunGlow: 'rgba(248, 178, 108, 0.38)',
    sunPosition: { top: '38%', right: '26%' },
  },
  dusk: {
    baseGradient: 'linear-gradient(174deg, #4e6987 0%, #7f93a8 50%, #cbb796 100%)',
    horizonGlow: 'radial-gradient(ellipse 90% 48% at 55% 96%, rgba(219, 189, 140, 0.55), transparent 74%)',
    cloudTint: 'rgba(245, 236, 222, 0.2)',
    sunGlow: 'rgba(232, 192, 138, 0.3)',
    sunPosition: { top: '42%', right: '28%' },
  },
  night: {
    baseGradient: 'linear-gradient(175deg, #090f1d 0%, #132038 52%, #1f304c 100%)',
    horizonGlow: 'radial-gradient(ellipse 90% 45% at 50% 98%, rgba(56, 86, 130, 0.35), transparent 75%)',
    cloudTint: 'rgba(148, 173, 212, 0.1)',
    sunGlow: 'rgba(186, 210, 245, 0.14)',
    sunPosition: { top: '14%', right: '18%' },
  },
};

export const DEFAULT_WEATHER: WeatherCondition = {
  temperature: 22,
  conditionCode: 2,
  conditionText: 'Partly cloudy',
  isDay: true,
  high: 25,
  low: 15,
  humidity: 62,
  windSpeed: 14,
  city: 'Melbourne',
  hourly: [
    { time: 'Now', temp: 22, code: 2, isDay: true },
    { time: '1 PM', temp: 23, code: 2, isDay: true },
    { time: '2 PM', temp: 24, code: 1, isDay: true },
    { time: '3 PM', temp: 25, code: 1, isDay: true },
    { time: '4 PM', temp: 24, code: 2, isDay: true },
    { time: '5 PM', temp: 22, code: 2, isDay: true },
    { time: '6 PM', temp: 20, code: 1, isDay: false },
  ],
};

function isValidLocationMode(value: unknown): value is LocationSourceMode {
  return value === 'auto' || value === 'once' || value === 'manual';
}

function isValidSavedLocation(value: unknown): value is SavedLocation {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<SavedLocation>;
  return (
    typeof candidate.lat === 'number' &&
    Number.isFinite(candidate.lat) &&
    typeof candidate.lon === 'number' &&
    Number.isFinite(candidate.lon) &&
    typeof candidate.name === 'string' &&
    candidate.name.length > 0
  );
}

export function loadResponsiveUiConfig(): ResponsiveUiConfig {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_RESPONSIVE_UI_CONFIG };
    const raw = localStorage.getItem(RESPONSIVE_UI_CONFIG_KEY);
    if (!raw) return { ...DEFAULT_RESPONSIVE_UI_CONFIG };
    const parsed = JSON.parse(raw) as Partial<ResponsiveUiConfig>;
    return {
      ...DEFAULT_RESPONSIVE_UI_CONFIG,
      ...parsed,
      locationMode: isValidLocationMode(parsed.locationMode)
        ? parsed.locationMode
        : DEFAULT_RESPONSIVE_UI_CONFIG.locationMode,
      manualLocation: isValidSavedLocation(parsed.manualLocation) ? parsed.manualLocation : null,
      detectedLocation: isValidSavedLocation(parsed.detectedLocation)
        ? parsed.detectedLocation
        : null,
    };
  } catch {
    return { ...DEFAULT_RESPONSIVE_UI_CONFIG };
  }
}

export function saveResponsiveUiConfig(config: ResponsiveUiConfig): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(RESPONSIVE_UI_CONFIG_KEY, JSON.stringify(config));
    }
  } catch {
    // Ignore storage errors
  }
}

export function loadCachedWeather(): WeatherCondition | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(RESPONSIVE_UI_WEATHER_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as WeatherCondition;
    if (typeof parsed.temperature !== 'number') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveCachedWeather(weather: WeatherCondition): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(RESPONSIVE_UI_WEATHER_CACHE_KEY, JSON.stringify(weather));
    }
  } catch {
    // Ignore storage errors
  }
}

export function calculateFallbackTimeOfDay(date: Date = new Date()): TimeOfDay {
  const time = date.getHours() + date.getMinutes() / 60;
  if (time >= 5.0 && time < 7.5) return 'dawn';
  if (time >= 7.5 && time < 16.5) return 'day';
  if (time >= 16.5 && time < 18.5) return 'goldenHour';
  if (time >= 18.5 && time < 20.5) return 'dusk';
  return 'night';
}

function parseIsoMinutesOfDay(iso?: string): number | null {
  if (!iso || typeof iso !== 'string') return null;
  const match = iso.match(/T(\d{2}):(\d{2})/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null;
  return hours * 60 + minutes;
}

export function calculateSolarTimeOfDay(
  weather?: WeatherCondition | null,
  now: Date = new Date()
): TimeOfDay {
  const sunriseMins = parseIsoMinutesOfDay(weather?.sunriseIso);
  const sunsetMins = parseIsoMinutesOfDay(weather?.sunsetIso);

  if (
    sunriseMins !== null &&
    sunsetMins !== null &&
    typeof weather?.utcOffsetSeconds === 'number' &&
    Number.isFinite(weather.utcOffsetSeconds)
  ) {
    const shifted = new Date(now.getTime() + weather.utcOffsetSeconds * 1000);
    const nowMins = shifted.getUTCHours() * 60 + shifted.getUTCMinutes();

    if (nowMins >= sunriseMins - 45 && nowMins < sunriseMins + 60) return 'dawn';
    if (nowMins >= sunriseMins + 60 && nowMins < sunsetMins - 90) return 'day';
    if (nowMins >= sunsetMins - 90 && nowMins < sunsetMins + 15) return 'goldenHour';
    if (nowMins >= sunsetMins + 15 && nowMins < sunsetMins + 75) return 'dusk';
    return 'night';
  }

  return calculateFallbackTimeOfDay(now);
}

export function getSkyPolarity(timeOfDay: TimeOfDay): 'light' | 'dark' {
  return timeOfDay === 'night' ? 'dark' : 'light';
}

export function getTimeOfDayLabel(timeOfDay: TimeOfDay): string {
  switch (timeOfDay) {
    case 'dawn':
      return 'Dawn';
    case 'day':
      return 'Daylight';
    case 'goldenHour':
      return 'Golden Hour';
    case 'dusk':
      return 'Dusk';
    case 'night':
      return 'Night';
  }
}

export function getWeatherConditionText(code: number): string {
  switch (code) {
    case 0:
      return 'Clear sky';
    case 1:
      return 'Mainly clear';
    case 2:
      return 'Partly cloudy';
    case 3:
      return 'Overcast';
    case 45:
    case 48:
      return 'Fog & mist';
    case 51:
    case 53:
    case 55:
      return 'Light drizzle';
    case 61:
    case 63:
      return 'Moderate rain';
    case 65:
      return 'Heavy rain';
    case 80:
    case 81:
    case 82:
      return 'Rain showers';
    case 71:
    case 73:
    case 75:
    case 85:
    case 86:
      return 'Snowfall';
    case 95:
    case 96:
    case 99:
      return 'Thunderstorm';
    default:
      return 'Fair weather';
  }
}

export function formatLocationLabel(loc: Pick<SavedLocation, 'name' | 'region' | 'country'>): string {
  return [loc.name, loc.region, loc.country].filter(Boolean).join(', ');
}

export function getLocationLocalTimeLabel(
  utcOffsetSeconds?: number,
  now: Date = new Date()
): { day: string; monthDay: string; time: string } {
  if (typeof utcOffsetSeconds === 'number' && Number.isFinite(utcOffsetSeconds)) {
    const shifted = new Date(now.getTime() + utcOffsetSeconds * 1000);
    const day = shifted.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
    const monthDay = shifted.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    });
    const time = shifted.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
      timeZone: 'UTC',
    });
    return { day, monthDay, time };
  }

  return {
    day: now.toLocaleDateString('en-US', { weekday: 'short' }),
    monthDay: now.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
    time: now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }),
  };
}

export async function searchLocations(query: string): Promise<SavedLocation[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];
  try {
    const res = await fetch(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(trimmed)}&count=6&language=en&format=json`
    );
    if (!res.ok) return [];
    const data = await res.json();
    const results = Array.isArray(data?.results) ? data.results : [];
    const seen = new Set<string>();
    const locations: SavedLocation[] = [];

    for (const item of results) {
      if (typeof item.latitude !== 'number' || typeof item.longitude !== 'number' || !item.name) {
        continue;
      }
      const key = `${item.name}|${item.admin1 || ''}|${item.country || ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      locations.push({
        name: String(item.name),
        region: item.admin1 ? String(item.admin1) : undefined,
        country: item.country ? String(item.country) : undefined,
        lat: item.latitude,
        lon: item.longitude,
        timezone: item.timezone ? String(item.timezone) : undefined,
      });
    }
    return locations;
  } catch {
    return [];
  }
}

export async function reverseGeocodeLocation(
  lat: number,
  lon: number,
  fallback: string = 'Local'
): Promise<SavedLocation> {
  const cacheKey = getGeocodeCacheKey(lat, lon);
  const cached = loadGeocodeCache()[cacheKey];
  if (cached && typeof cached.name === 'string' && cached.name.length > 0) {
    return {
      ...cached,
      lat,
      lon,
    };
  }

  try {
    const res = await fetch(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`
    );
    if (!res.ok) return { name: fallback, lat, lon };
    const data = await res.json();
    const name = String(data.city || data.locality || data.principalSubdivision || fallback);
    const rawRegion = data.principalSubdivision ? String(data.principalSubdivision) : undefined;
    const region = rawRegion && rawRegion !== name ? rawRegion : undefined;
    const country = data.countryName ? String(data.countryName) : undefined;
    const resolved: SavedLocation = {
      name,
      region,
      country,
      lat,
      lon,
    };
    saveGeocodeCacheEntry(cacheKey, resolved);
    return resolved;
  } catch {
    return { name: fallback, lat, lon };
  }
}

export async function resolveCityName(
  lat: number,
  lon: number,
  fallback: string = 'Local'
): Promise<string> {
  const loc = await reverseGeocodeLocation(lat, lon, fallback);
  return loc.name;
}

function findCurrentHourIndex(hourlyTimes: string[], currentTimeIso?: string): number {
  if (!Array.isArray(hourlyTimes) || hourlyTimes.length === 0) return 0;
  const targetPrefix = currentTimeIso
    ? currentTimeIso.slice(0, 13)
    : new Date().toISOString().slice(0, 13);
  const exact = hourlyTimes.findIndex((t) => t.startsWith(targetPrefix));
  if (exact >= 0) return exact;

  const nowHour = new Date().getHours();
  return Math.min(nowHour, Math.max(0, hourlyTimes.length - 1));
}

function formatHourLabelFromIso(iso: string): string {
  const match = iso.match(/T(\d{2}):/);
  if (!match) return iso;
  const hour24 = Number(match[1]);
  const suffix = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour12} ${suffix}`;
}

export async function fetchLiveWeather(
  lat: number = -37.8136,
  lon: number = 144.9631,
  cityName?: string
): Promise<WeatherCondition> {
  try {
    const weatherUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,is_day,weather_code,wind_speed_10m&hourly=temperature_2m,weather_code,is_day&daily=temperature_2m_max,temperature_2m_min,sunrise,sunset&timezone=auto&forecast_days=2`;

    const [weatherRes, resolvedCity] = await Promise.all([
      fetch(weatherUrl),
      cityName ? Promise.resolve(cityName) : resolveCityName(lat, lon, 'Melbourne'),
    ]);

    if (!weatherRes.ok) throw new Error('Weather API error');
    const data = await weatherRes.json();

    const current = data.current || {};
    const currentCode = typeof current.weather_code === 'number' ? current.weather_code : 1;
    const isDay = current.is_day === 1;

    const hourlyArr: HourlyForecastItem[] = [];
    if (Array.isArray(data.hourly?.time)) {
      const startIdx = findCurrentHourIndex(data.hourly.time, current.time);
      for (let i = startIdx; i < startIdx + 8 && i < data.hourly.time.length; i++) {
        hourlyArr.push({
          time: i === startIdx ? 'Now' : formatHourLabelFromIso(data.hourly.time[i]),
          temp: Math.round(data.hourly.temperature_2m[i]),
          code: data.hourly.weather_code[i],
          isDay: data.hourly.is_day[i] === 1,
        });
      }
    }

    const result: WeatherCondition = {
      temperature: Math.round(current.temperature_2m ?? DEFAULT_WEATHER.temperature),
      conditionCode: currentCode,
      conditionText: getWeatherConditionText(currentCode),
      isDay,
      high: Math.round(data.daily?.temperature_2m_max?.[0] ?? (current.temperature_2m ?? 20) + 3),
      low: Math.round(data.daily?.temperature_2m_min?.[0] ?? (current.temperature_2m ?? 20) - 4),
      humidity: Math.round(current.relative_humidity_2m ?? 50),
      windSpeed: Math.round(current.wind_speed_10m ?? 10),
      city: resolvedCity,
      hourly: hourlyArr.length > 0 ? hourlyArr : DEFAULT_WEATHER.hourly,
      sunriseIso: Array.isArray(data.daily?.sunrise) ? data.daily.sunrise[0] : undefined,
      sunsetIso: Array.isArray(data.daily?.sunset) ? data.daily.sunset[0] : undefined,
      utcOffsetSeconds:
        typeof data.utc_offset_seconds === 'number' ? data.utc_offset_seconds : undefined,
      timezone: typeof data.timezone === 'string' ? data.timezone : undefined,
      fetchedAt: Date.now(),
    };

    saveCachedWeather(result);
    return result;
  } catch {
    return loadCachedWeather() || { ...DEFAULT_WEATHER, city: cityName || DEFAULT_WEATHER.city };
  }
}

export function getResponsiveSurfaceTokens(polarity: 'light' | 'dark'): Record<string, string> {
  if (polarity === 'dark') {
    return {
      '--bg-primary': '#090f1d',
      '--bg-secondary': '#0f172a',
      '--bg-tertiary': '#182236',
      '--bg-hover': 'rgba(255, 255, 255, 0.1)',
      '--card-bg': '#0f172a',
      '--card-border': 'rgba(255, 255, 255, 0.14)',
      '--modal-bg': '#0f1523',
      '--modal-backdrop': 'rgba(4, 8, 18, 0.56)',
      '--input-bg': 'rgba(255, 255, 255, 0.07)',
      '--input-border': '#7b8ca8',
      '--input-focus': '#60a5fa',
      '--focus-ring': '#93c5fd',
      '--focus-ring-offset': '#090f1d',
      '--text-primary': '#f4f6fa',
      '--text-secondary': '#b8c4d8',
      '--text-tertiary': '#94a3b8',
      '--border': 'rgba(255, 255, 255, 0.14)',
      '--border-light': 'rgba(255, 255, 255, 0.12)',
      '--accent': '#60a5fa',
      '--accent-hover': '#93c5fd',
      '--accent-fg': '#09090b',
      '--accent-text': '#93c5fd',
      '--accent-bg': 'rgba(96, 165, 250, 0.16)',
      '--tag-bg': 'rgba(96, 165, 250, 0.18)',
      '--tag-text': '#93c5fd',
      '--toast-bg': '#182236',
      '--toast-text': '#f4f6fa',
      '--scrollbar-thumb': 'rgba(255, 255, 255, 0.22)',
    };
  }

  return {
    '--bg-primary': '#dceaf7',
    '--bg-secondary': '#ffffff',
    '--bg-tertiary': 'rgba(255, 255, 255, 0.72)',
    '--bg-hover': 'rgba(15, 23, 42, 0.06)',
    '--card-bg': '#ffffff',
    '--card-border': 'rgba(255, 255, 255, 0.74)',
    '--modal-bg': '#ffffff',
    '--modal-backdrop': 'rgba(15, 23, 42, 0.34)',
    '--input-bg': 'rgba(255, 255, 255, 0.55)',
    '--input-border': '#556b82',
    '--input-focus': '#0369a1',
    '--focus-ring': '#0369a1',
    '--focus-ring-offset': '#dceaf7',
    '--text-primary': '#141416',
    '--text-secondary': '#475569',
    '--text-tertiary': '#475569',
    '--border': 'rgba(15, 23, 42, 0.12)',
    '--border-light': 'rgba(15, 23, 42, 0.09)',
    '--accent': '#0369a1',
    '--accent-hover': '#075985',
    '--accent-fg': '#ffffff',
    '--accent-text': '#0369a1',
    '--accent-bg': 'rgba(3, 105, 161, 0.12)',
    '--tag-bg': 'rgba(3, 105, 161, 0.12)',
    '--tag-text': '#0369a1',
    '--toast-bg': '#ffffff',
    '--toast-text': '#141416',
    '--scrollbar-thumb': 'rgba(15, 23, 42, 0.2)',
  };
}
