import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getApiModule, getDbModule, getUpcomingModule, resetDatabase, mockFetch, restoreFetch } from '../helpers/setup.js';

function readSrc(relPath) {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

describe('Tier 1: Game Detail View, Metadata Sync & Upcoming Releases (Issue #76)', () => {
  let apiModule;
  let dbModule;
  let upcomingModule;

  beforeEach(async () => {
    await resetDatabase();
    globalThis.localStorage.clear();
    apiModule = await getApiModule();
    dbModule = await getDbModule();
    upcomingModule = await getUpcomingModule();
  });

  afterEach(() => {
    restoreFetch();
    globalThis.localStorage.clear();
  });

  it('syncGameMetadata refreshes IGDB metadata while strictly preserving user tracking fields', async () => {
    await dbModule.setSetting(apiModule.IGDB_PROXY_URL_SETTING_KEY, 'https://my-worker.workers.dev');

    const saved = await dbModule.saveMediaItem({
      type: 'game',
      source: 'igdb',
      externalId: 119133,
      igdbId: 119133,
      title: 'Elden Ring',
      year: 2022,
      releaseDate: '2022-02-25',
      overview: 'Old short synopsis',
      communityRating: 9.0,
      communityRatingCount: 1000,
      platforms: ['PC (Microsoft Windows)'],
      estimatedPlaytimeHours: null,
      status: 'watching',
      selectedPlatform: 'PC (Microsoft Windows)',
      hoursPlayed: 48.5,
      completionPercent: 70,
      rating: 9.5,
      notes: 'Masterpiece!',
      lists: ['Favorites'],
      isPinned: true,
      pinnedAt: '2026-12-01T00:00:00.000Z'
    });

    mockFetch(async (url) => {
      if (String(url).includes('/api/igdb/game/119133')) {
        return {
          ok: true,
          json: async () => ({
            game: {
              id: 119133,
              name: 'Elden Ring',
              summary: 'Expanded updated synopsis from IGDB.',
              first_release_date: 1645747200,
              total_rating: 94.6,
              total_rating_count: 2100,
              platforms: [
                { id: 6, name: 'PC (Microsoft Windows)' },
                { id: 167, name: 'PlayStation 5' }
              ],
              involved_companies: [
                { developer: true, company: { name: 'FromSoftware' } },
                { publisher: true, company: { name: 'Bandai Namco Entertainment' } }
              ]
            },
            timeToBeat: { game_id: 119133, normally: 216000 } // 60h
          })
        };
      }
      throw new Error('Unexpected URL: ' + url);
    });

    const { hasUpdates, updatedItem } = await apiModule.syncGameMetadata(saved);
    assert.equal(hasUpdates, true);
    assert.equal(updatedItem.overview, 'Expanded updated synopsis from IGDB.');
    assert.equal(updatedItem.communityRating, 9.5);
    assert.equal(updatedItem.estimatedPlaytimeHours, 60);
    assert.deepEqual(updatedItem.platforms, ['PC (Microsoft Windows)', 'PlayStation 5']);

    // Strictly preserved user fields
    assert.equal(updatedItem.status, 'watching');
    assert.equal(updatedItem.selectedPlatform, 'PC (Microsoft Windows)');
    assert.equal(updatedItem.hoursPlayed, 48.5);
    assert.equal(updatedItem.completionPercent, 70);
    assert.equal(updatedItem.rating, 9.5);
    assert.equal(updatedItem.notes, 'Masterpiece!');
    assert.deepEqual(updatedItem.lists, ['Favorites']);
    assert.equal(updatedItem.isPinned, true);
    assert.equal(updatedItem.pinnedAt, '2026-12-01T00:00:00.000Z');
  });

  it('handles upcoming release filters for plan_to_watch, Early Access watching, and completed games', () => {
    const now = new Date('2026-12-20T00:00:00Z');
    const in5Days = '2026-12-25';
    const in60Days = '2027-02-18';

    const soonGame = {
      id: 'g_soon',
      type: 'game',
      status: 'plan_to_watch',
      releaseDate: in5Days,
      year: 2026
    };
    const laterGame = {
      id: 'g_later',
      type: 'game',
      status: 'plan_to_watch',
      releaseDate: in60Days,
      year: 2027
    };
    const earlyAccessGame = {
      id: 'g_ea',
      type: 'game',
      status: 'watching',
      releaseDate: in60Days,
      year: 2027
    };
    const completedGame = {
      id: 'g_done',
      type: 'game',
      status: 'completed',
      releaseDate: in60Days,
      year: 2027
    };

    assert.equal(upcomingModule.isItemUpcoming(soonGame, now).isUpcoming, true);
    assert.equal(upcomingModule.shouldShowItemForUpcomingFilter(soonGame, 'show_all', 7, now), true);
    assert.equal(upcomingModule.shouldShowItemForUpcomingFilter(soonGame, 'next_n_days', 7, now), true);
    assert.equal(upcomingModule.shouldShowItemForUpcomingFilter(soonGame, 'hide_all', 7, now), false);

    assert.equal(upcomingModule.isItemUpcoming(laterGame, now).isUpcoming, true);
    assert.equal(upcomingModule.shouldShowItemForUpcomingFilter(laterGame, 'show_all', 7, now), true);
    assert.equal(upcomingModule.shouldShowItemForUpcomingFilter(laterGame, 'next_n_days', 7, now), false);
    assert.equal(upcomingModule.shouldShowItemForUpcomingFilter(laterGame, 'hide_all', 7, now), false);

    assert.equal(upcomingModule.isItemUpcoming(earlyAccessGame, now).isUpcoming, false);
    assert.equal(upcomingModule.shouldShowItemForUpcomingFilter(earlyAccessGame, 'hide_all', 7, now), true);
    assert.equal(upcomingModule.shouldShowItemForUpcomingFilter(earlyAccessGame, 'next_n_days', 7, now), true);

    assert.equal(upcomingModule.isItemUpcoming(completedGame, now).isUpcoming, false);
  });

  it('exposes game progress controls, IGDB sync, and game upcoming badges across detail and upcoming views', () => {
    const desktopCode = readSrc('src/components/MediaDetailModal.tsx');
    assert.ok(desktopCode.includes('selectedPlatform'), 'MediaDetailModal must support selectedPlatform');
    assert.ok(desktopCode.includes('hoursPlayed'), 'MediaDetailModal must support hoursPlayed');
    assert.ok(desktopCode.includes('completionPercent'), 'MediaDetailModal must support completionPercent');
    assert.ok(desktopCode.includes('Sync IGDB'), 'MediaDetailModal must include Sync IGDB button');
    assert.ok(desktopCode.includes('Gamepad2'), 'MediaDetailModal must render Gamepad2 icon');
    assert.ok(desktopCode.includes('onApplyGameProgress={handleApplyGameProgress}'), 'MediaDetailModal must pass onApplyGameProgress to mobile sheet');

    const mobileCode = readSrc('src/components/mobile/MobileMediaDetailSheet.tsx');
    assert.ok(mobileCode.includes('onApplyGameProgress'), 'MobileMediaDetailSheet must accept onApplyGameProgress');
    assert.ok(mobileCode.includes('+1h Played'), 'MobileMediaDetailSheet must show +1h Played CTA');
    assert.ok(mobileCode.includes('Gamepad2'), 'MobileMediaDetailSheet must render Gamepad2 icon');
    assert.ok(mobileCode.includes('Plan to Play'), 'MobileMediaDetailSheet must show Plan to Play for games');

    const upcomingCode = readSrc('src/components/mobile/MobileUpcomingView.tsx');
    assert.ok(upcomingCode.includes('Game Release'), 'MobileUpcomingView must label upcoming game releases');
    assert.ok(upcomingCode.includes('Gamepad2'), 'MobileUpcomingView must render Gamepad2 fallback icon');
  });
});
