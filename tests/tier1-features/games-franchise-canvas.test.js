import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getApiModule, resetDatabase } from '../helpers/setup.js';
import { getCanonicalMediaKeys, mergeCanvasGraphs } from '../../src/utils/canvasTransfer.ts';
import { groupCanvasNodesByYearAndMonth } from '../../src/utils/canvasCalendar.ts';

function readSrc(relPath) {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

describe('Tier 1: Franchise Canvas & Calendar Integration for Games (Issue #77)', () => {
  let apiModule;

  beforeEach(async () => {
    await resetDatabase();
    apiModule = await getApiModule();
  });

  it('builds chronological game graphs with existingLibrary hydration and release edges via igdbFranchiseToCanvasGraph', () => {
    const franchise = {
      id: 9001,
      name: 'The Witcher',
      kind: 'franchise',
      games: [
        {
          externalId: 1942,
          igdbId: 1942,
          source: 'igdb',
          type: 'game',
          title: 'The Witcher 3: Wild Hunt',
          year: 2015,
          releaseDate: '2015-05-19',
          overview: 'Geralt searches for Ciri.',
          rating: null,
          communityRating: 9.4,
          posterUrl: 'https://images.igdb.com/w3.jpg',
          backdropUrl: null,
          platforms: ['PC (Microsoft Windows)', 'PlayStation 5'],
          developer: 'CD Projekt RED'
        },
        {
          externalId: 80,
          igdbId: 80,
          source: 'igdb',
          type: 'game',
          title: 'The Witcher',
          year: 2007,
          releaseDate: '2007-10-26',
          overview: 'The original RPG.',
          rating: null,
          communityRating: 8.1,
          posterUrl: 'https://images.igdb.com/w1.jpg',
          backdropUrl: null,
          platforms: ['PC (Microsoft Windows)'],
          developer: 'CD Projekt RED'
        }
      ]
    };

    const existingLibrary = [
      {
        id: 'media_w3',
        type: 'game',
        source: 'igdb',
        externalId: 1942,
        igdbId: 1942,
        title: 'The Witcher 3: Wild Hunt',
        year: 2015,
        status: 'watching',
        selectedPlatform: 'PC (Microsoft Windows)',
        hoursPlayed: 85,
        completionPercent: 65,
        rating: 9.8,
        totalEpisodes: 1,
        watchedEpisodesCount: 0,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z'
      }
    ];

    const { nodes, edges } = apiModule.igdbFranchiseToCanvasGraph(franchise, existingLibrary);
    assert.equal(nodes.length, 2);
    assert.equal(edges.length, 1);

    // Chronological order: 2007 first, 2015 second
    assert.equal(nodes[0].data.title, 'The Witcher');
    assert.equal(nodes[0].data.type, 'game');
    assert.equal(nodes[0].data.selectedPlatform, 'PC (Microsoft Windows)');
    assert.equal(nodes[0].data.mediaId, undefined);

    assert.equal(nodes[1].data.title, 'The Witcher 3: Wild Hunt');
    assert.equal(nodes[1].data.mediaId, 'media_w3');
    assert.equal(nodes[1].data.status, 'watching');
    assert.equal(nodes[1].data.hoursPlayed, 85);
    assert.equal(nodes[1].data.completionPercent, 65);
    assert.equal(nodes[1].data.rating, 9.8);
    assert.equal(nodes[1].data.gameFranchiseName, 'The Witcher');
    assert.equal(nodes[1].data.collectionName, 'The Witcher');

    assert.equal(edges[0].source, nodes[0].id);
    assert.equal(edges[0].target, nodes[1].id);
    assert.equal(edges[0].relationType, 'release');
  });

  it('emits igdb:game:<id> canonical keys and deduplicates game nodes during mergeCanvasGraphs', () => {
    const existingNode = {
      id: 'n_existing_er',
      type: 'mediaNode',
      position: { x: 0, y: 0 },
      data: {
        title: 'Elden Ring',
        type: 'game',
        source: 'igdb',
        externalId: 119133,
        igdbId: 119133,
        year: 2022,
        gameFranchiseName: 'Elden Ring'
      }
    };

    const keys = getCanonicalMediaKeys(existingNode);
    assert.ok(keys.includes('igdb:game:119133'), 'Expected igdb:game:119133 canonical key');

    const incoming = {
      name: 'FromSoftware Board',
      nodes: [
        {
          id: 'n_incoming_er',
          type: 'mediaNode',
          position: { x: 200, y: 0 },
          data: {
            title: 'Elden Ring',
            type: 'game',
            source: 'igdb',
            externalId: 119133,
            igdbId: 119133,
            year: 2022,
            gameCollectionName: 'FromSoftware Soulsborne'
          }
        }
      ],
      edges: []
    };

    const merged = mergeCanvasGraphs([existingNode], [], incoming, 'My Board');
    assert.equal(merged.nodes.length, 1, 'Duplicate game node should be merged rather than duplicated');
    assert.equal(merged.stats.mergedBridgeNodes, 1);
  });

  it('places dated game nodes into the correct year/month buckets in groupCanvasNodesByYearAndMonth', () => {
    const timeline = groupCanvasNodesByYearAndMonth([
      {
        id: 'n_game_1',
        type: 'mediaNode',
        position: { x: 0, y: 0 },
        data: {
          title: 'Cyberpunk 2077',
          type: 'game',
          releaseDate: '2020-12-10',
          year: 2020
        }
      }
    ]);

    assert.equal(timeline.totalDated, 1);
    assert.equal(timeline.years.length, 1);
    assert.equal(timeline.years[0].year, 2020);
    assert.equal(timeline.years[0].months[0].month, 11); // December (0-indexed)
    assert.equal(timeline.years[0].months[0].items[0].node.data.title, 'Cyberpunk 2077');
  });

  it('exposes game badges, IGDB series import, and Games calendar filter across canvas components', () => {
    const nodeCode = readSrc('src/components/canvas/FranchiseMediaNode.tsx');
    assert.ok(nodeCode.includes('Gamepad2'), 'FranchiseMediaNode must render Gamepad2 icon');
    assert.ok(nodeCode.includes('Playing'), 'FranchiseMediaNode must show Playing status for games');
    assert.ok(nodeCode.includes('Plan to Play'), 'FranchiseMediaNode must show Plan to Play status for games');

    const quickAddCode = readSrc('src/components/canvas/CanvasQuickAddModal.tsx');
    assert.ok(quickAddCode.includes('Games (IGDB)'), 'CanvasQuickAddModal must offer opt-in Games (IGDB) scope');
    assert.ok(quickAddCode.includes('Import Series'), 'CanvasQuickAddModal must support one-click IGDB series import');
    assert.ok(quickAddCode.includes('igdbFranchiseToCanvasGraph'), 'CanvasQuickAddModal must use igdbFranchiseToCanvasGraph');

    const canvasCode = readSrc('src/components/canvas/FranchiseCanvasView.tsx');
    assert.ok(canvasCode.includes('igdbId'), 'FranchiseCanvasView must hydrate/preserve igdbId');
    assert.ok(canvasCode.includes('selectedPlatform'), 'FranchiseCanvasView must hydrate/preserve selectedPlatform');
    assert.ok(canvasCode.includes('completionPercent'), 'FranchiseCanvasView must hydrate/preserve completionPercent');

    const calCode = readSrc('src/components/canvas/FranchiseCalendarView.tsx');
    assert.ok(calCode.includes("['game', 'Games']"), 'FranchiseCalendarView must include Games filter pill');
    assert.ok(calCode.includes('Gamepad2'), 'FranchiseCalendarView must render Gamepad2 fallback icon');
    assert.ok(calCode.includes('Plan to Play'), 'FranchiseCalendarView must show Plan to Play status for games');
  });
});
