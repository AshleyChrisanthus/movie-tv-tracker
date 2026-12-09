import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getDbModule, resetDatabase } from '../helpers/setup.js';
import {
  serializeCanvasForExport,
  buildCanvasExportFilename,
  parseCanvasImportJson,
  mergeCanvasGraphs
} from '../../src/utils/canvasTransfer.ts';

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

  it('should include canvases in all backup export modes and restore via importData', async () => {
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

    // Test compact backup export
    const backupCompact = await dbModule.exportAllData({ mode: 'compact' });
    assert.ok(Array.isArray(backupCompact.canvases));
    assert.equal(backupCompact.canvases.length, 1);
    assert.equal(backupCompact.canvases[0].id, 'canvas_lotr');

    // Test minimal backup export
    const backupMinimal = await dbModule.exportAllData({ mode: 'minimal' });
    assert.ok(Array.isArray(backupMinimal.canvases));
    assert.equal(backupMinimal.canvases.length, 1);

    // Test wipe & importData restore
    await dbModule.deleteCanvas('canvas_lotr');
    const emptyCheck = await dbModule.getCanvases();
    assert.equal(emptyCheck.length, 0);

    await dbModule.importData(backupCompact, false);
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
});
