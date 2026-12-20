import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();

describe('Tier 1: Semantic Article Cards with Stretched Primary Title Button', () => {
  const surfacePath = path.join(rootDir, 'src', 'components', 'MediaItemSurface.tsx');
  const cardPath = path.join(rootDir, 'src', 'components', 'MediaCard.tsx');
  const listPath = path.join(rootDir, 'src', 'components', 'MediaListView.tsx');
  const carouselPath = path.join(rootDir, 'src', 'components', 'mobile', 'NowInProgressCarousel.tsx');

  it('defines MediaItemSurface, MediaPrimaryTrigger, and MediaActionSlot in MediaItemSurface.tsx', () => {
    assert.ok(fs.existsSync(surfacePath), 'src/components/MediaItemSurface.tsx must exist');
    const code = fs.readFileSync(surfacePath, 'utf8');

    assert.ok(code.includes('export function MediaItemSurface'), 'Must export MediaItemSurface');
    assert.ok(code.includes('<article'), 'MediaItemSurface must render a semantic <article>');
    assert.ok(code.includes('focus-within:ring-2'), 'MediaItemSurface must apply focus-within focus ring');
    assert.ok(code.includes('export function MediaPrimaryTrigger'), 'Must export MediaPrimaryTrigger');
    assert.ok(code.includes('<h3') && code.includes('<button'), 'MediaPrimaryTrigger must render a native <button> inside <h3>');
    assert.ok(
      code.includes("after:content-['']") && code.includes('after:absolute') && code.includes('after:inset-0') && code.includes('after:z-0'),
      'MediaPrimaryTrigger must stretch its ::after pseudo-element across the surface'
    );
    assert.ok(code.includes('export function MediaActionSlot'), 'Must export MediaActionSlot');
    assert.ok(code.includes('relative z-10'), 'MediaActionSlot must elevate sibling actions with relative z-10');
  });

  it('refactors MediaCard to use semantic article surface without nested interactive containers', () => {
    const code = fs.readFileSync(cardPath, 'utf8');

    assert.ok(code.includes('<MediaItemSurface'), 'MediaCard must render MediaItemSurface');
    assert.ok(code.includes('<MediaPrimaryTrigger'), 'MediaCard must render MediaPrimaryTrigger');
    assert.ok(code.includes('<MediaActionSlot'), 'MediaCard must render MediaActionSlot');
    assert.ok(!code.includes('role="button"'), 'MediaCard must not use role="button" on a container');
    assert.ok(code.includes('aria-label={item.isPinned ? `Unpin ${item.title} from top` : `Pin ${item.title} to top`}'), 'MediaCard pin button must have contextual aria-label');
    assert.ok(code.includes('aria-pressed={Boolean(item.isPinned)}'), 'MediaCard pin button must expose aria-pressed');
    assert.ok(code.includes('!isTv && !isBook && !isGame && !isCompleted'), 'MediaCard hides watched button on completed movies');
    assert.ok(code.includes('aria-label={`Mark ${item.title} as watched`}'), 'MediaCard movie watched button must expose accessible label');
  });

  it('refactors MediaListView to use semantic article rows without nested interactive containers', () => {
    const code = fs.readFileSync(listPath, 'utf8');

    assert.ok(code.includes('<MediaItemSurface'), 'MediaListView must render MediaItemSurface');
    assert.ok(code.includes('<MediaPrimaryTrigger'), 'MediaListView must render MediaPrimaryTrigger');
    assert.ok(code.includes('<MediaActionSlot'), 'MediaListView must render MediaActionSlot');
    assert.ok(!code.includes('role="button"'), 'MediaListView must not use role="button" on a container');
    assert.ok(code.includes('aria-label={item.isPinned ? `Unpin ${item.title} from top` : `Pin ${item.title} to top`}'), 'MediaListView pin button must have contextual aria-label');
    assert.ok(code.includes('aria-pressed={Boolean(item.isPinned)}'), 'MediaListView pin button must expose aria-pressed');
    assert.ok(code.includes('!isTv && !isBook && !isGame && !isCompleted'), 'MediaListView hides watched button on completed movies');
    assert.ok(code.includes('aria-label={`Mark ${item.title} as watched`}'), 'MediaListView movie watched button must expose accessible label');
  });

  it('refactors NowInProgressCarousel to use semantic article cards with keyboard-accessible primary trigger', () => {
    const code = fs.readFileSync(carouselPath, 'utf8');

    assert.ok(code.includes('<MediaItemSurface'), 'NowInProgressCarousel must render MediaItemSurface');
    assert.ok(code.includes('<MediaPrimaryTrigger'), 'NowInProgressCarousel must render MediaPrimaryTrigger');
    assert.ok(code.includes('<MediaActionSlot'), 'NowInProgressCarousel must render MediaActionSlot');
    assert.ok(!code.includes('role="button"'), 'NowInProgressCarousel must not use role="button" on a container');
    assert.ok(code.includes('aria-pressed={!isTv && !isBook && !isGame ? item.status === \'completed\' : undefined}'), 'NowInProgressCarousel movie toggle must expose aria-pressed');
  });
});
