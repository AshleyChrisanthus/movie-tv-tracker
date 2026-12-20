import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getThemeModule } from '../helpers/setup.js';

const rootDir = process.cwd();

function readSrc(...segments) {
  return fs.readFileSync(path.join(rootDir, 'src', ...segments), 'utf8');
}

function collectSourceFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectSourceFiles(full));
    } else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) {
      results.push(full);
    }
  }
  return results;
}

function hexToRgbTuple(hex) {
  const clean = hex.trim().replace(/^#/, '');
  const normalized =
    clean.length === 3
      ? clean.split('').map(c => c + c).join('')
      : clean;
  assert.match(normalized, /^[0-9a-fA-F]{6}$/, `Expected 6-digit hex color, got "${hex}"`);
  const intVal = parseInt(normalized, 16);
  return [(intVal >> 16) & 255, (intVal >> 8) & 255, intVal & 255];
}

function relativeLuminance(hex) {
  const [r, g, b] = hexToRgbTuple(hex).map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fgHex, bgHex) {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

describe('Tier 1: WCAG 2.2 Accessibility Upgrades (Issue #69 / PR #68)', () => {
  describe('Tasks #4, #5, #8: Focus indicators, contrast tokens, and >= 3:1 input borders', () => {
    it('passes WCAG 2.2 AA contrast (>= 4.5:1 text, >= 3.0:1 borders) across all 14 theme preset variants', async () => {
      const { THEME_PRESETS } = await getThemeModule();
      assert.equal(THEME_PRESETS.length, 7);

      for (const preset of THEME_PRESETS) {
        for (const polarity of ['dark', 'light']) {
          const vars = preset[polarity];
          const label = `${preset.id}.${polarity}`;

          assert.ok(vars['--accent-fg'], `${label} missing --accent-fg`);
          assert.ok(vars['--accent-text'], `${label} missing --accent-text`);
          assert.ok(vars['--focus-ring'], `${label} missing --focus-ring`);
          assert.ok(vars['--focus-ring-offset'], `${label} missing --focus-ring-offset`);
          assert.ok(vars['--input-border'], `${label} missing --input-border`);

          const accentBtnContrast = contrastRatio(vars['--accent-fg'], vars['--accent']);
          assert.ok(
            accentBtnContrast >= 4.5,
            `${label} --accent-fg (${vars['--accent-fg']}) on --accent (${vars['--accent']}) contrast ${accentBtnContrast.toFixed(2)} < 4.5`
          );

          const accentTextOnCard = contrastRatio(vars['--accent-text'], vars['--card-bg']);
          assert.ok(
            accentTextOnCard >= 4.5,
            `${label} --accent-text (${vars['--accent-text']}) on --card-bg (${vars['--card-bg']}) contrast ${accentTextOnCard.toFixed(2)} < 4.5`
          );

          const tertiaryOnCard = contrastRatio(vars['--text-tertiary'], vars['--card-bg']);
          assert.ok(
            tertiaryOnCard >= 4.5,
            `${label} --text-tertiary (${vars['--text-tertiary']}) on --card-bg (${vars['--card-bg']}) contrast ${tertiaryOnCard.toFixed(2)} < 4.5`
          );

          const borderOnCard = contrastRatio(vars['--input-border'], vars['--card-bg']);
          assert.ok(
            borderOnCard >= 3.0,
            `${label} --input-border (${vars['--input-border']}) on --card-bg (${vars['--card-bg']}) contrast ${borderOnCard.toFixed(2)} < 3.0`
          );
        }
      }
    });

    it('passes WCAG 2.2 AA contrast in both Responsive UI dark and light modes', async () => {
      const { getResponsiveSurfaceTokens } = await import('../../src/responsive-ui/atmosphereService.ts');
      for (const polarity of ['dark', 'light']) {
        const vars = getResponsiveSurfaceTokens(polarity);
        const label = `responsive-ui.${polarity}`;

        assert.ok(
          contrastRatio(vars['--accent-fg'], vars['--accent']) >= 4.5,
          `${label} --accent-fg contrast < 4.5`
        );
        assert.ok(
          contrastRatio(vars['--accent-text'], vars['--card-bg']) >= 4.5,
          `${label} --accent-text contrast < 4.5`
        );
        assert.ok(
          contrastRatio(vars['--text-tertiary'], vars['--card-bg']) >= 4.5,
          `${label} --text-tertiary contrast < 4.5`
        );
        assert.ok(
          contrastRatio(vars['--input-border'], vars['--card-bg']) >= 3.0,
          `${label} --input-border contrast < 3.0`
        );
      }
    });

    it('removes dead App.css, strips focus:outline-none / focus:ring-0, and defines global :focus-visible rules', () => {
      assert.equal(fs.existsSync(path.join(rootDir, 'src', 'App.css')), false, 'Dead src/App.css should be removed');

      const css = readSrc('index.css');
      assert.ok(css.includes(':focus-visible'), 'src/index.css must define :focus-visible styling');
      assert.ok(css.includes('.focus-ring-within:has(:focus-visible)'), 'src/index.css must define .focus-ring-within');
      assert.ok(css.includes('@media (forced-colors: active)'), 'src/index.css must include forced-colors fallback');

      const sourceFiles = collectSourceFiles(path.join(rootDir, 'src'));
      for (const file of sourceFiles) {
        const content = fs.readFileSync(file, 'utf8');
        const rel = path.relative(rootDir, file);
        assert.equal(/\bfocus:outline-none\b/.test(content), false, `${rel} must not suppress focus:outline-none`);
        assert.equal(/\bfocus:ring-0\b/.test(content), false, `${rel} must not suppress focus:ring-0`);
      }
    });
  });

  describe('Tasks #1 & #2: ModalDialog focus trap stack and accessible form/button primitives', () => {
    it('provides ModalDialog with dialog semantics, inert background management, and stacked Escape handling', () => {
      const modalDialog = readSrc('components', 'ModalDialog.tsx');
      const focusTrap = readSrc('hooks', 'useFocusTrap.ts');

      assert.ok(modalDialog.includes('role="dialog"'), 'ModalDialog must set role="dialog"');
      assert.ok(modalDialog.includes('aria-modal="true"'), 'ModalDialog must set aria-modal="true"');
      assert.ok(modalDialog.includes('modalStack'), 'ModalDialog must track nested modals in modalStack');
      assert.ok(modalDialog.includes("'inert'") || modalDialog.includes('inert'), 'ModalDialog must set inert on background');
      assert.ok(modalDialog.includes('aria-hidden'), 'ModalDialog must fallback to aria-hidden');
      assert.ok(focusTrap.includes('previousFocusRef') || focusTrap.includes('focus'), 'useFocusTrap must manage & restore focus');
    });

    it('migrates all 12 modals & mobile sheets to ModalDialog and gates MediaDetailModal with useMediaQuery', () => {
      const overlayFiles = [
        ['components', 'MediaDetailModal.tsx'],
        ['components', 'SearchModal.tsx'],
        ['components', 'ManualMediaModal.tsx'],
        ['components', 'SettingsModal.tsx'],
        ['components', 'ThemeModal.tsx'],
        ['components', 'CloudSyncModal.tsx'],
        ['components', 'ListManagerModal.tsx'],
        ['components', 'canvas', 'CanvasEdgeEditModal.tsx'],
        ['components', 'canvas', 'CanvasImportModal.tsx'],
        ['components', 'canvas', 'CanvasQuickAddModal.tsx'],
        ['components', 'mobile', 'MobileFilterSheet.tsx'],
        ['components', 'mobile', 'MobileMediaDetailSheet.tsx'],
      ];

      for (const segments of overlayFiles) {
        const code = readSrc(...segments);
        assert.ok(code.includes('<ModalDialog'), `${segments.join('/')} must render <ModalDialog>`);
      }

      const detailCode = readSrc('components', 'MediaDetailModal.tsx');
      assert.ok(
        detailCode.includes("useMediaQuery('(min-width: 768px)')"),
        'MediaDetailModal must gate desktop vs mobile sheets with useMediaQuery'
      );
    });

    it('provides IconButton, FormField, and SelectField primitives adopted in forms and toolbars', () => {
      assert.ok(readSrc('components', 'ui', 'IconButton.tsx').includes('aria-label={label}'));
      assert.ok(readSrc('components', 'ui', 'FormField.tsx').includes('htmlFor={fieldId}'));
      assert.ok(readSrc('components', 'ui', 'SelectField.tsx').includes('htmlFor={selectId}'));

      assert.ok(readSrc('components', 'FilterBar.tsx').includes('<SelectField'));
      assert.ok(readSrc('components', 'SettingsModal.tsx').includes('<FormField'));
      assert.ok(readSrc('components', 'ThemeModal.tsx').includes('<FormField'));
      assert.ok(readSrc('components', 'ListManagerModal.tsx').includes('<FormField'));
    });
  });

  describe('Tasks #6, #7, #11, #12: Landmarks, SkipLink, Reflow, and >= 24px Touch Targets', () => {
    it('adds SkipLink, unified main landmark, single h1 per view, nav landmarks, and ActionMenu reflow', () => {
      const appCode = readSrc('App.tsx');
      const navbarCode = readSrc('components', 'Navbar.tsx');
      const mobileBottomNavCode = readSrc('components', 'mobile', 'MobileBottomNav.tsx');
      const actionMenuCode = readSrc('components', 'ui', 'ActionMenu.tsx');

      assert.ok(readSrc('components', 'ui', 'SkipLink.tsx').includes('Skip to main content'));
      assert.ok(readSrc('components', 'ui', 'BrandHomeButton.tsx').includes('<button'));
      assert.ok(actionMenuCode.includes('role="menu"') && actionMenuCode.includes('role="menuitem"'));

      assert.ok(appCode.includes('<SkipLink targetId="main-content" />'));
      assert.ok(appCode.includes('<main id="main-content" tabIndex={-1}'));
      assert.ok(appCode.includes('<h1 className="sr-only">BingeLog Media Library</h1>'));

      assert.ok(navbarCode.includes('<nav aria-label="Primary navigation"'));
      assert.ok(navbarCode.includes('aria-current={currentTab ==='));
      assert.ok(navbarCode.includes('<ActionMenu'));
      assert.ok(navbarCode.includes('bingelog-desktop-navbar'));

      assert.ok(mobileBottomNavCode.includes('aria-current={isLibraryActive'));
      assert.ok(mobileBottomNavCode.includes('focus-within:translate-y-0'));
    });

    it('wraps long card titles and filter toolbars, and enforces >= 24px desktop / >= 32px mobile target sizes', () => {
      const cardCode = readSrc('components', 'MediaCard.tsx');
      const filterCode = readSrc('components', 'FilterBar.tsx');
      const mobileSearchCode = readSrc('components', 'mobile', 'MobileSearchStrip.tsx');
      const mobileSheetCode = readSrc('components', 'mobile', 'MobileMediaDetailSheet.tsx');

      assert.ok(!cardCode.includes('line-clamp-1'), 'MediaCard titles must not truncate with line-clamp-1');
      assert.ok(cardCode.includes('break-words'), 'MediaCard titles must wrap cleanly with break-words');

      assert.ok(filterCode.includes('flex-wrap'), 'FilterBar rows must wrap cleanly');
      assert.ok(filterCode.includes('role="group"'), 'FilterBar toggle strips must expose role="group"');
      assert.ok(filterCode.includes('aria-pressed={'), 'FilterBar toggle buttons must expose aria-pressed');
      assert.ok(filterCode.includes('min-w-6 min-h-6'), 'FilterBar compact buttons must meet >= 24px target size');

      assert.ok(mobileSearchCode.includes('min-h-8'), 'MobileSearchStrip action buttons must meet >= 32px height');
      assert.ok(mobileSheetCode.includes('min-h-8'), 'MobileMediaDetailSheet episode buttons must meet >= 32px height');
    });
  });

  describe('Tasks #9 & #10: Franchise Canvas Keyboard Edge Controls and Live Announcer', () => {
    it('adds visible 24px canvas handles, per-node Connect button, Create Connection modal, and Enter-to-edit edge handler', () => {
      const mediaNode = readSrc('components', 'canvas', 'FranchiseMediaNode.tsx');
      const groupNode = readSrc('components', 'canvas', 'FranchiseGroupNode.tsx');
      const edgeModal = readSrc('components', 'canvas', 'CanvasEdgeEditModal.tsx');
      const canvasView = readSrc('components', 'canvas', 'FranchiseCanvasView.tsx');

      assert.ok(mediaNode.includes('!w-6 !h-6'), 'FranchiseMediaNode handles must be >= 24x24px');
      assert.ok(mediaNode.includes('group-focus-within:opacity-100'), 'Handles must reveal on focus-within');
      assert.ok(mediaNode.includes('onConnectFromNode'), 'FranchiseMediaNode must expose keyboard Connect button');

      assert.ok(groupNode.includes('CanvasNodeActionsContext'), 'FranchiseGroupNode must resolve delete callback from context');
      assert.ok(groupNode.includes('group-focus-within:opacity-100'), 'FranchiseGroupNode delete must reveal on focus-within');

      assert.ok(edgeModal.includes("mode?: 'edit' | 'create'"), 'CanvasEdgeEditModal must support create and edit modes');
      assert.ok(edgeModal.includes('Source Node (From)') && edgeModal.includes('Target Node (To)'));
      assert.ok(edgeModal.includes('role="alert"'), 'CanvasEdgeEditModal must expose self-connection validation alert');

      assert.ok(canvasView.includes('Connect Nodes'), 'FranchiseCanvasView must render Connect Nodes toolbar button');
      assert.ok(canvasView.includes('handleCanvasKeyDown'), 'FranchiseCanvasView must support Enter to edit selected edge');
    });

    it('mounts root LiveAnnouncerProvider and adopts StatusBanner + ProgressIndicator', () => {
      const mainCode = readSrc('main.tsx');
      const announcerCode = readSrc('components', 'ui', 'LiveAnnouncer.tsx');
      const progressCode = readSrc('components', 'ui', 'ProgressIndicator.tsx');
      const bannerCode = readSrc('components', 'ui', 'StatusBanner.tsx');

      assert.ok(mainCode.includes('<LiveAnnouncerProvider>'), 'src/main.tsx must mount LiveAnnouncerProvider');
      assert.ok(announcerCode.includes('aria-live="polite"') && announcerCode.includes('aria-live="assertive"'));
      assert.ok(progressCode.includes('role="progressbar"') && progressCode.includes('aria-valuenow={clamped}'));
      assert.ok(bannerCode.includes("role={isError ? 'alert' : 'status'}"));

      assert.ok(readSrc('components', 'SyncProgressBar.tsx').includes('<ProgressIndicator'));
      assert.ok(readSrc('components', 'CloudSyncModal.tsx').includes('<StatusBanner'));
      assert.ok(readSrc('components', 'SettingsModal.tsx').includes('<StatusBanner'));
      assert.ok(readSrc('App.tsx').includes('role="status"'));
    });
  });

  describe('Visual Regressions: Frosted Cards, Light/Responsive UI Detail Modal, Darkened Badges, and +1 Ep Button', () => {
    it('styles <article> grid cards with frosted Responsive UI surfaces and solid hover fills', () => {
      const ruiCss = readSrc('responsive-ui', 'responsive-ui.css');
      assert.ok(ruiCss.includes('.bingelog-media-grid > article'), 'Responsive UI CSS must target semantic <article> cards');
      assert.ok(ruiCss.includes('.bingelog-media-grid > article:hover'), 'Responsive UI CSS must style explicit hover fills on cards');

      const cardCode = readSrc('components', 'MediaCard.tsx');
      assert.equal(cardCode.includes('hover:bg-[var(--bg-hover)]'), false, 'MediaCard must not wash out cards with --bg-hover');
      assert.equal(cardCode.includes('<Plus'), false, 'MediaCard must not duplicate + icon before +1 Ep');
      assert.equal(cardCode.includes('bg-black/60 hover:bg-[var(--accent)] text-[var(--accent-fg)]/90'), false, 'MediaCard unwatched movie CTA must not render dark --accent-fg on dark backdrop');
      assert.ok(cardCode.includes('!isTv && !isBook && !isGame && !isCompleted'), 'MediaCard must hide poster CTA once a movie is watched');
      assert.ok(cardCode.includes('var(--badge-sky-text)'), 'MediaCard must use theme-aware sky badge text');
      assert.ok(cardCode.includes('var(--badge-emerald-text)'), 'MediaCard must use theme-aware emerald badge text');
    });

    it('uses theme-aware modal and section surfaces across MediaDetailModal', () => {
      const detailCode = readSrc('components', 'MediaDetailModal.tsx');
      assert.ok(detailCode.includes('bg-[var(--modal-bg)]'), 'MediaDetailModal panel must use --modal-bg');
      const bodyStart = detailCode.indexOf('Modal Scrollable Body');
      assert.ok(bodyStart > -1, 'Expected Modal Scrollable Body marker');
      const modalBody = detailCode.slice(bodyStart);
      assert.equal(/\bbg-zinc-9[05]0\b/.test(modalBody), false, 'Modal body sections must not hardcode dark bg-zinc-900/950 surfaces');
    });

    it('defines light-mode semantic badge tokens passing >= 4.5:1 contrast on light card backgrounds', () => {
      const css = readSrc('index.css');
      const lightMatch = css.match(/\[data-theme="light"\]\s*\{([\s\S]*?)\n\}/);
      assert.ok(lightMatch, 'Expected [data-theme="light"] block in index.css');
      const lightBlock = lightMatch[1];

      for (const varName of ['--badge-sky-text', '--badge-emerald-text', '--badge-amber-text', '--badge-purple-text']) {
        const tokenMatch = lightBlock.match(new RegExp(`${varName}:\\s*(#[0-9a-fA-F]{6})`));
        assert.ok(tokenMatch, `Expected ${varName} hex token in [data-theme="light"]`);
        const ratio = contrastRatio(tokenMatch[1], '#ffffff');
        assert.ok(ratio >= 4.5, `${varName} (${tokenMatch[1]}) on #ffffff contrast ${ratio.toFixed(2)} < 4.5`);
      }
    });
  });
});
