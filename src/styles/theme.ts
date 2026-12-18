/**
 * Theme & Color Presets System (Ported from App Directory)
 */

import type {
  ThemeTokens,
  ThemePreset,
  ThemeMode,
  ResolvedThemePolarity,
  GenreColors,
  RgbColor,
  GenreTagStyle
} from '../types';
import { db } from '../db';
import { notifyLocalMutation } from '../services/cloudSync/merger';
import {
  calculateSolarTimeOfDay,
  getResponsiveSurfaceTokens,
  getSkyPolarity,
  loadCachedWeather,
  loadResponsiveUiConfig
} from '../responsive-ui/atmosphereService';

export const THEME_KEY = 'bingelog_theme';
export const ACTIVE_PRESET_KEY = 'bingelog_active_preset';
export const CUSTOM_THEME_KEY = 'bingelog_custom_colors';
export const GENRE_COLORS_KEY = 'bingelog_genre_colors';

export async function persistThemeSetting(key: string, value: string | null): Promise<void> {
  const now = new Date().toISOString();
  try {
    if (typeof localStorage !== 'undefined') {
      if (value === null) {
        localStorage.removeItem(key);
        localStorage.setItem(`${key}_updated_at`, now);
      } else {
        localStorage.setItem(key, value);
        localStorage.setItem(`${key}_updated_at`, now);
      }
    }
    if (db && db.settings) {
      if (value === null) {
        await db.settings.put({ key, value: null, updatedAt: now });
      } else {
        await db.settings.put({ key, value, updatedAt: now });
      }
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }
  notifyLocalMutation();
}

export function applyThemeSettingsFromRecord(settings?: Record<string, unknown> | null): ThemeMode | null {
  if (!settings) return null;
  let changed = false;
  let newMode: ThemeMode | null = null;

  if (typeof settings[THEME_KEY] === 'string') {
    const val = settings[THEME_KEY] as ThemeMode;
    if (val === 'light' || val === 'dark' || val === 'responsive-ui') {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(THEME_KEY, val);
      }
      if (typeof document !== 'undefined') {
        const polarity = resolveThemePolarity(val);
        if (val === 'responsive-ui') {
          document.documentElement.setAttribute('data-mode', 'responsive-ui');
        } else {
          document.documentElement.removeAttribute('data-mode');
        }
        document.documentElement.setAttribute('data-theme', polarity);
        document.documentElement.classList?.toggle('dark', polarity === 'dark');
      }
      newMode = val;
      changed = true;
    }
  }

  if (typeof settings[ACTIVE_PRESET_KEY] === 'string') {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(ACTIVE_PRESET_KEY, settings[ACTIVE_PRESET_KEY] as string);
    }
    changed = true;
  } else if (settings[ACTIVE_PRESET_KEY] === null) {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(ACTIVE_PRESET_KEY);
    }
    changed = true;
  }

  if (settings[CUSTOM_THEME_KEY] !== undefined && settings[CUSTOM_THEME_KEY] !== null) {
    const val = typeof settings[CUSTOM_THEME_KEY] === 'string'
      ? (settings[CUSTOM_THEME_KEY] as string)
      : JSON.stringify(settings[CUSTOM_THEME_KEY]);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CUSTOM_THEME_KEY, val);
    }
    changed = true;
  } else if (settings[CUSTOM_THEME_KEY] === null) {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(CUSTOM_THEME_KEY);
    }
    changed = true;
  }

  if (settings[GENRE_COLORS_KEY] !== undefined && settings[GENRE_COLORS_KEY] !== null) {
    const val = typeof settings[GENRE_COLORS_KEY] === 'string'
      ? (settings[GENRE_COLORS_KEY] as string)
      : JSON.stringify(settings[GENRE_COLORS_KEY]);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(GENRE_COLORS_KEY, val);
    }
    changed = true;
  } else if (settings[GENRE_COLORS_KEY] === null) {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(GENRE_COLORS_KEY);
    }
    changed = true;
  }

  const finalMode = getStoredThemeMode();
  if (changed) {
    applyPresetPaletteForMode(finalMode);
  }

  return newMode || finalMode;
}

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'default',
    name: 'Modern Apple',
    desc: 'Clean porcelain slate & sleek dark glassmorphism',
    dark: {
      '--bg-primary': '#0d0d0f',
      '--bg-secondary': '#1c1c1e',
      '--card-bg': '#1c1c1e',
      '--bg-hover': '#3a3a3c',
      '--text-primary': '#f5f5f7',
      '--text-secondary': '#a1a1a6',
      '--text-tertiary': '#8e8e93',
      '--border-light': '#2c2c2e',
      '--input-border': '#76767a',
      '--accent': '#0a84ff',
      '--accent-hover': '#409cff',
      '--accent-fg': '#09090b',
      '--accent-text': '#409cff',
      '--focus-ring': '#60a5fa',
      '--focus-ring-offset': '#0d0d0f',
      '--tag-bg': 'rgba(10,132,255,0.15)',
      '--tag-text': '#409cff'
    },
    light: {
      '--bg-primary': '#f5f5f7',
      '--bg-secondary': '#ffffff',
      '--card-bg': '#ffffff',
      '--bg-hover': '#e8e8ec',
      '--text-primary': '#1d1d1f',
      '--text-secondary': '#6e6e73',
      '--text-tertiary': '#636366',
      '--border-light': '#e5e5ea',
      '--input-border': '#76767a',
      '--accent': '#0071e3',
      '--accent-hover': '#0077ed',
      '--accent-fg': '#ffffff',
      '--accent-text': '#0066cc',
      '--focus-ring': '#005fcc',
      '--focus-ring-offset': '#f5f5f7',
      '--tag-bg': 'rgba(0,113,227,0.1)',
      '--tag-text': '#0066cc'
    },
    swatches: {
      dark: ['#0d0d0f', '#1c1c1e', '#0a84ff', '#f5f5f7'],
      light: ['#f5f5f7', '#ffffff', '#0071e3', '#1d1d1f']
    }
  },
  {
    id: 'midnight-sapphire',
    name: 'Ocean Sapphire',
    desc: 'Deep navy obsidian & crisp polar azure',
    dark: {
      '--bg-primary': '#0b1329',
      '--bg-secondary': '#111c44',
      '--card-bg': '#152259',
      '--bg-hover': '#1e2f75',
      '--text-primary': '#f0f9ff',
      '--text-secondary': '#94a3b8',
      '--text-tertiary': '#94a3b8',
      '--border-light': '#1e293b',
      '--input-border': '#7b8ca8',
      '--accent': '#38bdf8',
      '--accent-hover': '#7dd3fc',
      '--accent-fg': '#09090b',
      '--accent-text': '#38bdf8',
      '--focus-ring': '#7dd3fc',
      '--focus-ring-offset': '#0b1329',
      '--tag-bg': 'rgba(56,189,248,0.15)',
      '--tag-text': '#38bdf8'
    },
    light: {
      '--bg-primary': '#f0f7ff',
      '--bg-secondary': '#ffffff',
      '--card-bg': '#ffffff',
      '--bg-hover': '#e0f0fe',
      '--text-primary': '#0c2744',
      '--text-secondary': '#486581',
      '--text-tertiary': '#486581',
      '--border-light': '#d0e5f9',
      '--input-border': '#5b7694',
      '--accent': '#0369a1',
      '--accent-hover': '#075985',
      '--accent-fg': '#ffffff',
      '--accent-text': '#0369a1',
      '--focus-ring': '#0369a1',
      '--focus-ring-offset': '#f0f7ff',
      '--tag-bg': 'rgba(3,105,161,0.12)',
      '--tag-text': '#0369a1'
    },
    swatches: {
      dark: ['#0b1329', '#152259', '#38bdf8', '#f0f9ff'],
      light: ['#f0f7ff', '#ffffff', '#0369a1', '#0c2744']
    }
  },
  {
    id: 'cyberpunk-neon',
    name: 'Cyberpunk Neon',
    desc: 'Onyx night & vivid fuchsia / magenta',
    dark: {
      '--bg-primary': '#09090b',
      '--bg-secondary': '#18181b',
      '--card-bg': '#18181b',
      '--bg-hover': '#27272a',
      '--text-primary': '#fafafa',
      '--text-secondary': '#a1a1aa',
      '--text-tertiary': '#a1a1aa',
      '--border-light': '#27272a',
      '--input-border': '#7c7c84',
      '--accent': '#ec4899',
      '--accent-hover': '#f472b6',
      '--accent-fg': '#09090b',
      '--accent-text': '#f472b6',
      '--focus-ring': '#f472b6',
      '--focus-ring-offset': '#09090b',
      '--tag-bg': 'rgba(236,72,153,0.18)',
      '--tag-text': '#f472b6'
    },
    light: {
      '--bg-primary': '#fdf4f8',
      '--bg-secondary': '#ffffff',
      '--card-bg': '#ffffff',
      '--bg-hover': '#fce7f3',
      '--text-primary': '#3f0c2c',
      '--text-secondary': '#831843',
      '--text-tertiary': '#831843',
      '--border-light': '#fbcfe8',
      '--input-border': '#8b5e75',
      '--accent': '#db2777',
      '--accent-hover': '#be185d',
      '--accent-fg': '#ffffff',
      '--accent-text': '#be185d',
      '--focus-ring': '#be185d',
      '--focus-ring-offset': '#fdf4f8',
      '--tag-bg': 'rgba(219,39,119,0.12)',
      '--tag-text': '#be185d'
    },
    swatches: {
      dark: ['#09090b', '#18181b', '#ec4899', '#fafafa'],
      light: ['#fdf4f8', '#ffffff', '#db2777', '#3f0c2c']
    }
  },
  {
    id: 'emerald-forest',
    name: 'Emerald Forest',
    desc: 'Deep pine woods & fresh botanical sage',
    dark: {
      '--bg-primary': '#041c14',
      '--bg-secondary': '#062c20',
      '--card-bg': '#0b3b2c',
      '--bg-hover': '#124e3c',
      '--text-primary': '#ecfdf5',
      '--text-secondary': '#a7f3d0',
      '--text-tertiary': '#86efac',
      '--border-light': '#064e3b',
      '--input-border': '#689e89',
      '--accent': '#10b981',
      '--accent-hover': '#34d399',
      '--accent-fg': '#09090b',
      '--accent-text': '#34d399',
      '--focus-ring': '#34d399',
      '--focus-ring-offset': '#041c14',
      '--tag-bg': 'rgba(16,185,129,0.18)',
      '--tag-text': '#34d399'
    },
    light: {
      '--bg-primary': '#f0fdf4',
      '--bg-secondary': '#ffffff',
      '--card-bg': '#ffffff',
      '--bg-hover': '#dcfce7',
      '--text-primary': '#064e3b',
      '--text-secondary': '#047857',
      '--text-tertiary': '#047857',
      '--border-light': '#bbf7d0',
      '--input-border': '#4d7c68',
      '--accent': '#047857',
      '--accent-hover': '#065f46',
      '--accent-fg': '#ffffff',
      '--accent-text': '#047857',
      '--focus-ring': '#047857',
      '--focus-ring-offset': '#f0fdf4',
      '--tag-bg': 'rgba(4,120,87,0.12)',
      '--tag-text': '#047857'
    },
    swatches: {
      dark: ['#041c14', '#0b3b2c', '#10b981', '#ecfdf5'],
      light: ['#f0fdf4', '#ffffff', '#047857', '#064e3b']
    }
  },
  {
    id: 'sunset-amber',
    name: 'Sunset Amber',
    desc: 'Volcanic charcoal & warm coral sand',
    dark: {
      '--bg-primary': '#1c1917',
      '--bg-secondary': '#292524',
      '--card-bg': '#292524',
      '--bg-hover': '#44403c',
      '--text-primary': '#fafaf9',
      '--text-secondary': '#a8a29e',
      '--text-tertiary': '#a8a29e',
      '--border-light': '#44403c',
      '--input-border': '#8f8780',
      '--accent': '#f97316',
      '--accent-hover': '#fb923c',
      '--accent-fg': '#09090b',
      '--accent-text': '#fb923c',
      '--focus-ring': '#fb923c',
      '--focus-ring-offset': '#1c1917',
      '--tag-bg': 'rgba(249,115,22,0.18)',
      '--tag-text': '#fb923c'
    },
    light: {
      '--bg-primary': '#fff7ed',
      '--bg-secondary': '#ffffff',
      '--card-bg': '#ffffff',
      '--bg-hover': '#ffedd5',
      '--text-primary': '#431407',
      '--text-secondary': '#9a3412',
      '--text-tertiary': '#9a3412',
      '--border-light': '#fed7aa',
      '--input-border': '#8c6d56',
      '--accent': '#c2410c',
      '--accent-hover': '#9a3412',
      '--accent-fg': '#ffffff',
      '--accent-text': '#c2410c',
      '--focus-ring': '#c2410c',
      '--focus-ring-offset': '#fff7ed',
      '--tag-bg': 'rgba(194,65,12,0.12)',
      '--tag-text': '#c2410c'
    },
    swatches: {
      dark: ['#1c1917', '#292524', '#f97316', '#fafaf9'],
      light: ['#fff7ed', '#ffffff', '#c2410c', '#431407']
    }
  },
  {
    id: 'rose-velvet',
    name: 'Rose Velvet',
    desc: 'Plum midnight & delicate blush rosé',
    dark: {
      '--bg-primary': '#1a101f',
      '--bg-secondary': '#291830',
      '--card-bg': '#291830',
      '--bg-hover': '#3d2348',
      '--text-primary': '#fff1f2',
      '--text-secondary': '#fda4af',
      '--text-tertiary': '#fda4af',
      '--border-light': '#4c1d35',
      '--input-border': '#9c7082',
      '--accent': '#f43f5e',
      '--accent-hover': '#fb7185',
      '--accent-fg': '#09090b',
      '--accent-text': '#fb7185',
      '--focus-ring': '#fb7185',
      '--focus-ring-offset': '#1a101f',
      '--tag-bg': 'rgba(244,63,94,0.18)',
      '--tag-text': '#fb7185'
    },
    light: {
      '--bg-primary': '#fff1f2',
      '--bg-secondary': '#ffffff',
      '--card-bg': '#ffffff',
      '--bg-hover': '#ffe4e6',
      '--text-primary': '#4c0519',
      '--text-secondary': '#9f1239',
      '--text-tertiary': '#9f1239',
      '--border-light': '#fecdd3',
      '--input-border': '#916270',
      '--accent': '#e11d48',
      '--accent-hover': '#be123c',
      '--accent-fg': '#ffffff',
      '--accent-text': '#be123c',
      '--focus-ring': '#be123c',
      '--focus-ring-offset': '#fff1f2',
      '--tag-bg': 'rgba(225,29,72,0.12)',
      '--tag-text': '#be123c'
    },
    swatches: {
      dark: ['#1a101f', '#291830', '#f43f5e', '#fff1f2'],
      light: ['#fff1f2', '#ffffff', '#e11d48', '#4c0519']
    }
  },
  {
    id: 'nordic-frost',
    name: 'Nordic Frost',
    desc: 'Polar slate & icy Scandinavian breeze',
    dark: {
      '--bg-primary': '#242933',
      '--bg-secondary': '#2e3440',
      '--card-bg': '#2e3440',
      '--bg-hover': '#3b4252',
      '--text-primary': '#eceff4',
      '--text-secondary': '#d8dee9',
      '--text-tertiary': '#cbd5e1',
      '--border-light': '#3b4252',
      '--input-border': '#8591a6',
      '--accent': '#88c0d0',
      '--accent-hover': '#81a1c1',
      '--accent-fg': '#09090b',
      '--accent-text': '#88c0d0',
      '--focus-ring': '#88c0d0',
      '--focus-ring-offset': '#242933',
      '--tag-bg': 'rgba(136,192,208,0.18)',
      '--tag-text': '#88c0d0'
    },
    light: {
      '--bg-primary': '#f4f6f9',
      '--bg-secondary': '#ffffff',
      '--card-bg': '#ffffff',
      '--bg-hover': '#e5e9f0',
      '--text-primary': '#2e3440',
      '--text-secondary': '#4c566a',
      '--text-tertiary': '#4c566a',
      '--border-light': '#d8dee9',
      '--input-border': '#64748b',
      '--accent': '#43638a',
      '--accent-hover': '#365173',
      '--accent-fg': '#ffffff',
      '--accent-text': '#43638a',
      '--focus-ring': '#43638a',
      '--focus-ring-offset': '#f4f6f9',
      '--tag-bg': 'rgba(67,99,138,0.12)',
      '--tag-text': '#43638a'
    },
    swatches: {
      dark: ['#242933', '#2e3440', '#88c0d0', '#eceff4'],
      light: ['#f4f6f9', '#ffffff', '#43638a', '#2e3440']
    }
  }
];

export function hexToRgb(hex?: string | null): RgbColor | null {
  if (!hex) return null;
  let clean = hex.replace('#', '');
  if (clean.length === 3) {
    clean = clean.split('').map(c => c + c).join('');
  }
  if (clean.length !== 6) return null;
  const num = parseInt(clean, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  return '#' + [r, g, b].map(x => x.toString(16).padStart(2, '0')).join('');
}

export function hslToHex(h: number, s: number, l: number): string {
  s /= 100;
  l /= 100;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const color = l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
    return Math.round(255 * color).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

export function getActivePreset(): ThemePreset {
  const id = (typeof localStorage !== 'undefined' ? localStorage.getItem(ACTIVE_PRESET_KEY) : null) || 'default';
  return THEME_PRESETS.find(p => p.id === id) || THEME_PRESETS[0];
}

export function applyCustomThemeProperties(
  colorsObj?: Partial<ThemeTokens> | Record<string, string | undefined> | null
): void {
  if (!colorsObj || typeof document === 'undefined') return;
  const root = document.documentElement;
  Object.entries(colorsObj).forEach(([prop, val]) => {
    if (val) {
      root.style.setProperty(prop, val);
    }
  });
  if (colorsObj['--card-bg']) {
    root.style.setProperty('--modal-bg', colorsObj['--card-bg']);
  }
  if (colorsObj['--bg-primary']) {
    root.style.setProperty('--input-bg', colorsObj['--bg-primary']);
  }
  if (colorsObj['--border-light']) {
    if (!colorsObj['--input-border']) {
      root.style.setProperty('--input-border', colorsObj['--border-light']);
    }
    root.style.setProperty('--card-border', colorsObj['--border-light']);
  }
}

export function clearCustomThemeProperties(): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  [
    '--bg-primary',
    '--bg-secondary',
    '--bg-tertiary',
    '--card-bg',
    '--modal-bg',
    '--input-bg',
    '--input-border',
    '--card-border',
    '--bg-hover',
    '--text-primary',
    '--text-secondary',
    '--text-tertiary',
    '--border-light',
    '--accent',
    '--accent-hover',
    '--accent-fg',
    '--accent-text',
    '--focus-ring',
    '--focus-ring-offset',
    '--tag-bg',
    '--tag-text'
  ].forEach(prop => root.style.removeProperty(prop));
}

export function getStoredThemeMode(): ThemeMode {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(THEME_KEY);
      if (saved === 'light' || saved === 'dark' || saved === 'responsive-ui') {
        return saved;
      }
    }
  } catch {
    // Ignore storage errors
  }
  return 'dark';
}

export function resolveThemePolarity(mode: ThemeMode): ResolvedThemePolarity {
  if (mode === 'light' || mode === 'dark') return mode;
  const cfg = loadResponsiveUiConfig();
  if (cfg.skyOverride !== 'auto') {
    return getSkyPolarity(cfg.skyOverride);
  }
  const cached = loadCachedWeather();
  return getSkyPolarity(calculateSolarTimeOfDay(cached));
}

export function applyResponsiveUiPalette(polarity: ResolvedThemePolarity): void {
  clearCustomThemeProperties();
  applyCustomThemeProperties(getResponsiveSurfaceTokens(polarity));

  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(CUSTOM_THEME_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          const overrides = (parsed as Record<string, Record<string, string>>)[polarity] || (parsed as Record<string, string>);
          if (overrides && typeof overrides === 'object') {
            applyCustomThemeProperties(overrides);
          }
        }
      }
    }
  } catch {
    // Ignore JSON parse errors
  }
}

export function applyPresetPaletteForMode(mode: ThemeMode = 'dark'): void {
  if (mode === 'responsive-ui') {
    applyResponsiveUiPalette(resolveThemePolarity('responsive-ui'));
    return;
  }
  const preset = getActivePreset();
  const colors = preset[mode] || preset.dark;
  clearCustomThemeProperties();
  applyCustomThemeProperties(colors);

  // Apply custom user overrides if present
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(CUSTOM_THEME_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          const overrides = (parsed as Record<string, Record<string, string>>)[mode] || (parsed as Record<string, string>);
          if (overrides && typeof overrides === 'object') {
            applyCustomThemeProperties(overrides);
          }
        }
      }
    }
  } catch {
    // Ignore JSON parse errors
  }
}

export function setThemeMode(mode: ThemeMode): ThemeMode {
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    if (mode === 'responsive-ui') {
      const polarity = resolveThemePolarity('responsive-ui');
      root.setAttribute('data-mode', 'responsive-ui');
      root.setAttribute('data-theme', polarity);
      root.classList?.toggle('dark', polarity === 'dark');
    } else {
      root.removeAttribute('data-mode');
      root.setAttribute('data-theme', mode);
      root.classList?.toggle('dark', mode === 'dark');
    }
  }
  void persistThemeSetting(THEME_KEY, mode);
  applyPresetPaletteForMode(mode);
  return mode;
}

export function initTheme(): ThemeMode {
  const theme = getStoredThemeMode();
  if (typeof document !== 'undefined') {
    const polarity = resolveThemePolarity(theme);
    if (theme === 'responsive-ui') {
      document.documentElement.setAttribute('data-mode', 'responsive-ui');
    } else {
      document.documentElement.removeAttribute('data-mode');
    }
    document.documentElement.setAttribute('data-theme', polarity);
    document.documentElement.classList?.toggle('dark', polarity === 'dark');
  }
  applyPresetPaletteForMode(theme);
  return theme;
}

export function toggleThemeMode(): ThemeMode {
  const current = (typeof document !== 'undefined' ? document.documentElement.getAttribute('data-theme') : 'dark') || 'dark';
  const next: ResolvedThemePolarity = current === 'dark' ? 'light' : 'dark';
  return setThemeMode(next) as ResolvedThemePolarity;
}

export function cycleThemeMode(): ThemeMode {
  const current = getStoredThemeMode();
  const next: ThemeMode =
    current === 'dark' ? 'light' : current === 'light' ? 'responsive-ui' : 'dark';
  return setThemeMode(next);
}

export function getGenreColors(): GenreColors {
  try {
    if (typeof localStorage === 'undefined') return {};
    const saved = localStorage.getItem(GENRE_COLORS_KEY);
    return saved ? (JSON.parse(saved) as GenreColors) : {};
  } catch {
    return {};
  }
}

export function setGenreColor(genreName: string, color?: string | null): GenreColors {
  const current = getGenreColors();
  if (color) {
    current[genreName.toLowerCase()] = color;
  } else {
    delete current[genreName.toLowerCase()];
  }
  void persistThemeSetting(GENRE_COLORS_KEY, JSON.stringify(current));
  return current;
}

export function getGenreTagStyle(genreName?: string | null): GenreTagStyle {
  if (!genreName) {
    return {
      backgroundColor: 'var(--tag-bg, rgba(10,132,255,0.12))',
      color: 'var(--tag-text, #0a84ff)',
      borderColor: 'transparent'
    };
  }
  const genreColors = getGenreColors();
  const color = genreColors[genreName.toLowerCase()];
  if (!color) {
    return {
      backgroundColor: 'var(--tag-bg, rgba(10,132,255,0.12))',
      color: 'var(--tag-text, #0a84ff)',
      borderColor: 'transparent'
    };
  }
  const rgb = hexToRgb(color);
  if (!rgb) return { color, backgroundColor: 'transparent', borderColor: color };
  const isDark = document.documentElement.getAttribute('data-theme') !== 'light';
  const bgAlpha = isDark ? 0.2 : 0.12;
  const borderAlpha = isDark ? 0.4 : 0.25;
  return {
    color,
    backgroundColor: `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${bgAlpha})`,
    borderColor: `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${borderAlpha})`
  };
}
