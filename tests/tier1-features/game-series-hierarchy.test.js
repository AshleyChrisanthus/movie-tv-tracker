import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import '../helpers/setup.js';

let buildGameSeriesHierarchy;
let getGameSeriesWithLibraryStatus;
let getNextSeriesGame;
let createMediaItemFromIGDBGame;
let igdbFranchiseToCanvasGraph;

before(async () => {
  const mod = await import('../../src/utils/gameSeries.ts');
  buildGameSeriesHierarchy = mod.buildGameSeriesHierarchy;
  getGameSeriesWithLibraryStatus = mod.getGameSeriesWithLibraryStatus;
  getNextSeriesGame = mod.getNextSeriesGame;
  createMediaItemFromIGDBGame = mod.createMediaItemFromIGDBGame;
  const apiMod = await import('../../src/services/api.ts');
  igdbFranchiseToCanvasGraph = apiMod.igdbFranchiseToCanvasGraph;
});

function makeGame(overrides) {
  return {
    externalId: overrides.igdbId,
    igdbId: overrides.igdbId,
    source: 'igdb',
    type: 'game',
    title: overrides.title,
    year: overrides.releaseDate ? Number(overrides.releaseDate.slice(0, 4)) : 'N/A',
    releaseDate: overrides.releaseDate || '',
    overview: '',
    rating: null,
    posterUrl: null,
    backdropUrl: null,
    ...overrides
  };
}

describe('Tier 1: Game Series Hierarchy Engine (Issue #82)', () => {
  it('groups GTA-style series into clean mainline slots with nested remasters/editions and separated bundles', () => {
    const gtaSeries = [
      makeGame({ igdbId: 1020, title: 'Grand Theft Auto V', releaseDate: '2013-09-17', gameType: 'main_game', remasterIds: [30001] }),
      makeGame({ igdbId: 30001, title: 'Grand Theft Auto V Enhanced', releaseDate: '2025-03-04', gameType: 'remaster', versionParentId: 1020, versionTitle: 'Enhanced' }),
      makeGame({ igdbId: 30002, title: 'Grand Theft Auto V: Premium Edition', releaseDate: '2018-04-13', gameType: 'edition', versionParentId: 1020, versionTitle: 'Premium Edition' }),
      makeGame({ igdbId: 1019, title: 'Grand Theft Auto IV', releaseDate: '2008-04-29', gameType: 'main_game' }),
      makeGame({ igdbId: 52189, title: 'Grand Theft Auto VI', releaseDate: '', gameType: 'main_game' }),
      makeGame({ igdbId: 173000, title: 'Grand Theft Auto: The Trilogy', releaseDate: '2021-11-11', gameType: 'bundle' })
    ];

    const hierarchy = buildGameSeriesHierarchy(gtaSeries);
    assert.deepEqual(
      hierarchy.mainline.map(slot => slot.game.title),
      ['Grand Theft Auto IV', 'Grand Theft Auto V', 'Grand Theft Auto VI']
    );

    const gta5 = hierarchy.mainline[1];
    assert.equal(gta5.variants.length, 2);
    assert.deepEqual(
      gta5.variants.map(v => `${v.game.title} [${v.relationLabel}]`),
      [
        'Grand Theft Auto V: Premium Edition [Edition]',
        'Grand Theft Auto V Enhanced [Remaster]'
      ]
    );

    assert.equal(hierarchy.bundlesAndOther.length, 1);
    assert.equal(hierarchy.bundlesAndOther[0].title, 'Grand Theft Auto: The Trilogy');
  });

  it('nests Witcher-style expansions and DLCs under their parent game', () => {
    const witcherSeries = [
      makeGame({ igdbId: 1942, title: 'The Witcher 3: Wild Hunt', releaseDate: '2015-05-19', gameType: 'main_game', expansionIds: [11001, 11002] }),
      makeGame({ igdbId: 11001, title: 'Hearts of Stone', releaseDate: '2015-10-13', gameType: 'expansion', parentGameId: 1942 }),
      makeGame({ igdbId: 11002, title: 'Blood and Wine', releaseDate: '2016-05-31', gameType: 'expansion', parentGameId: 1942 }),
      makeGame({ igdbId: 80, title: 'The Witcher', releaseDate: '2007-10-26', gameType: 'main_game' }),
      makeGame({ igdbId: 478, title: 'The Witcher 2: Assassins of Kings', releaseDate: '2011-05-17', gameType: 'main_game' })
    ];

    const hierarchy = buildGameSeriesHierarchy(witcherSeries);
    assert.equal(hierarchy.mainline.length, 3);
    const w3 = hierarchy.mainline[2];
    assert.equal(w3.addons.length, 2);
    assert.deepEqual(
      w3.addons.map(a => a.game.title),
      ['Hearts of Stone', 'Blood and Wine']
    );
    assert.equal(w3.addons[0].relationLabel, 'Expansion');
  });

  it('handles forward-only parent pointers, multi-hop flattening, and cycles safely', () => {
    const games = [
      makeGame({ igdbId: 1, title: 'Base Game', releaseDate: '2010-01-01', gameType: 'main_game', remasterIds: [2] }),
      // Only linked via parent's remasterIds (no versionParentId on child)
      makeGame({ igdbId: 2, title: 'Base Game Remastered', releaseDate: '2020-01-01', gameType: 'unknown' }),
      // Edition of the remaster (2-hop chain -> flattened under Base Game)
      makeGame({ igdbId: 3, title: 'Base Game Remastered Deluxe', releaseDate: '2021-01-01', gameType: 'edition', versionParentId: 2 }),
      // Synthetic cycle
      makeGame({ igdbId: 90, title: 'Cycle A', releaseDate: '2022-01-01', versionParentId: 91 }),
      makeGame({ igdbId: 91, title: 'Cycle B', releaseDate: '2023-01-01', versionParentId: 90 })
    ];

    const hierarchy = buildGameSeriesHierarchy(games);
    const base = hierarchy.mainline.find(s => s.game.igdbId === 1);
    assert.ok(base);
    assert.equal(base.variants.length, 2);
    assert.ok(base.variants.some(v => v.game.igdbId === 2 && v.relation === 'remaster'));
    assert.ok(base.variants.some(v => v.game.igdbId === 3));
    // Cycle entries do not crash or vanish
    assert.equal(hierarchy.mainline.length, 3);
  });

  it('resolves GTA V Enhanced ownership into the GTA V slot and computes GTA VI as next game', () => {
    const gtaSeries = [
      makeGame({ igdbId: 1019, title: 'Grand Theft Auto IV', releaseDate: '2008-04-29', gameType: 'main_game' }),
      makeGame({ igdbId: 1020, title: 'Grand Theft Auto V', releaseDate: '2013-09-17', gameType: 'main_game', remasterIds: [30001] }),
      makeGame({ igdbId: 30001, title: 'Grand Theft Auto V Enhanced', releaseDate: '2025-03-04', gameType: 'remaster', versionParentId: 1020, versionTitle: 'Enhanced' }),
      makeGame({ igdbId: 52189, title: 'Grand Theft Auto VI', releaseDate: '', gameType: 'main_game' })
    ];

    const gta5EnhancedLibraryItem = {
      id: 'media_gta5e',
      type: 'game',
      source: 'igdb',
      externalId: 30001,
      igdbId: 30001,
      title: 'Grand Theft Auto V Enhanced',
      year: 2025,
      status: 'completed',
      totalEpisodes: 1,
      watchedEpisodesCount: 1,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z'
    };

    const summary = getGameSeriesWithLibraryStatus(gtaSeries, gta5EnhancedLibraryItem, [gta5EnhancedLibraryItem]);
    assert.equal(summary.totalMainlineCount, 3);
    assert.equal(summary.ownedMainlineCount, 1);
    assert.equal(summary.completedMainlineCount, 1);

    const gta5Slot = summary.mainline[1];
    assert.equal(gta5Slot.isCurrent, true);
    assert.equal(gta5Slot.currentVariantLabel, 'Remaster');
    assert.equal(gta5Slot.status, 'completed');
    assert.equal(gta5Slot.matchedViaVariant?.relationLabel, 'Remaster');
    assert.equal(gta5Slot.matchedViaVariant?.game.igdbId, 30001);

    const next = getNextSeriesGame(gta5EnhancedLibraryItem, gtaSeries, [gta5EnhancedLibraryItem]);
    assert.ok(next);
    assert.equal(next.game.title, 'Grand Theft Auto VI');
    assert.equal(next.currentIndex, 1);
    assert.equal(next.nextIndex, 2);
  });

  it('builds a valid MediaItem payload via createMediaItemFromIGDBGame', () => {
    const game = makeGame({
      igdbId: 52189,
      title: 'Grand Theft Auto VI',
      releaseDate: '2026-11-19',
      platforms: ['PlayStation 5'],
      gameType: 'main_game',
      playtimeMainHours: 40,
      playtimeMainExtrasHours: 70,
      playtimeCompletionistHours: 140
    });

    const payload = createMediaItemFromIGDBGame(
      game,
      { id: 124, name: 'Grand Theft Auto', kind: 'collection' },
      'plan_to_watch'
    );
    assert.equal(payload.type, 'game');
    assert.equal(payload.source, 'igdb');
    assert.equal(payload.igdbId, 52189);
    assert.equal(payload.selectedPlatform, 'PlayStation 5');
    assert.equal(payload.gameCollectionId, 124);
    assert.equal(payload.gameCollectionName, 'Grand Theft Auto');
    assert.equal(payload.playtimeMainExtrasHours, 70);
  });

  it('emits clean mainline sequel edges by default and typed child edges when includeVariantsAndDlcs is true in igdbFranchiseToCanvasGraph', () => {
    const series = {
      id: 124,
      name: 'Grand Theft Auto',
      kind: 'collection',
      games: [
        makeGame({ igdbId: 1019, title: 'Grand Theft Auto IV', releaseDate: '2008-04-29', gameType: 'main_game' }),
        makeGame({ igdbId: 1020, title: 'Grand Theft Auto V', releaseDate: '2013-09-17', gameType: 'main_game', remasterIds: [30001], expansionIds: [40001] }),
        makeGame({ igdbId: 30001, title: 'Grand Theft Auto V Enhanced', releaseDate: '2025-03-04', gameType: 'remaster', versionParentId: 1020 }),
        makeGame({ igdbId: 40001, title: 'Story Expansion', releaseDate: '2015-01-01', gameType: 'expansion', parentGameId: 1020 }),
        makeGame({ igdbId: 52189, title: 'Grand Theft Auto VI', releaseDate: '', gameType: 'main_game' })
      ]
    };

    const mainlineOnly = igdbFranchiseToCanvasGraph(series, []);
    assert.equal(mainlineOnly.nodes.length, 3);
    assert.equal(mainlineOnly.edges.length, 2);
    assert.ok(mainlineOnly.edges.every(e => e.relationType === 'sequel' && e.label === 'Sequel'));

    const withChildren = igdbFranchiseToCanvasGraph(series, [], { x: 80, y: 120 }, { includeVariantsAndDlcs: true });
    assert.equal(withChildren.nodes.length, 5);
    assert.equal(withChildren.edges.length, 4);
    assert.ok(withChildren.edges.some(e => e.label === 'Remaster' && e.relationType === 'custom'));
    assert.ok(withChildren.edges.some(e => e.label === 'Expansion' && e.relationType === 'spinoff'));
  });
});
