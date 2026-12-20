import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getDbModule, resetDatabase } from '../helpers/setup.js';
import { parseShareTargetParams } from '../../src/utils/shareTarget.ts';

function readSrc(relPath) {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

describe('Tier 1: Core Game Media Type & Library UI (Issue #75)', () => {
  let dbModule;

  beforeEach(async () => {
    await resetDatabase();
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
});
