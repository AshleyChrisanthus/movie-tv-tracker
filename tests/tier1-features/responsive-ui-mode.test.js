import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { getThemeModule, resetDatabase } from '../helpers/setup.js';
import {
  calculateSolarTimeOfDay,
  getSkyPolarity,
  loadResponsiveUiConfig,
  saveResponsiveUiConfig,
  DEFAULT_RESPONSIVE_UI_CONFIG,
} from '../../src/responsive-ui/atmosphereService.ts';

describe('Tier 1: Responsive UI Mode & Solar Atmosphere', () => {
  beforeEach(async () => {
    await resetDatabase();
    localStorage.clear();
  });

  it('computes accurate solar phases from sunrise/sunset and UTC offset', () => {
    const baseWeather = {
      temperature: 22,
      conditionCode: 0,
      conditionText: 'Clear sky',
      isDay: true,
      high: 25,
      low: 15,
      humidity: 55,
      windSpeed: 10,
      city: 'London',
      hourly: [],
      sunriseIso: '2026-12-03T06:00',
      sunsetIso: '2026-12-03T18:00',
      utcOffsetSeconds: 0,
    };

    assert.equal(calculateSolarTimeOfDay(baseWeather, new Date('2026-12-03T05:30:00Z')), 'dawn');
    assert.equal(calculateSolarTimeOfDay(baseWeather, new Date('2026-12-03T12:00:00Z')), 'day');
    assert.equal(calculateSolarTimeOfDay(baseWeather, new Date('2026-12-03T17:00:00Z')), 'goldenHour');
    assert.equal(calculateSolarTimeOfDay(baseWeather, new Date('2026-12-03T18:30:00Z')), 'dusk');
    assert.equal(calculateSolarTimeOfDay(baseWeather, new Date('2026-12-03T22:00:00Z')), 'night');
  });

  it('maps sky phases to surface polarity with night as the only dark polarity', () => {
    assert.equal(getSkyPolarity('dawn'), 'light');
    assert.equal(getSkyPolarity('day'), 'light');
    assert.equal(getSkyPolarity('goldenHour'), 'light');
    assert.equal(getSkyPolarity('dusk'), 'light');
    assert.equal(getSkyPolarity('night'), 'dark');
  });

  it('persists and merges Responsive UI configuration safely', () => {
    const initial = loadResponsiveUiConfig();
    assert.deepEqual(initial, DEFAULT_RESPONSIVE_UI_CONFIG);

    saveResponsiveUiConfig({
      ...initial,
      locationMode: 'manual',
      manualLocation: {
        name: 'Tokyo',
        country: 'Japan',
        lat: 35.6762,
        lon: 139.6503,
        timezone: 'Asia/Tokyo',
      },
      skyOverride: 'goldenHour',
      showAmbientHeader: true,
    });

    const reloaded = loadResponsiveUiConfig();
    assert.equal(reloaded.locationMode, 'manual');
    assert.equal(reloaded.manualLocation?.name, 'Tokyo');
    assert.equal(reloaded.skyOverride, 'goldenHour');
    assert.equal(reloaded.showAmbientHeader, true);
  });

  it('activates Responsive UI mode via setThemeMode and cloud settings hydration', async () => {
    const { setThemeMode, getStoredThemeMode, applyThemeSettingsFromRecord, THEME_KEY } =
      await getThemeModule();

    saveResponsiveUiConfig({
      ...DEFAULT_RESPONSIVE_UI_CONFIG,
      skyOverride: 'dusk',
    });

    setThemeMode('responsive-ui');
    assert.equal(getStoredThemeMode(), 'responsive-ui');
    assert.equal(document.documentElement.getAttribute('data-mode'), 'responsive-ui');
    assert.equal(document.documentElement.getAttribute('data-theme'), 'light');

    saveResponsiveUiConfig({
      ...DEFAULT_RESPONSIVE_UI_CONFIG,
      skyOverride: 'night',
    });

    const hydrated = applyThemeSettingsFromRecord({ [THEME_KEY]: 'responsive-ui' });
    assert.equal(hydrated, 'responsive-ui');
    assert.equal(document.documentElement.getAttribute('data-mode'), 'responsive-ui');
    assert.equal(document.documentElement.getAttribute('data-theme'), 'dark');

    setThemeMode('dark');
    assert.equal(document.documentElement.getAttribute('data-mode'), null);
    assert.equal(document.documentElement.getAttribute('data-theme'), 'dark');
  });
});
