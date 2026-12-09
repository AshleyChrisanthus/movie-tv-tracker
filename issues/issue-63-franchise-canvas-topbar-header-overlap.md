# Bug: Franchise Canvas Top Bar Hidden Under Floating Responsive UI Header (Issue #63)

## 📌 Summary
Fix an overlap bug in **Franchise Canvas** view (most visible in **Responsive UI** mode) where the canvas toolbar (`Add / Import Series`, board selector, layout controls) became trapped behind the floating sticky desktop `<header>` and could not be clicked.

---

## 🔍 Root Cause
1. `.rui-app-shell` in `src/App.tsx` used `min-h-screen` on the `'canvas'` tab and `handleMainTabChange` did not reset `window.scrollY` when switching from a scrolled Library view.
2. `FranchiseCanvasView` hardcoded `h-[calc(100vh-65px)]` instead of flexing within the remaining viewport height.
3. In Responsive UI mode (`src/responsive-ui/responsive-ui.css`), the floating pill header sits at `top: 12px` with `margin: 12px auto 0` and wrapped onto multiple lines when `ResponsiveWeatherPill` was visible, pushing total document height past `100vh` and allowing the `z-30` sticky header to cover the `z-10` canvas toolbar.

---

## 🛠️ Changes
1. **Viewport-Locked Canvas Shell (`src/App.tsx`):**
   - Reset scroll (`window.scrollTo(0, 0)`) when switching to `'canvas'`.
   - Switch `.rui-app-shell` to `h-dvh overflow-hidden` when `mainTab === 'canvas'` so the canvas view never scrolls under the sticky header.
2. **Flex-Fill Canvas & Non-Collapsing Toolbar (`src/components/canvas/FranchiseCanvasView.tsx`):**
   - Replaced `h-[calc(100vh-65px)]` with `franchise-canvas-view flex-1 min-h-0 flex flex-col ... pb-20 md:pb-0`.
   - Marked the canvas top bar with `franchise-canvas-topbar shrink-0`.
3. **Single-Row Desktop Navbar (`src/components/Navbar.tsx`):**
   - Added `shrink-0` to `<header>` and brand/action groups, `truncate` to the global search placeholder, and `whitespace-nowrap` to action buttons so the floating header stays single-line and compact.
4. **Responsive UI Canvas Chrome (`src/responsive-ui/responsive-ui.css`):**
   - Made `.franchise-canvas-view` background transparent so the living sky atmosphere shows behind the canvas.
   - Styled `.franchise-canvas-topbar` on desktop (`>= 768px`) as a matching frosted pill with `margin: 12px auto 0` below the floating header.
5. **Verification (`tests/tier1-features/responsive-ui-mode.test.js`):**
   - Added regression assertions covering the viewport-locked shell, flex canvas sizing, single-row navbar classes, and `.franchise-canvas-topbar` spacing.
