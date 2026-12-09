import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getThemeModule, mockFetch, resetDatabase, restoreFetch } from '../helpers/setup.js';
import {
  calculateSolarTimeOfDay,
  getSkyPolarity,
  loadResponsiveUiConfig,
  resolveCityName,
  reverseGeocodeLocation,
  saveResponsiveUiConfig,
  DEFAULT_RESPONSIVE_UI_CONFIG,
  RESPONSIVE_UI_CONFIG_KEY,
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

  it('persists once locationMode and detectedLocation independently and validates malformed config', () => {
    assert.equal(DEFAULT_RESPONSIVE_UI_CONFIG.detectedLocation, null);

    saveResponsiveUiConfig({
      ...DEFAULT_RESPONSIVE_UI_CONFIG,
      locationMode: 'once',
      detectedLocation: {
        name: 'Melbourne',
        region: 'Victoria',
        country: 'Australia',
        lat: -37.8136,
        lon: 144.9631,
      },
      manualLocation: {
        name: 'Tokyo',
        country: 'Japan',
        lat: 35.6762,
        lon: 139.6503,
      },
    });

    const reloaded = loadResponsiveUiConfig();
    assert.equal(reloaded.locationMode, 'once');
    assert.deepEqual(reloaded.detectedLocation, {
      name: 'Melbourne',
      region: 'Victoria',
      country: 'Australia',
      lat: -37.8136,
      lon: 144.9631,
    });
    assert.equal(reloaded.manualLocation?.name, 'Tokyo');

    localStorage.setItem(
      RESPONSIVE_UI_CONFIG_KEY,
      JSON.stringify({
        locationMode: 'invalid-mode',
        manualLocation: { name: '', lat: 10, lon: 20 },
        detectedLocation: { name: 'Sydney', lat: 'bad', lon: 151.2 },
      })
    );

    const sanitized = loadResponsiveUiConfig();
    assert.equal(sanitized.locationMode, 'auto');
    assert.equal(sanitized.manualLocation, null);
    assert.equal(sanitized.detectedLocation, null);
  });

  it('reverse-geocodes coordinates to SavedLocation and falls back cleanly on errors', async () => {
    try {
      mockFetch(async (url) => {
        assert.match(url, /reverse-geocode-client/);
        return {
          ok: true,
          json: async () => ({
            city: 'Melbourne',
            principalSubdivision: 'Victoria',
            countryName: 'Australia',
          }),
        };
      });

      const melbourne = await reverseGeocodeLocation(-37.8136, 144.9631);
      assert.deepEqual(melbourne, {
        name: 'Melbourne',
        region: 'Victoria',
        country: 'Australia',
        lat: -37.8136,
        lon: 144.9631,
      });

      mockFetch(async () => ({
        ok: true,
        json: async () => ({
          city: 'Singapore',
          principalSubdivision: 'Singapore',
          countryName: 'Singapore',
        }),
      }));

      const singapore = await reverseGeocodeLocation(1.3521, 103.8198);
      assert.deepEqual(singapore, {
        name: 'Singapore',
        region: undefined,
        country: 'Singapore',
        lat: 1.3521,
        lon: 103.8198,
      });
      assert.equal(await resolveCityName(1.3521, 103.8198), 'Singapore');

      mockFetch(async () => ({ ok: false, status: 503 }));
      const httpFallback = await reverseGeocodeLocation(-33.8688, 151.2093, 'Local');
      assert.deepEqual(httpFallback, { name: 'Local', lat: -33.8688, lon: 151.2093 });

      mockFetch(async () => {
        throw new Error('Network offline');
      });
      const netFallback = await reverseGeocodeLocation(-33.8688, 151.2093, 'FallbackCity');
      assert.deepEqual(netFallback, { name: 'FallbackCity', lat: -33.8688, lon: 151.2093 });
    } finally {
      restoreFetch();
    }
  });

  it('exposes One-Time GPS mode contracts in Responsive UI context, settings panel, and weather pill', () => {
    const contextSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/responsive-ui/ResponsiveUiContext.tsx'),
      'utf8'
    );
    const settingsSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/responsive-ui/ResponsiveSettingsPanel.tsx'),
      'utf8'
    );
    const pillSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/responsive-ui/ResponsiveWeatherPill.tsx'),
      'utf8'
    );

    assert.match(contextSrc, /targetConfig\.locationMode === 'once'/);
    assert.match(contextSrc, /detectOneTimeLocation/);
    assert.match(contextSrc, /enableOneTimeLocation/);
    assert.match(contextSrc, /reverseGeocodeLocation/);

    assert.match(settingsSrc, /One-Time GPS/);
    assert.match(settingsSrc, /Reload Location/);
    assert.match(settingsSrc, /Detect Location/);
    assert.match(settingsSrc, /detectOneTimeLocation/);

    assert.match(pillSrc, /Saved GPS/);
    assert.match(pillSrc, /Reload device location \(One-Time GPS\)/);
    assert.match(pillSrc, /detectOneTimeLocation/);
  });

  it('prevents Franchise Canvas top bar overlap under the floating Responsive UI header', () => {
    const canvasSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/canvas/FranchiseCanvasView.tsx'),
      'utf8'
    );
    const appSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/App.tsx'),
      'utf8'
    );
    const navbarSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/Navbar.tsx'),
      'utf8'
    );
    const ruiCss = fs.readFileSync(
      path.resolve(process.cwd(), 'src/responsive-ui/responsive-ui.css'),
      'utf8'
    );

    assert.match(canvasSrc, /flex-1 min-h-0/);
    assert.match(canvasSrc, /franchise-canvas-topbar shrink-0/);
    assert.doesNotMatch(canvasSrc, /h-\[calc\(100vh-65px\)\]/);

    assert.match(appSrc, /mainTab === 'canvas' \? 'h-dvh overflow-hidden' : 'min-h-screen'/);
    assert.match(appSrc, /window\.scrollTo\(0, 0\)/);

    assert.match(navbarSrc, /<header className="hidden md:block shrink-0 sticky/);
    assert.match(navbarSrc, /<span className="truncate">Search movies & TV shows to add\.\.\.<\/span>/);
    assert.match(navbarSrc, /whitespace-nowrap/);

    assert.match(ruiCss, /\.franchise-canvas-topbar/);
    assert.match(ruiCss, /margin:\s*12px auto 0/);
  });
});
