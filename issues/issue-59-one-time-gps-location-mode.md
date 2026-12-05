# Feature: Add One-Time GPS Location Mode for Responsive UI (Issue #59)

## 📌 Summary
Add **One-Time GPS** (`'once'`) as a middle location source option between **Auto GPS** (`'auto'`, periodic device geolocation checks) and **Manual City** (`'manual'`, manual city search). It prompts device geolocation once, reverse-geocodes and saves the detected location in `localStorage`, and reuses that saved location across weather refreshes and page reloads until the user manually clicks **Reload Location**.

---

## 🛠️ Key Capabilities
1. **3-Way Location Source Control (`Auto GPS` | `One-Time GPS` | `Manual City`):**
   - Extends `LocationSourceMode` in `src/responsive-ui/types.ts` to `'auto' | 'once' | 'manual'` and adds `detectedLocation: SavedLocation | null` to `ResponsiveUiConfig`.
   - Preserves `manualLocation` and `detectedLocation` independently when switching between modes.
2. **One-Time Detection & Reverse Geocoding (`src/responsive-ui/atmosphereService.ts`):**
   - Adds `reverseGeocodeLocation(lat, lon, fallback)` using BigDataCloud reverse geocoding to populate `name`, `region`, `country`, `lat`, and `lon`.
   - Validates `locationMode`, `manualLocation`, and `detectedLocation` safely in `loadResponsiveUiConfig()`.
3. **Reuse Until Manual Reload & Inline Error Handling (`src/responsive-ui/ResponsiveUiContext.tsx`, `ResponsiveSettingsPanel.tsx`, `ResponsiveWeatherPill.tsx`):**
   - Prompts `navigator.geolocation.getCurrentPosition` once when selecting `One-Time GPS` without a saved `detectedLocation`, or when clicking **Reload Location** in Theme Settings or the Weather Popover.
   - Reuses saved `detectedLocation` on 15-minute timers, weather refresh clicks, and page reloads without re-prompting geolocation.
   - Displays concise inline errors if geolocation is unsupported, denied, unavailable, or times out, while preserving any previously saved `detectedLocation`.
4. **Verification:**
   - `tests/tier1-features/responsive-ui-mode.test.js` covers `detectedLocation` persistence, `locationMode` validation, `reverseGeocodeLocation()` / `resolveCityName()` fallback behavior, and component/context integration contracts.
