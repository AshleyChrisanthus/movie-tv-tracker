# Feature: Native `Responsive UI` Mode — Living Sky, Solar Polarity & Frosted Surfaces (Issue #62)

## 📌 Summary
Add **Responsive UI** as a first-class 3rd appearance mode (`light` | `dark` | `responsive-ui`) alongside Light and Dark modes, bringing a living painterly sky atmosphere, location-synced weather & solar polarity, squircle corner radii (`26px` cards, `32px` sheets, capsule buttons), frosted translucent glass surfaces, a compact header Weather & Sky pill with forecast popover, and an optional ambient clock & weather banner.

---

## 🛠️ Key Capabilities
1. **Portable `src/responsive-ui/` Module:**
   - `types.ts` & `atmosphereService.ts`: Open-Meteo live weather & forecast, Open-Meteo geocoding city search, BigDataCloud reverse geocoding, and location-accurate solar phase computation (`dawn`, `day`, `goldenHour`, `dusk`, `night`) using real `sunrise` / `sunset` and `utc_offset_seconds`.
   - `ResponsiveUiContext.tsx`: Visibility-aware 1-minute solar clock ticker + 15-minute weather refresh, dynamic `data-mode="responsive-ui"` and sky-synced `data-theme="light" | "dark"` polarity switching.
   - `ResponsiveAtmosphere.tsx`: Multi-layered sky gradient, horizon bloom, drifting clouds, overcast/rain veil, clear-night twinkling stars, rain streaks, snow drift, and anti-banding `fractalNoise` grain.
   - `ResponsiveWeatherPill.tsx`: Header pill + One-UI-inspired forecast popover with hourly strip and quick sky-phase switcher.
   - `ResponsiveAmbientBanner.tsx`: Opt-in location-synced date/time & weather strip.
   - `ResponsiveSettingsPanel.tsx`: Auto (GPS) vs. Manual City search picker, Sky Phase override, and particle/surface toggles inside `ThemeModal`.
   - `responsive-ui.css`: Scoped `[data-mode="responsive-ui"]` squircle radii, frosted glass surfaces, floating header chrome, and animations.
2. **Theme & Cloud Sync Integration:**
   - Extended `ThemeMode` to `'light' | 'dark' | 'responsive-ui'` in `src/types/theme.ts` and `src/styles/theme.ts` (including Dexie settings & cloud sync hydration via `applyThemeSettingsFromRecord`).
   - Upgraded `ThemeModal.tsx` with a 3-way Appearance Mode selector (`Light` | `Dark` | `Responsive UI`) and contextual settings panel.
   - Wired `ResponsiveUiProvider`, `ResponsiveAtmosphere`, `ResponsiveWeatherPill` (in `Navbar.tsx`), and `ResponsiveAmbientBanner` in `src/App.tsx`.
3. **Verification:**
   - `tests/tier1-features/responsive-ui-mode.test.js` covering solar phase calculation, sky polarity mapping, config persistence, and `setThemeMode('responsive-ui')` DOM/sync hydration.
