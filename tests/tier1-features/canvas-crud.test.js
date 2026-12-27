import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getDbModule, resetDatabase } from '../helpers/setup.js';
import {
  serializeCanvasForExport,
  buildCanvasExportFilename,
  parseCanvasImportJson,
  mergeCanvasGraphs,
  mergeMultipleCanvasGraphs,
  getCanonicalMediaKeys
} from '../../src/utils/canvasTransfer.ts';
import {
  parseNodeReleaseDate,
  groupCanvasNodesByYearAndMonth,
  buildMonthGrid,
  findDefaultCalendarFocus
} from '../../src/utils/canvasCalendar.ts';

describe('Tier 1: Franchise Canvas Database & CRUD Operations', () => {
  let dbModule;

  beforeEach(async () => {
    await resetDatabase();
    dbModule = await getDbModule();
  });

  it('should create and retrieve a Franchise Canvas board', async () => {
    const saved = await dbModule.saveCanvas({
      name: 'Marvel Cinematic Universe',
      description: 'Sacred Timeline & Multiverse',
      nodes: [
        {
          id: 'node_iron_man',
          type: 'mediaNode',
          position: { x: 100, y: 100 },
          data: {
            title: 'Iron Man',
            year: 2008,
            type: 'movie',
            status: 'completed'
          }
        }
      ],
      edges: []
    });

    assert.ok(saved);
    assert.ok(saved.id.startsWith('canvas_'));
    assert.equal(saved.name, 'Marvel Cinematic Universe');
    assert.equal(saved.nodes.length, 1);
    assert.equal(saved.nodes[0].data.title, 'Iron Man');

    const retrieved = await dbModule.getCanvasById(saved.id);
    assert.ok(retrieved);
    assert.equal(retrieved.id, saved.id);
    assert.equal(retrieved.name, 'Marvel Cinematic Universe');
  });

  it('should update nodes, edges and timestamps of an existing canvas', async () => {
    const created = await dbModule.saveCanvas({
      name: 'Star Wars Canon'
    });

    const updated = await dbModule.saveCanvas({
      id: created.id,
      name: 'Star Wars Complete Saga',
      nodes: [
        {
          id: 'node_ep4',
          type: 'mediaNode',
          position: { x: 50, y: 50 },
          data: { title: 'A New Hope', year: 1977, type: 'movie' }
        },
        {
          id: 'node_ep5',
          type: 'mediaNode',
          position: { x: 300, y: 50 },
          data: { title: 'The Empire Strikes Back', year: 1980, type: 'movie' }
        }
      ],
      edges: [
        {
          id: 'edge_ep4_ep5',
          source: 'node_ep4',
          target: 'node_ep5',
          relationType: 'sequel',
          label: 'Sequel'
        }
      ]
    });

    assert.equal(updated.id, created.id);
    assert.equal(updated.name, 'Star Wars Complete Saga');
    assert.equal(updated.nodes.length, 2);
    assert.equal(updated.edges.length, 1);
    assert.equal(updated.edges[0].label, 'Sequel');
  });

  it('should list all canvases sorted by updatedAt descending', async () => {
    const board1 = await dbModule.saveCanvas({ name: 'Board A' });
    // Small delay to ensure distinct timestamp
    await new Promise((r) => setTimeout(r, 15));
    const board2 = await dbModule.saveCanvas({ name: 'Board B' });

    const list = await dbModule.getCanvases();
    assert.equal(list.length, 2);
    assert.equal(list[0].id, board2.id);
    assert.equal(list[1].id, board1.id);
  });

  it('should delete a canvas board by id', async () => {
    const board = await dbModule.saveCanvas({ name: 'To Be Deleted' });
    const listBefore = await dbModule.getCanvases();
    assert.equal(listBefore.length, 1);

    await dbModule.deleteCanvas(board.id);
    const listAfter = await dbModule.getCanvases();
    assert.equal(listAfter.length, 0);
  });

  it('should exclude canvases from backup export modes, preserve local boards on overwrite import, and still restore legacy backups with canvases', async () => {
    await dbModule.saveCanvas({
      id: 'canvas_lotr',
      name: 'The Lord of the Rings Universe',
      nodes: [
        {
          id: 'node_lotr_1',
          position: { x: 0, y: 0 },
          data: { title: 'The Fellowship of the Ring', year: 2001, type: 'movie' }
        }
      ],
      edges: []
    });

    // Test all backup export modes exclude canvases
    const backupCompact = await dbModule.exportAllData({ mode: 'compact' });
    assert.equal('canvases' in backupCompact, false);

    const backupMinimal = await dbModule.exportAllData({ mode: 'minimal' });
    assert.equal('canvases' in backupMinimal, false);

    const backupFull = await dbModule.exportAllData({ mode: 'full' });
    assert.equal('canvases' in backupFull, false);

    // Overwrite import of a boardless backup preserves existing local boards
    await dbModule.importData(backupCompact, true);
    const preserved = await dbModule.getCanvases();
    assert.equal(preserved.length, 1);
    assert.equal(preserved[0].name, 'The Lord of the Rings Universe');

    // Legacy backups that explicitly contain canvases still restore them
    await dbModule.deleteCanvas('canvas_lotr');
    const emptyCheck = await dbModule.getCanvases();
    assert.equal(emptyCheck.length, 0);

    await dbModule.importData(
      {
        ...backupCompact,
        canvases: preserved
      },
      false
    );
    const restored = await dbModule.getCanvases();
    assert.equal(restored.length, 1);
    assert.equal(restored[0].name, 'The Lord of the Rings Universe');
  });

  it('should serialize canvas for standalone export and strip transient handlers', () => {
    const exported = serializeCanvasForExport({
      id: 'canvas_mcu',
      name: 'Marvel Cinematic Universe (MCU)',
      description: 'Movies + Series',
      nodes: [
        {
          id: 'n1',
          type: 'mediaNode',
          position: { x: 10, y: 20 },
          data: {
            title: 'Iron Man',
            year: 2008,
            type: 'movie',
            tmdbId: 1726,
            onInspect: () => {},
            onDelete: () => {}
          }
        }
      ],
      edges: [
        { id: 'e1', source: 'n1', target: 'n1', relationType: 'sequel' }
      ],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z'
    });

    assert.equal(exported.schemaVersion, 1);
    assert.equal(exported.app, 'BingeLog');
    assert.equal(exported.canvas.name, 'Marvel Cinematic Universe (MCU)');
    assert.equal(exported.canvas.nodes[0].data.onInspect, undefined);
    assert.equal(exported.canvas.nodes[0].data.onDelete, undefined);
    assert.equal(exported.canvas.nodes[0].data.tmdbId, 1726);
    assert.equal(
      buildCanvasExportFilename('Marvel Cinematic Universe (MCU)'),
      'marvel-cinematic-universe-mcu-canvas.json'
    );
  });

  it('should parse wrapped and bare canvas JSON and filter dangling edges', () => {
    const wrapped = parseCanvasImportJson(
      JSON.stringify({
        schemaVersion: 1,
        app: 'BingeLog',
        canvas: {
          name: 'DC Universe',
          nodes: [
            { id: 'a', position: { x: 0, y: 0 }, data: { title: 'Superman', type: 'movie', tmdbId: 1061474 } },
            { id: 'b', position: { x: 250, y: 0 }, data: { title: 'Peacemaker', type: 'tv', tmdbId: 110492 } }
          ],
          edges: [
            { id: 'e_valid', source: 'a', target: 'b', relationType: 'spinoff' },
            { id: 'e_dangling', source: 'a', target: 'missing_id' }
          ]
        }
      })
    );

    assert.equal(wrapped.name, 'DC Universe');
    assert.equal(wrapped.nodes.length, 2);
    assert.equal(wrapped.edges.length, 1);
    assert.equal(wrapped.edges[0].id, 'e_valid');

    const bare = parseCanvasImportJson(
      JSON.stringify({
        name: 'Bare Graph',
        nodes: [{ id: 'x', position: { x: 0, y: 0 }, data: { title: 'Item X', type: 'movie' } }]
      })
    );
    assert.equal(bare.name, 'Bare Graph');
    assert.equal(bare.edges.length, 0);

    assert.throws(() => parseCanvasImportJson('{bad json'), /Invalid JSON syntax/);
    assert.throws(() => parseCanvasImportJson('{"name":"No nodes"}'), /"nodes" array/);
  });

  it('should merge universes with crossover bridge deduplication without movie/TV TMDB ID collisions', () => {
    const existingNodes = [
      {
        id: 'mcu_endgame',
        type: 'mediaNode',
        position: { x: 0, y: 0 },
        data: {
          mediaId: 'lib_endgame',
          title: 'Avengers: Endgame',
          year: 2019,
          type: 'movie',
          tmdbId: 299534,
          status: 'completed',
          rating: 9.5,
          universes: ['MCU']
        }
      },
      {
        id: 'mcu_dpw',
        type: 'mediaNode',
        position: { x: 300, y: 0 },
        data: {
          mediaId: 'lib_dpw',
          title: 'Deadpool & Wolverine',
          year: 2024,
          type: 'movie',
          tmdbId: 533535,
          status: 'completed',
          rating: 9.0,
          universes: ['MCU']
        }
      },
      {
        id: 'tv_collision_check',
        type: 'mediaNode',
        position: { x: 0, y: 200 },
        data: {
          title: 'Some TV Show #100',
          year: 2020,
          type: 'tv',
          tmdbId: 100
        }
      }
    ];
    const existingEdges = [
      { id: 'e_mcu', source: 'mcu_endgame', target: 'mcu_dpw', relationType: 'sequel' }
    ];

    const incoming = {
      name: 'Fox X-Men',
      nodes: [
        {
          id: 'fox_dp1',
          type: 'mediaNode',
          position: { x: 0, y: 0 },
          data: { title: 'Deadpool', year: 2016, type: 'movie', tmdbId: 293660 }
        },
        {
          id: 'fox_dpw',
          type: 'mediaNode',
          position: { x: 300, y: 0 },
          data: {
            title: 'Deadpool & Wolverine',
            year: 2024,
            type: 'movie',
            tmdbId: 533535,
            imdbId: 'tt6263850',
            status: 'plan_to_watch'
          }
        },
        {
          id: 'movie_collision_check',
          type: 'mediaNode',
          position: { x: 600, y: 0 },
          data: { title: 'Some Movie #100', year: 2020, type: 'movie', tmdbId: 100 }
        }
      ],
      edges: [
        { id: 'e_fox_1', source: 'fox_dp1', target: 'fox_dpw', relationType: 'crossover', label: 'Crossover' }
      ]
    };

    const merged = mergeCanvasGraphs(existingNodes, existingEdges, incoming, 'MCU');

    // 3 existing + 2 new (Deadpool & Wolverine was deduplicated into mcu_dpw, while Movie #100 stayed separate from TV #100)
    assert.equal(merged.nodes.length, 5);
    assert.equal(merged.stats.addedNodes, 2);
    assert.equal(merged.stats.mergedBridgeNodes, 1);
    assert.deepEqual(merged.stats.bridgeTitles, ['Deadpool & Wolverine']);

    const bridgeNode = merged.nodes.find((n) => n.id === 'mcu_dpw');
    assert.ok(bridgeNode);
    assert.equal(bridgeNode.data.status, 'completed');
    assert.equal(bridgeNode.data.rating, 9.0);
    assert.equal(bridgeNode.data.imdbId, 'tt6263850');
    assert.equal(bridgeNode.data.isCrossover, true);
    assert.deepEqual(bridgeNode.data.universes, ['MCU', 'Fox X-Men']);

    // Incoming edge should remap target from fox_dpw -> mcu_dpw
    assert.equal(merged.edges.length, 2);
    const remappedEdge = merged.edges.find((e) => e.id === 'e_fox_1');
    assert.ok(remappedEdge);
    assert.equal(remappedEdge.source, 'fox_dp1');
    assert.equal(remappedEdge.target, 'mcu_dpw');
  });

  it('should deduplicate by IMDb ID or title+year fallback and expose Import/Export UI contracts', () => {
    const existing = [
      {
        id: 'n1',
        type: 'mediaNode',
        position: { x: 0, y: 0 },
        data: { title: 'Peacemaker', year: 2022, type: 'tv', imdbId: 'tt13146488' }
      },
      {
        id: 'n2',
        type: 'mediaNode',
        position: { x: 100, y: 0 },
        data: { title: 'The Batman', year: 2022, type: 'movie' }
      }
    ];
    const incoming = {
      name: 'DCU',
      nodes: [
        {
          id: 'inc1',
          type: 'mediaNode',
          position: { x: 0, y: 0 },
          data: { title: 'Peacemaker', year: 2022, type: 'tv', imdbId: 'TT13146488' }
        },
        {
          id: 'inc2',
          type: 'mediaNode',
          position: { x: 0, y: 0 },
          data: { title: 'the batman', year: '2022-03-04', type: 'movie' }
        }
      ],
      edges: []
    };

    const merged = mergeCanvasGraphs(existing, [], incoming, 'DCEU');
    assert.equal(merged.nodes.length, 2);
    assert.equal(merged.stats.mergedBridgeNodes, 2);

    const viewSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/canvas/FranchiseCanvasView.tsx'),
      'utf8'
    );
    const modalSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/canvas/CanvasImportModal.tsx'),
      'utf8'
    );
    assert.match(viewSrc, /CanvasImportModal/);
    assert.match(viewSrc, /handleExportCanvasJson/);
    assert.match(modalSrc, /Import as New Board/);
    assert.match(modalSrc, /Merge into Current Board/);
  });

  it('should parse release dates, group by year/month, build month grids, and expose Calendar + perf contracts', () => {
    const sampleNodes = [
      {
        id: 'g1',
        type: 'groupNode',
        position: { x: 0, y: 0 },
        data: { title: 'Phase 6', type: 'group' }
      },
      {
        id: 'm1',
        type: 'mediaNode',
        position: { x: 0, y: 0 },
        data: { title: 'Iron Man', type: 'movie', releaseDate: '2008-05-02', year: 2008, status: 'completed' }
      },
      {
        id: 'm2',
        type: 'mediaNode',
        position: { x: 0, y: 0 },
        data: { title: 'Avengers: Doomsday', type: 'movie', releaseDate: '2026-12-16', year: 2026, status: 'plan_to_watch' }
      },
      {
        id: 'm3',
        type: 'mediaNode',
        position: { x: 0, y: 0 },
        data: { title: 'Spider-Man: (Brand New) Brand New Day', type: 'movie', releaseDate: '2026-12-04', year: 2026 }
      },
      {
        id: 'm4',
        type: 'mediaNode',
        position: { x: 0, y: 0 },
        data: { title: 'Approx Month Show', type: 'tv', releaseDate: '2025-07', year: 2025 }
      },
      {
        id: 'm5',
        type: 'mediaNode',
        position: { x: 0, y: 0 },
        data: { title: 'Blade', type: 'movie', releaseDate: '', year: 'TBA' }
      }
    ];

    assert.equal(parseNodeReleaseDate(sampleNodes[0]), null);
    assert.deepEqual(parseNodeReleaseDate(sampleNodes[1]), {
      year: 2008,
      month: 4,
      day: 2,
      iso: '2008-05-02'
    });
    assert.deepEqual(parseNodeReleaseDate(sampleNodes[4]), {
      year: 2025,
      month: 6,
      day: 1,
      iso: '2025-07-01',
      approximate: true
    });
    assert.equal(parseNodeReleaseDate(sampleNodes[5]), null);

    const timeline = groupCanvasNodesByYearAndMonth(sampleNodes);
    assert.equal(timeline.totalDated, 4);
    assert.equal(timeline.totalUndated, 1);
    assert.equal(timeline.minYear, 2008);
    assert.equal(timeline.maxYear, 2026);
    assert.equal(timeline.years[0].watchedCount, 1);

    const dec2026 = timeline.years.find((y) => y.year === 2026)?.months.find((m) => m.month === 11);
    assert.ok(dec2026);
    assert.equal(dec2026.items.length, 2);

    const grid = buildMonthGrid(2026, 11, dec2026.items);
    assert.ok(grid.length === 35 || grid.length === 42);
    const dec4 = grid.find((c) => c.dateIso === '2026-12-04');
    const dec16 = grid.find((c) => c.dateIso === '2026-12-16');
    assert.equal(dec4?.items[0].node.data.title, 'Spider-Man: (Brand New) Brand New Day');
    assert.equal(dec16?.items[0].node.data.title, 'Avengers: Doomsday');

    const focus = findDefaultCalendarFocus(timeline, '2026-12-09');
    assert.deepEqual(focus, { year: 2026, month: 11 });

    // If MCU export exists locally, verify all nodes parse cleanly into calendar buckets
    const mcuExportPath = path.resolve(process.cwd(), 'exports/mcu-complete-canvas.json');
    if (fs.existsSync(mcuExportPath)) {
      const mcuParsed = parseCanvasImportJson(fs.readFileSync(mcuExportPath, 'utf8'));
      const mcuTimeline = groupCanvasNodesByYearAndMonth(mcuParsed.nodes);
      assert.equal(mcuTimeline.totalDated + mcuTimeline.totalUndated, mcuParsed.nodes.length);
      assert.ok(mcuTimeline.years.some((y) => y.year === 2008));
      assert.ok(mcuTimeline.years.some((y) => y.year === 2026));
      assert.ok(mcuParsed.nodes.some((n) => n.data.seriesTitle === 'Loki' && n.data.seasonNumber === 2));
    }

    const viewSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/canvas/FranchiseCanvasView.tsx'),
      'utf8'
    );
    const calSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/canvas/FranchiseCalendarView.tsx'),
      'utf8'
    );
    assert.match(viewSrc, /onlyRenderVisibleElements/);
    assert.match(viewSrc, /CanvasNodeActionsContext\.Provider/);
    assert.match(viewSrc, /FranchiseCalendarView/);
    assert.match(viewSrc, /setViewMode\('calendar'\)/);
    assert.match(calSrc, /Month Calendar/);
    assert.match(calSrc, /Year Timeline/);
    assert.match(calSrc, /Undated \/ TBA/);
  });

  it('should keep Season 1 and Season 2 distinct in merge and expand multi-season TV nodes in Calendar View', () => {
    const existing = [
      {
        id: 'loki_s1',
        type: 'mediaNode',
        position: { x: 0, y: 0 },
        data: {
          title: 'Loki — Season 1',
          seriesTitle: 'Loki',
          seasonNumber: 1,
          type: 'tv',
          tmdbId: 84958,
          releaseDate: '2021-06-09',
          year: 2021,
          universes: ['MCU']
        }
      }
    ];
    const incoming = {
      name: 'Multiverse Saga',
      nodes: [
        {
          id: 'ms_loki_s1',
          type: 'mediaNode',
          position: { x: 0, y: 0 },
          data: {
            title: 'Loki — Season 1',
            seriesTitle: 'Loki',
            seasonNumber: 1,
            type: 'tv',
            tmdbId: 84958,
            releaseDate: '2021-06-09',
            year: 2021
          }
        },
        {
          id: 'ms_loki_s2',
          type: 'mediaNode',
          position: { x: 300, y: 0 },
          data: {
            title: 'Loki — Season 2',
            seriesTitle: 'Loki',
            seasonNumber: 2,
            type: 'tv',
            tmdbId: 84958,
            releaseDate: '2023-10-05',
            year: 2023
          }
        }
      ],
      edges: [
        { id: 'e_loki', source: 'ms_loki_s1', target: 'ms_loki_s2', relationType: 'sequel' }
      ]
    };

    const merged = mergeCanvasGraphs(existing, [], incoming, 'MCU');
    assert.equal(merged.nodes.length, 2);
    assert.equal(merged.stats.mergedBridgeNodes, 1);
    assert.equal(merged.stats.addedNodes, 1);
    assert.equal(merged.edges[0].source, 'loki_s1');
    assert.equal(merged.edges[0].target, 'ms_loki_s2');

    // Whole-show TV node with data.seasons expands into 2 distinct calendar entries
    const wholeShow = [
      {
        id: 'dd_born_again',
        type: 'mediaNode',
        position: { x: 0, y: 0 },
        data: {
          title: 'Daredevil: Born Again',
          type: 'tv',
          tmdbId: 202555,
          releaseDate: '2025-03-04',
          year: 2025,
          seasons: [
            { seasonNumber: 1, name: 'Season 1', airDate: '2025-03-04', episodeCount: 9, watchedCount: 9, status: 'completed' },
            { seasonNumber: 2, name: 'Season 2', airDate: '2026-03-04', episodeCount: 8, watchedCount: 0, status: 'plan_to_watch' }
          ]
        }
      }
    ];
    const expandedTimeline = groupCanvasNodesByYearAndMonth(wholeShow);
    assert.equal(expandedTimeline.totalDated, 2);
    assert.equal(expandedTimeline.years.length, 2);
    assert.equal(expandedTimeline.years[0].year, 2025);
    assert.equal(expandedTimeline.years[0].months[0].items[0].seasonLabel, 'S1');
    assert.equal(expandedTimeline.years[0].watchedCount, 1);
    assert.equal(expandedTimeline.years[1].year, 2026);
    assert.equal(expandedTimeline.years[1].months[0].items[0].seasonLabel, 'S2');
    assert.equal(expandedTimeline.years[1].watchedCount, 0);
  });

  it('validates BUNDLED_CANVASES and seeds all 40 boards once without respawning deleted boards', async () => {
    const {
      SEEDED_BUNDLED_CANVASES_SETTING_KEY,
      seedBundledCanvases
    } = await import('../../src/utils/canvasSeed.ts');
    const { BUNDLED_CANVASES } = await import('../../src/data/bundledCanvases.ts');
    assert.equal(BUNDLED_CANVASES.length, 40);

    const bladeEntry = BUNDLED_CANVASES.find((e) => e.seedKey === 'marvel_legacy_blade');
    const ddEntry = BUNDLED_CANVASES.find((e) => e.seedKey === 'marvel_legacy_daredevil_elektra');
    const m90sEntry = BUNDLED_CANVASES.find((e) => e.seedKey === 'marvel_ext_90s_animated');
    assert.ok(bladeEntry);
    assert.ok(ddEntry);
    assert.ok(m90sEntry);

    for (const entry of BUNDLED_CANVASES) {
      assert.equal(entry.payload.schemaVersion, 1);
      assert.equal(entry.payload.app, 'BingeLog');
      assert.ok(Array.isArray(entry.payload.canvas.nodes) && entry.payload.canvas.nodes.length > 0);
      assert.ok(Array.isArray(entry.payload.canvas.edges));
    }

    const bladeKeys = bladeEntry.payload.canvas.nodes.flatMap((n) => getCanonicalMediaKeys(n));
    const ddKeys = ddEntry.payload.canvas.nodes.flatMap((n) => getCanonicalMediaKeys(n));
    const m90sKeys = m90sEntry.payload.canvas.nodes.flatMap((n) => getCanonicalMediaKeys(n));
    assert.ok(bladeKeys.includes('tmdb:movie:533535'));
    assert.ok(ddKeys.includes('tmdb:movie:533535'));
    assert.ok(m90sKeys.includes('tmdb:tv:138502:s1'));
    assert.ok(m90sKeys.includes('tmdb:tv:138502:s2'));

    // First seed: pre-create one matching board by case-insensitive name to ensure it's skipped cleanly
    await dbModule.saveCanvas({
      name: 'blade universe',
      description: 'Pre-existing Blade board',
      nodes: [],
      edges: []
    });

    const first = await seedBundledCanvases();
    assert.equal(first.addedCount, 39);
    const canvasesAfterFirst = await dbModule.getCanvases();
    assert.equal(canvasesAfterFirst.length, 40);

    const recordedKeys = await dbModule.getSetting(SEEDED_BUNDLED_CANVASES_SETTING_KEY, []);
    assert.equal(recordedKeys.length, 40);

    // Second seed: idempotent (0 added)
    const second = await seedBundledCanvases();
    assert.equal(second.addedCount, 0);
    assert.equal((await dbModule.getCanvases()).length, 40);

    // Delete a seeded board; subsequent seed should NOT respawn it
    const toDelete = canvasesAfterFirst.find((c) => c.name === 'Howard the Duck (1986) Universe');
    assert.ok(toDelete);
    await dbModule.deleteCanvas(toDelete.id);
    assert.equal((await dbModule.getCanvases()).length, 39);

    const third = await seedBundledCanvases();
    assert.equal(third.addedCount, 0);
    assert.equal((await dbModule.getCanvases()).length, 39);
  });

  it('merges multiple boards sequentially with cross-board bridge deduplication and exposes multi-select UI contracts', () => {
    const existing = [
      {
        id: 'mcu_dw',
        type: 'mediaNode',
        position: { x: 0, y: 0 },
        data: {
          title: 'Deadpool & Wolverine',
          type: 'movie',
          tmdbId: 533535,
          releaseDate: '2024-07-24',
          year: 2024,
          universes: ['Marvel Cinematic Universe']
        }
      }
    ];

    const incomingBoards = [
      {
        name: 'Blade Universe',
        nodes: [
          {
            id: 'blade_1',
            type: 'mediaNode',
            position: { x: 0, y: 0 },
            data: { title: 'Blade', type: 'movie', tmdbId: 36647, year: 1998, universes: ['Blade Universe'] }
          },
          {
            id: 'blade_dw',
            type: 'mediaNode',
            position: { x: 300, y: 0 },
            data: { title: 'Deadpool & Wolverine', type: 'movie', tmdbId: 533535, year: 2024, universes: ['Blade Universe'] }
          }
        ],
        edges: [
          { id: 'e_blade_dw', source: 'blade_1', target: 'blade_dw', relationType: 'release' }
        ]
      },
      {
        name: 'Daredevil & Elektra',
        nodes: [
          {
            id: 'dd_1',
            type: 'mediaNode',
            position: { x: 0, y: 0 },
            data: { title: 'Daredevil', type: 'movie', tmdbId: 9480, year: 2003, universes: ['Daredevil & Elektra'] }
          },
          {
            id: 'dd_dw',
            type: 'mediaNode',
            position: { x: 300, y: 0 },
            data: { title: 'Deadpool & Wolverine', type: 'movie', tmdbId: 533535, year: 2024, universes: ['Daredevil & Elektra'] }
          }
        ],
        edges: [
          { id: 'e_dd_dw', source: 'dd_1', target: 'dd_dw', relationType: 'release' }
        ]
      },
      {
        name: "Sony's Spider-Man Universe",
        nodes: [
          {
            id: 'ssu_venom',
            type: 'mediaNode',
            position: { x: 0, y: 0 },
            data: { title: 'Venom', type: 'movie', tmdbId: 335983, year: 2018, universes: ["Sony's Spider-Man Universe"] }
          },
          {
            id: 'ssu_atsv',
            type: 'mediaNode',
            position: { x: 300, y: 0 },
            data: { title: 'Spider-Man: Across the Spider-Verse', type: 'movie', tmdbId: 569094, year: 2023, universes: ["Sony's Spider-Man Universe"] }
          }
        ],
        edges: [
          { id: 'e_ssu_atsv', source: 'ssu_venom', target: 'ssu_atsv', relationType: 'release' }
        ]
      },
      {
        name: 'Spider-Verse Universe',
        nodes: [
          {
            id: 'sv_itsv',
            type: 'mediaNode',
            position: { x: 0, y: 0 },
            data: { title: 'Spider-Man: Into the Spider-Verse', type: 'movie', tmdbId: 324857, year: 2018, universes: ['Spider-Verse Universe'] }
          },
          {
            id: 'sv_atsv',
            type: 'mediaNode',
            position: { x: 300, y: 0 },
            data: { title: 'Spider-Man: Across the Spider-Verse', type: 'movie', tmdbId: 569094, year: 2023, universes: ['Spider-Verse Universe'] }
          }
        ],
        edges: [
          { id: 'e_sv_atsv', source: 'sv_itsv', target: 'sv_atsv', relationType: 'release' }
        ]
      }
    ];

    const merged = mergeMultipleCanvasGraphs(existing, [], incomingBoards, 'MCU');
    assert.equal(merged.nodes.length, 6);
    assert.equal(merged.stats.addedNodes, 5);
    assert.equal(merged.edges.length, 4);

    const dwNode = merged.nodes.find((n) => n.data.tmdbId === 533535);
    assert.ok(dwNode);
    assert.equal(dwNode.id, 'mcu_dw');
    assert.equal(dwNode.data.isCrossover, true);
    assert.deepEqual(dwNode.data.universes, [
      'Marvel Cinematic Universe',
      'Blade Universe',
      'Daredevil & Elektra'
    ]);

    const atsvNode = merged.nodes.find((n) => n.data.tmdbId === 569094);
    assert.ok(atsvNode);
    assert.equal(atsvNode.data.isCrossover, true);
    assert.deepEqual(atsvNode.data.universes, [
      "Sony's Spider-Man Universe",
      'Spider-Verse Universe'
    ]);

    assert.equal(merged.stats.mergedBridgeNodes, 2);
    assert.deepEqual(merged.stats.bridgeTitles, [
      'Deadpool & Wolverine',
      'Spider-Man: Across the Spider-Verse'
    ]);

    const importModalSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/canvas/CanvasImportModal.tsx'),
      'utf8'
    );
    assert.ok(importModalSource.includes('onMergeMultipleIntoCurrentBoard'));
    assert.ok(importModalSource.includes('selectedBoardIds'));
    assert.ok(importModalSource.includes('Select Bridges'));
  });
});
