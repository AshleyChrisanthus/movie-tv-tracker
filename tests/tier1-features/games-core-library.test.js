import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getApiModule, getDbModule, resetDatabase, mockFetch, restoreFetch } from '../helpers/setup.js';
import { parseShareTargetParams } from '../../src/utils/shareTarget.ts';

function readSrc(relPath) {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

describe('Tier 1: Core Game Media Type & Library UI (Issue #75)', () => {
  let apiModule;
  let dbModule;

  beforeEach(async () => {
    await resetDatabase();
    globalThis.localStorage.clear();
    apiModule = await getApiModule();
    dbModule = await getDbModule();
  });

  it('saves, filters, and updates progress for games via Dexie and updateGameProgress', async () => {
    const saved = await dbModule.saveMediaItem({
      type: 'game',
      source: 'igdb',
      externalId: 119133,
      igdbId: 119133,
      title: 'Elden Ring',
      year: 2022,
      status: 'plan_to_watch',
      platforms: ['PC (Microsoft Windows)', 'PlayStation 5'],
      selectedPlatform: 'PC (Microsoft Windows)',
      developer: 'FromSoftware',
      developers: ['FromSoftware'],
      publishers: ['Bandai Namco Entertainment'],
      hoursPlayed: 0,
      estimatedPlaytimeHours: 59,
      completionPercent: 0
    });

    assert.equal(saved.type, 'game');
    assert.equal(saved.status, 'plan_to_watch');

    const games = await dbModule.getAllMedia({ type: 'game' });
    assert.equal(games.length, 1);
    assert.equal(games[0].title, 'Elden Ring');

    // Logging hours transitions plan_to_watch -> watching ("Playing")
    const afterPlay = await dbModule.updateGameProgress(saved.id, { hoursPlayed: 12.5 });
    assert.ok(afterPlay);
    assert.equal(afterPlay.hoursPlayed, 12.5);
    assert.equal(afterPlay.status, 'watching');
    assert.equal(afterPlay.completionPercent, 0);

    // Clamps completionPercent to 0..100 and auto-completes at 100%
    const clampedHigh = await dbModule.updateGameProgress(saved.id, { completionPercent: 140 });
    assert.ok(clampedHigh);
    assert.equal(clampedHigh.completionPercent, 100);
    assert.equal(clampedHigh.status, 'completed');
    assert.equal(clampedHigh.watchedEpisodesCount, 1);

    const clampedLow = await dbModule.updateGameProgress(saved.id, { hoursPlayed: -5, completionPercent: -10 });
    assert.ok(clampedLow);
    assert.equal(clampedLow.hoursPlayed, 0);
    assert.equal(clampedLow.completionPercent, 0);

    // Marking game completed via updateMediaStatus sets completionPercent: 100
    await dbModule.updateMediaStatus(saved.id, 'completed');
    const finalItem = await dbModule.db.media.get(saved.id);
    assert.equal(finalItem.status, 'completed');
    assert.equal(finalItem.completionPercent, 100);
    assert.equal(finalItem.watchedEpisodesCount, 1);
  });

  it('parses IGDB and Steam URLs as game share targets', () => {
    const igdbShare = parseShareTargetParams({
      share_url: 'https://www.igdb.com/games/elden-ring'
    });
    assert.ok(igdbShare);
    assert.equal(igdbShare.mediaType, 'game');
    assert.equal(igdbShare.query, 'Elden Ring');

    const steamShare = parseShareTargetParams({
      share_url: 'https://store.steampowered.com/app/1245620/ELDEN_RING/'
    });
    assert.ok(steamShare);
    assert.equal(steamShare.mediaType, 'game');
    assert.match(steamShare.query, /Elden Ring/i);
  });

  it('exposes opt-in IGDB switch in SearchModal and game UI across filters, forms, cards, list, and carousel', () => {
    const searchCode = readSrc('src/components/SearchModal.tsx');
    assert.ok(searchCode.includes('role="switch"'), 'SearchModal must include role="switch" for IGDB in All Types');
    assert.ok(searchCode.includes('SEARCH_INCLUDE_IGDB_IN_ALL_SETTING_KEY'), 'SearchModal must persist IGDB-in-All toggle');
    assert.ok(searchCode.includes('includeGames: includeIgdbInAll'), 'SearchModal must pass includeGames to searchMedia');
    assert.ok(searchCode.includes("label: 'Games'"), 'SearchModal must include a Games tab');
    assert.ok(searchCode.includes('Plan to Play'), 'SearchModal must show Plan to Play for games');

    const manualCode = readSrc('src/components/ManualMediaModal.tsx');
    assert.ok(manualCode.includes("setType('game')"), 'ManualMediaModal must include Game type toggle');
    assert.ok(manualCode.includes('Hours Played'), 'ManualMediaModal must include Hours Played field');
    assert.ok(manualCode.includes('Completion (%)'), 'ManualMediaModal must include Completion (%) field');

    const filterCode = readSrc('src/components/FilterBar.tsx');
    assert.ok(filterCode.includes("onTypeChange('game')"), 'FilterBar must include Games media type tab');
    assert.ok(filterCode.includes("label: 'Plan to Play'"), 'FilterBar must adapt status tabs for games');

    const mobileChipsCode = readSrc('src/components/mobile/MobileFilterChips.tsx');
    assert.ok(mobileChipsCode.includes('🎮 Games'), 'MobileFilterChips must include Games pill');
    assert.ok(mobileChipsCode.includes('Plan to Play'), 'MobileFilterChips must adapt status pills for games');

    for (const file of [
      'src/components/MediaCard.tsx',
      'src/components/MediaListView.tsx',
      'src/components/mobile/NowInProgressCarousel.tsx'
    ]) {
      const code = readSrc(file);
      assert.ok(code.includes('Gamepad2'), `${file} must render Gamepad2 icon`);
      assert.ok(code.includes('Playing'), `${file} must show Playing status for games`);
      assert.ok(code.includes('+1h'), `${file} must provide +1h quick log button for games`);
    }
  });

  it('normalizes CheapShark games, routes searchMedia fallback when unconfigured, and exposes clear SearchModal labels', async () => {
    const sampleCheapShark = [
      {
        gameID: '204123',
        steamAppID: '1145360',
        cheapest: '12.49',
        external: 'Hades',
        internalName: 'HADES',
        thumb: 'https://cdn.cloudflare.steamstatic.com/steam/apps/1145360/capsule_sm_120.jpg'
      }
    ];

    const seenUrls = [];
    mockFetch(async (url) => {
      seenUrls.push(String(url));
      if (String(url).includes('cheapshark.com/api/1.0/games')) {
        return { ok: true, json: async () => sampleCheapShark };
      }
      return { ok: true, json: async () => [] };
    });

    try {
      // 1) Explicit CheapShark provider search (zero IGDB calls)
      const direct = await apiModule.searchMedia('Hades', {
        typeFilter: 'game',
        gameProvider: 'cheapshark'
      });
      assert.equal(direct.length, 1);
      assert.equal(direct[0].source, 'cheapshark');
      assert.equal(direct[0].type, 'game');
      assert.equal(direct[0].externalId, '204123');
      assert.deepEqual(direct[0].platforms, ['PC']);
      assert.equal(
        direct[0].backdropUrl,
        'https://cdn.cloudflare.steamstatic.com/steam/apps/1145360/header.jpg'
      );
      assert.ok(!seenUrls.some(u => u.includes('/api/igdb/')), 'Must not call IGDB when gameProvider is cheapshark');

      // 2) includeGames: false skips CheapShark AND IGDB
      seenUrls.length = 0;
      await apiModule.searchMedia('Hades', { typeFilter: 'all', includeGames: false });
      assert.ok(!seenUrls.some(u => u.includes('cheapshark.com')), 'Must skip CheapShark when includeGames is false');
      assert.ok(!seenUrls.some(u => u.includes('/api/igdb/')), 'Must skip IGDB when includeGames is false');

      // 3) includeGames: true without IGDB proxy URL falls back to CheapShark automatically
      seenUrls.length = 0;
      const allWithGames = await apiModule.searchMedia('Hades', { typeFilter: 'all', includeGames: true });
      assert.ok(seenUrls.some(u => u.includes('cheapshark.com')), 'Must fall back to CheapShark when IGDB is unconfigured');
      assert.ok(allWithGames.some(item => item.source === 'cheapshark' && item.title === 'Hades'));

      // 4) fetchFullMediaDetails preserves source: 'cheapshark' and defaults selectedPlatform: 'PC'
      const details = await apiModule.fetchFullMediaDetails(direct[0]);
      assert.equal(details.media.source, 'cheapshark');
      assert.equal(details.media.type, 'game');
      assert.equal(details.media.selectedPlatform, 'PC');
      assert.deepEqual(details.media.platforms, ['PC']);
    } finally {
      restoreFetch();
      globalThis.localStorage.clear();
    }

    // 5) SearchModal UI clarity assertions
    const searchCode = readSrc('src/components/SearchModal.tsx');
    assert.ok(searchCode.includes('Include Games in All'), 'SearchModal must clearly label the All-Types switch');
    assert.ok(searchCode.includes('IGDB (All Platforms)'), 'SearchModal Games tab must offer IGDB (All Platforms)');
    assert.ok(searchCode.includes('CheapShark (Free • PC Only)'), 'SearchModal Games tab must offer CheapShark (Free • PC Only)');
    assert.ok(searchCode.includes('CheapShark • PC Only'), 'SearchModal results must badge CheapShark PC-only items clearly');
  });
});
