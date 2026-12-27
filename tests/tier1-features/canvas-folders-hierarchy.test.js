import { describe, it, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getDbModule, resetDatabase } from '../helpers/setup.js';

describe('Tier 1: Franchise Canvas Folders, Sub-Boards & Cross-Board Bridges (Issue #70)', () => {
  let dbModule;
  let buildCanvasTree;
  let getCanvasBreadcrumb;
  let getCanvasLocationLabel;
  let getCanvasExportHierarchyHints;
  let flattenTreeForSelect;
  let buildCrossBoardBridgeIndex;
  let getLinkedBoardsForNodeData;
  let getBridgedBoardsForCanvas;
  let serializeCanvasOrganization;
  let parseCanvasOrganizationJson;
  let isCanvasOrganizationJson;
  let computeFocusedGraph;
  let getFocusViewsForNode;
  let resolveMediaNodeOverlaps;
  let MEDIA_NODE_WIDTH;
  let MEDIA_NODE_HEIGHT;
  let serializeCanvasForExport;
  let parseCanvasImportJson;
  let mergeSyncPayload;

  before(async () => {
    const hierarchy = await import('../../src/utils/canvasHierarchy.ts');
    buildCanvasTree = hierarchy.buildCanvasTree;
    getCanvasBreadcrumb = hierarchy.getCanvasBreadcrumb;
    getCanvasLocationLabel = hierarchy.getCanvasLocationLabel;
    getCanvasExportHierarchyHints = hierarchy.getCanvasExportHierarchyHints;
    flattenTreeForSelect = hierarchy.flattenTreeForSelect;
    buildCrossBoardBridgeIndex = hierarchy.buildCrossBoardBridgeIndex;
    getLinkedBoardsForNodeData = hierarchy.getLinkedBoardsForNodeData;
    getBridgedBoardsForCanvas = hierarchy.getBridgedBoardsForCanvas;
    serializeCanvasOrganization = hierarchy.serializeCanvasOrganization;
    parseCanvasOrganizationJson = hierarchy.parseCanvasOrganizationJson;
    isCanvasOrganizationJson = hierarchy.isCanvasOrganizationJson;
    computeFocusedGraph = hierarchy.computeFocusedGraph;
    getFocusViewsForNode = hierarchy.getFocusViewsForNode;
    resolveMediaNodeOverlaps = hierarchy.resolveMediaNodeOverlaps;
    MEDIA_NODE_WIDTH = hierarchy.MEDIA_NODE_WIDTH;
    MEDIA_NODE_HEIGHT = hierarchy.MEDIA_NODE_HEIGHT;

    const transfer = await import('../../src/utils/canvasTransfer.ts');
    serializeCanvasForExport = transfer.serializeCanvasForExport;
    parseCanvasImportJson = transfer.parseCanvasImportJson;

    const merger = await import('../../src/services/cloudSync/merger.ts');
    mergeSyncPayload = merger.mergeSyncPayload;
  });

  beforeEach(async () => {
    await resetDatabase();
    dbModule = await getDbModule();
  });

  it('supports nested folder CRUD, cycle prevention, and non-destructive folder deletion', async () => {
    const root = await dbModule.saveCanvasFolder({ name: 'Alpha Universe', color: '#3b82f6' });
    const sub = await dbModule.saveCanvasFolder({
      name: 'Spin-offs',
      parentFolderId: root.id,
      color: '#10b981'
    });
    const deep = await dbModule.saveCanvasFolder({
      name: 'Animated',
      parentFolderId: sub.id
    });

    const boardInSub = await dbModule.saveCanvas({
      name: 'Side Story A',
      folderId: sub.id,
      nodes: [],
      edges: []
    });

    assert.equal(sub.parentFolderId, root.id);
    assert.equal(deep.parentFolderId, sub.id);
    assert.equal(boardInSub.folderId, sub.id);

    // Prevent cyclic reparenting: root cannot become a child of its own descendant `deep`
    const reparented = await dbModule.saveCanvasFolder({
      id: root.id,
      name: 'Alpha Universe',
      parentFolderId: deep.id
    });
    assert.equal(reparented.parentFolderId, null);

    // Non-destructive delete of `sub` promotes `deep` and `boardInSub` up to `root`
    await dbModule.deleteCanvasFolder(sub.id);

    const remainingFolders = await dbModule.getCanvasFolders();
    assert.equal(remainingFolders.length, 2);
    const promotedDeep = remainingFolders.find((f) => f.id === deep.id);
    assert.ok(promotedDeep);
    assert.equal(promotedDeep.parentFolderId, root.id);

    const refreshedBoard = await dbModule.getCanvasById(boardInSub.id);
    assert.ok(refreshedBoard);
    assert.equal(refreshedBoard.folderId, root.id);
  });

  it('supports board/sub-board nesting, moveCanvas cycle guard, and non-destructive deletion', async () => {
    const folder = await dbModule.saveCanvasFolder({ name: 'Main Saga' });
    const parentBoard = await dbModule.saveCanvas({
      name: 'Core Timeline',
      folderId: folder.id,
      nodes: [],
      edges: []
    });
    const childBoard = await dbModule.saveCanvas({
      name: 'Team Sub-Arc',
      parentCanvasId: parentBoard.id,
      folderId: folder.id, // Must be cleared because parentCanvasId is set
      nodes: [],
      edges: []
    });
    const grandChild = await dbModule.saveCanvas({
      name: 'Origin Mini',
      parentCanvasId: childBoard.id,
      nodes: [],
      edges: []
    });

    assert.equal(childBoard.parentCanvasId, parentBoard.id);
    assert.equal(childBoard.folderId, null);

    // Cycle guard: parentBoard cannot move under grandChild
    const guarded = await dbModule.moveCanvas(parentBoard.id, {
      parentCanvasId: grandChild.id,
      folderId: null
    });
    assert.equal(guarded.parentCanvasId, null);
    assert.equal(guarded.folderId, folder.id);

    // Move grandChild to root
    const movedToRoot = await dbModule.moveCanvas(grandChild.id, {
      folderId: null,
      parentCanvasId: null
    });
    assert.equal(movedToRoot.folderId, null);
    assert.equal(movedToRoot.parentCanvasId, null);

    // Non-destructive delete of parentBoard promotes childBoard to `folder`
    await dbModule.deleteCanvas(parentBoard.id);
    const promotedChild = await dbModule.getCanvasById(childBoard.id);
    assert.ok(promotedChild);
    assert.equal(promotedChild.parentCanvasId, null);
    assert.equal(promotedChild.folderId, folder.id);
  });

  it('builds cycle-safe trees, recursive counts, breadcrumbs, and indented select labels', () => {
    const folders = [
      { id: 'f1', name: 'Franchise Alpha', parentFolderId: null, color: '#e11d48', createdAt: '2026-01-01', updatedAt: '2026-01-01' },
      { id: 'f2', name: 'Classic Era', parentFolderId: 'f1', createdAt: '2026-01-01', updatedAt: '2026-01-01' },
      // Broken orphan folder should safely fall back to root
      { id: 'f_orphan', name: 'Standalone Folder', parentFolderId: 'does_not_exist', createdAt: '2026-01-01', updatedAt: '2026-01-01' },
      // Cyclic pair should safely fall back to root without infinite loops
      { id: 'f_cyc_a', name: 'Cycle A', parentFolderId: 'f_cyc_b', createdAt: '2026-01-01', updatedAt: '2026-01-01' },
      { id: 'f_cyc_b', name: 'Cycle B', parentFolderId: 'f_cyc_a', createdAt: '2026-01-01', updatedAt: '2026-01-01' }
    ];

    const canvases = [
      { id: 'b1', name: 'Core Saga', folderId: 'f1', parentCanvasId: null, nodes: [], edges: [], createdAt: '2026-01-01', updatedAt: '2026-01-01' },
      { id: 'b2', name: 'Squadron Arc', folderId: null, parentCanvasId: 'b1', nodes: [], edges: [], createdAt: '2026-01-01', updatedAt: '2026-01-01' },
      { id: 'b3', name: 'Retro Series', folderId: 'f2', parentCanvasId: null, nodes: [], edges: [], createdAt: '2026-01-01', updatedAt: '2026-01-01' },
      { id: 'b4', name: 'Unfiled Board', folderId: null, parentCanvasId: null, nodes: [], edges: [], createdAt: '2026-01-01', updatedAt: '2026-01-01' }
    ];

    const tree = buildCanvasTree(folders, canvases);
    assert.equal(tree.rootBoards.length, 1);
    assert.equal(tree.rootBoards[0].canvas.id, 'b4');
    // f1 + f_orphan + f_cyc_a + f_cyc_b are all reachable at root
    assert.equal(tree.folders.length, 4);

    const alphaNode = tree.folders.find((f) => f.folder.id === 'f1');
    assert.ok(alphaNode);
    assert.equal(alphaNode.totalBoards, 3); // b1 + sub-board b2 + b3 inside f2

    const breadcrumb = getCanvasBreadcrumb('b2', folders, canvases);
    assert.deepEqual(
      breadcrumb.map((item) => `${item.kind}:${item.name}`),
      ['folder:Franchise Alpha', 'canvas:Core Saga', 'canvas:Squadron Arc']
    );
    assert.equal(getCanvasLocationLabel(canvases[1], folders, canvases), 'Franchise Alpha / Core Saga');
    assert.equal(getCanvasLocationLabel(canvases[3], folders, canvases), 'Top Level');

    const hints = getCanvasExportHierarchyHints(canvases[1], folders, canvases);
    assert.deepEqual(hints, { parentBoardName: 'Core Saga' });
    const folderHints = getCanvasExportHierarchyHints(canvases[2], folders, canvases);
    assert.deepEqual(folderHints, { folderPath: ['Franchise Alpha', 'Classic Era'] });

    const flat = flattenTreeForSelect(folders, canvases);
    assert.equal(flat.length, 4);
    assert.ok(flat.some((item) => item.canvas.id === 'b2' && item.depth === 1));
  });

  it('indexes cross-board bridges by canonical media keys across separate branches', () => {
    const folders = [
      { id: 'f_main', name: 'Main Line', parentFolderId: null, createdAt: '2026-01-01', updatedAt: '2026-01-01' },
      { id: 'f_legacy', name: 'Legacy Line', parentFolderId: null, createdAt: '2026-01-01', updatedAt: '2026-01-01' }
    ];
    const sharedMovie = {
      title: 'Crossover Event',
      type: 'movie',
      tmdbId: 999001,
      year: 2024
    };
    const canvases = [
      {
        id: 'c_main',
        name: 'Primary Saga',
        folderId: 'f_main',
        nodes: [
          { id: 'n1', type: 'mediaNode', position: { x: 0, y: 0 }, data: { ...sharedMovie } },
          { id: 'n2', type: 'mediaNode', position: { x: 200, y: 0 }, data: { title: 'Origin Film', type: 'movie', tmdbId: 111001, year: 2008 } }
        ],
        edges: [],
        createdAt: '2026-01-01',
        updatedAt: '2026-01-01'
      },
      {
        id: 'c_leg_a',
        name: 'Classic Series A',
        folderId: 'f_legacy',
        nodes: [
          { id: 'na1', type: 'mediaNode', position: { x: 0, y: 0 }, data: { ...sharedMovie } }
        ],
        edges: [],
        createdAt: '2026-01-01',
        updatedAt: '2026-01-01'
      },
      {
        id: 'c_leg_b',
        name: 'Classic Series B',
        folderId: 'f_legacy',
        nodes: [
          { id: 'nb1', type: 'mediaNode', position: { x: 0, y: 0 }, data: { ...sharedMovie } }
        ],
        edges: [],
        createdAt: '2026-01-01',
        updatedAt: '2026-01-01'
      }
    ];

    const index = buildCrossBoardBridgeIndex(canvases);
    const linked = getLinkedBoardsForNodeData(sharedMovie, 'c_main', index, folders, canvases);
    assert.deepEqual(
      linked.map((b) => ({ name: b.canvasName, loc: b.locationLabel })),
      [
        { name: 'Classic Series A', loc: 'Legacy Line' },
        { name: 'Classic Series B', loc: 'Legacy Line' }
      ]
    );

    const bridged = getBridgedBoardsForCanvas('c_main', canvases, index, folders);
    assert.equal(bridged.length, 2);
    assert.equal(bridged[0].sharedCount, 1);
    assert.deepEqual(bridged[0].sharedTitles, ['Crossover Event']);

    const unlinked = getLinkedBoardsForNodeData(canvases[0].nodes[1].data, 'c_main', index, folders, canvases);
    assert.equal(unlinked.length, 0);
  });

  it('round-trips portable canvas_organization JSON and applies layouts cleanly', async () => {
    const existingFolder = await dbModule.saveCanvasFolder({ name: 'Franchise One', color: '#f97316' });
    const bMain = await dbModule.saveCanvas({ name: 'Main Continuity', nodes: [], edges: [] });
    const bSub = await dbModule.saveCanvas({ name: 'Spin-off Arc', nodes: [], edges: [] });
    const bAlt = await dbModule.saveCanvas({ name: 'Alt Timeline', nodes: [], edges: [] });

    const rawLayout = JSON.stringify({
      schemaVersion: 1,
      app: 'BingeLog',
      type: 'canvas_organization',
      exportedAt: new Date().toISOString(),
      folders: [
        { path: ['franchise one'] }, // Case-insensitive reuse
        { path: ['Franchise One', 'Alternates'], color: '#06b6d4' }
      ],
      assignments: [
        { boardName: 'Main Continuity', folderPath: ['Franchise One'] },
        { boardName: 'Spin-off Arc', parentBoardName: 'Main Continuity' },
        { boardName: 'Alt Timeline', folderPath: ['Franchise One', 'Alternates'] },
        { boardName: 'Nonexistent Board', folderPath: ['Franchise One'] }
      ]
    });

    assert.equal(isCanvasOrganizationJson(rawLayout), true);
    const parsed = parseCanvasOrganizationJson(rawLayout);
    const result = await dbModule.applyCanvasOrganization(parsed);

    assert.equal(result.createdFoldersCount, 1); // Only Alternates created; Franchise One reused
    assert.equal(result.movedBoardsCount, 3);
    assert.equal(result.skippedBoardsCount, 1);

    const foldersAfter = await dbModule.getCanvasFolders();
    assert.equal(foldersAfter.length, 2);
    const altFolder = foldersAfter.find((f) => f.name === 'Alternates');
    assert.ok(altFolder);
    assert.equal(altFolder.parentFolderId, existingFolder.id);

    const mainAfter = await dbModule.getCanvasById(bMain.id);
    const subAfter = await dbModule.getCanvasById(bSub.id);
    const altAfter = await dbModule.getCanvasById(bAlt.id);

    assert.equal(mainAfter.folderId, existingFolder.id);
    assert.equal(subAfter.parentCanvasId, bMain.id);
    assert.equal(subAfter.folderId, null);
    assert.equal(altAfter.folderId, altFolder.id);

    // Export current layout back to JSON and verify round-trip
    const exported = serializeCanvasOrganization(foldersAfter, [mainAfter, subAfter, altAfter]);
    assert.equal(exported.type, 'canvas_organization');
    assert.equal(exported.folders.length, 2);
    assert.equal(exported.assignments.length, 3);
    const reParsed = parseCanvasOrganizationJson(JSON.stringify(exported));
    assert.equal(reParsed.assignments.length, 3);
  });

  it('preserves optional folderPath and parentBoardName hints in single-board export/import', () => {
    const canvas = {
      id: 'c_hint',
      name: 'Hinted Board',
      description: 'Test board',
      nodes: [
        { id: 'n1', type: 'mediaNode', position: { x: 0, y: 0 }, data: { title: 'Film 1', type: 'movie', year: 2020 } }
      ],
      edges: [],
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01'
    };

    const exportedWithHints = serializeCanvasForExport(canvas, {
      folderPath: ['Group A', 'Subgroup B'],
      parentBoardName: 'Parent Board'
    });
    const parsedWithHints = parseCanvasImportJson(JSON.stringify(exportedWithHints));
    assert.deepEqual(parsedWithHints.folderPath, ['Group A', 'Subgroup B']);
    assert.equal(parsedWithHints.parentBoardName, 'Parent Board');

    const exportedLegacy = serializeCanvasForExport(canvas);
    const parsedLegacy = parseCanvasImportJson(JSON.stringify(exportedLegacy));
    assert.equal(parsedLegacy.folderPath, undefined);
    assert.equal(parsedLegacy.parentBoardName, undefined);
  });

  it('excludes folders & board hierarchy from backups, preserves them on overwrite import, and merges them cleanly in cloud sync', async () => {
    const folder = await dbModule.saveCanvasFolder({ name: 'Sci-Fi', color: '#8b5cf6' });
    const parent = await dbModule.saveCanvas({
      id: 'canvas_parent_sync',
      name: 'Space Opera',
      folderId: folder.id,
      nodes: [],
      edges: []
    });
    const child = await dbModule.saveCanvas({
      id: 'canvas_child_sync',
      name: 'Prequel Era',
      parentCanvasId: parent.id,
      nodes: [],
      edges: []
    });

    // Backup excludes canvases and canvas_folders, and overwrite import preserves existing local hierarchy
    const backup = await dbModule.exportAllData({ mode: 'compact' });
    assert.equal('canvases' in backup, false);
    assert.equal(backup.settings.some((s) => s.key === 'canvas_folders'), false);

    await dbModule.importData(backup, true);

    const restoredFolders = await dbModule.getCanvasFolders();
    assert.equal(restoredFolders.length, 1);
    assert.equal(restoredFolders[0].name, 'Sci-Fi');
    const restoredParent = await dbModule.getCanvasById(parent.id);
    const restoredChild = await dbModule.getCanvasById(child.id);
    assert.equal(restoredParent.folderId, folder.id);
    assert.equal(restoredChild.parentCanvasId, parent.id);

    // Cloud sync LWW merge + canvas_folder tombstone handling
    const olderIso = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString();
    const newerIso = new Date(Date.now() - 1 * 24 * 60 * 60 * 1000).toISOString();
    const localFolders = [
      { id: 'f_keep', name: 'Local Older', parentFolderId: null, createdAt: olderIso, updatedAt: olderIso },
      { id: 'f_del', name: 'Deleted Remotely', parentFolderId: null, createdAt: olderIso, updatedAt: olderIso }
    ];
    const remotePayload = {
      version: 1,
      updatedAt: newerIso,
      deviceId: 'remote_dev',
      media: [],
      episodes: [],
      customLists: [],
      canvases: [
        {
          ...restoredParent,
          folderId: 'f_keep',
          updatedAt: new Date(Date.now() + 60_000).toISOString()
        }
      ],
      canvasFolders: [
        { id: 'f_keep', name: 'Remote Renamed', parentFolderId: null, createdAt: olderIso, updatedAt: newerIso },
        { id: 'f_new', name: 'New Remote Folder', parentFolderId: 'f_keep', createdAt: newerIso, updatedAt: newerIso }
      ],
      tombstones: [
        { id: 'f_del', type: 'canvas_folder', deletedAt: newerIso }
      ]
    };

    const merged = mergeSyncPayload(
      {
        media: [],
        episodes: [],
        customLists: [],
        canvases: [restoredParent],
        canvasFolders: localFolders,
        tombstones: []
      },
      remotePayload
    );

    assert.equal(merged.hasChanges, true);
    assert.deepEqual(merged.deletedCanvasFolderIds, ['f_del']);
    assert.equal(merged.mergedCanvasFolders.length, 2);
    assert.equal(
      merged.mergedCanvasFolders.find((f) => f.id === 'f_keep')?.name,
      'Remote Renamed'
    );
    assert.equal(
      merged.mergedCanvases.find((c) => c.id === restoredParent.id)?.folderId,
      'f_keep'
    );
  });

  it('keeps hierarchy, sidebar, and modal source files franchise-agnostic and WCAG-compliant', () => {
    const files = [
      'src/utils/canvasHierarchy.ts',
      'src/components/canvas/CanvasSidebar.tsx',
      'src/components/canvas/CanvasOrganizationModals.tsx'
    ];
    for (const rel of files) {
      const content = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
      assert.equal(/\bmarvel\b/i.test(content), false, `${rel} must not hardcode Marvel`);
      assert.equal(/\bmcu\b/i.test(content), false, `${rel} must not hardcode MCU`);
      assert.equal(/\bfocus:outline-none\b/.test(content), false, `${rel} must not suppress focus outlines`);
      assert.equal(/\bfocus:ring-0\b/.test(content), false, `${rel} must not suppress focus rings`);
    }

    const modalsSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/canvas/CanvasOrganizationModals.tsx'),
      'utf8'
    );
    assert.ok(modalsSource.includes('<ModalDialog'), 'CanvasOrganizationModals must wrap dialogs in <ModalDialog>');
    assert.ok(modalsSource.includes('CanvasFocusViewModal'), 'CanvasOrganizationModals must export CanvasFocusViewModal');

    const sidebarSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/canvas/CanvasSidebar.tsx'),
      'utf8'
    );
    assert.ok(sidebarSource.includes('franchise-canvas-sidebar'), 'CanvasSidebar must apply franchise-canvas-sidebar hook');
    assert.ok(sidebarSource.includes('rounded-[22px]'), 'CanvasSidebar must use rounded-[22px] matching the topbar');
    assert.ok(sidebarSource.includes('New Folder Inside'), 'CanvasSidebar must allow creating folders inside boards');
    assert.ok(sidebarSource.includes('New Focus View'), 'CanvasSidebar must allow creating focus views');

    const mediaNodeSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/canvas/FranchiseMediaNode.tsx'),
      'utf8'
    );
    assert.ok(mediaNodeSource.includes('aspect-[3/4]'), 'FranchiseMediaNode must use portrait MediaCard poster aspect ratio');
    assert.ok(mediaNodeSource.includes('franchise-media-node-shell'), 'FranchiseMediaNode must apply franchise-media-node-shell hook');
    assert.ok(mediaNodeSource.includes('Focus views'), 'FranchiseMediaNode must render hover Focus view switcher');

    const ruiCss = fs.readFileSync(
      path.resolve(process.cwd(), 'src/responsive-ui/responsive-ui.css'),
      'utf8'
    );
    assert.ok(
      ruiCss.includes('html[data-mode="responsive-ui"] .franchise-canvas-sidebar'),
      'Responsive UI CSS must style .franchise-canvas-sidebar in light mode'
    );
    assert.ok(
      ruiCss.includes('html[data-mode="responsive-ui"][data-theme="dark"] .franchise-canvas-sidebar'),
      'Responsive UI CSS must style .franchise-canvas-sidebar in dark mode'
    );
    assert.ok(
      ruiCss.includes('html[data-mode="responsive-ui"] .franchise-media-node-shell'),
      'Responsive UI CSS must style .franchise-media-node-shell in light mode'
    );
    assert.ok(
      ruiCss.includes('html[data-mode="responsive-ui"][data-theme="dark"] .franchise-media-node-shell'),
      'Responsive UI CSS must style .franchise-media-node-shell in dark mode'
    );
  });

  it('supports folders inside boards, mixed cycle guards, breadcrumbs, and non-destructive promotion', async () => {
    const rootBoard = await dbModule.saveCanvas({
      name: 'Master Umbrella',
      nodes: [],
      edges: []
    });
    const innerFolder = await dbModule.saveCanvasFolder({
      name: 'Classic Category',
      parentCanvasId: rootBoard.id,
      color: '#eab308'
    });
    const innerSubfolder = await dbModule.saveCanvasFolder({
      name: '1970s Era',
      parentFolderId: innerFolder.id
    });
    const directSubBoard = await dbModule.saveCanvas({
      name: 'Flagship Series',
      parentCanvasId: rootBoard.id,
      nodes: [],
      edges: []
    });
    const nestedBoard = await dbModule.saveCanvas({
      name: 'Retro Show',
      folderId: innerSubfolder.id,
      nodes: [],
      edges: []
    });

    assert.equal(innerFolder.parentCanvasId, rootBoard.id);
    assert.equal(innerFolder.parentFolderId, null);

    // Mixed cycle guard: rootBoard cannot move inside nested folder that descends from rootBoard
    const guardedMove = await dbModule.moveCanvas(rootBoard.id, {
      folderId: innerSubfolder.id,
      parentCanvasId: null
    });
    assert.equal(guardedMove.folderId, null);
    assert.equal(guardedMove.parentCanvasId, null);

    // Mixed tree + breadcrumb check
    const allFolders = await dbModule.getCanvasFolders();
    const allCanvases = await dbModule.getCanvases();
    const tree = buildCanvasTree(allFolders, allCanvases);
    assert.equal(tree.rootBoards.length, 1);
    assert.equal(tree.rootBoards[0].canvas.id, rootBoard.id);
    assert.equal(tree.rootBoards[0].children.length, 1);
    assert.equal(tree.rootBoards[0].folders.length, 1);
    assert.equal(tree.rootBoards[0].totalDescendantBoards, 2);

    const crumb = getCanvasBreadcrumb(nestedBoard.id, allFolders, allCanvases);
    assert.deepEqual(
      crumb.map((c) => `${c.kind}:${c.name}`),
      [
        'canvas:Master Umbrella',
        'folder:Classic Category',
        'folder:1970s Era',
        'canvas:Retro Show'
      ]
    );
    assert.equal(
      getCanvasLocationLabel(nestedBoard, allFolders, allCanvases),
      'Master Umbrella / Classic Category / 1970s Era'
    );

    const exportHints = getCanvasExportHierarchyHints(nestedBoard, allFolders, allCanvases);
    assert.deepEqual(exportHints, {
      parentBoardName: 'Master Umbrella',
      folderPath: ['Classic Category', '1970s Era']
    });

    // Non-destructive delete of rootBoard promotes directSubBoard AND innerFolder to Top Level
    await dbModule.deleteCanvas(rootBoard.id);
    const promotedFolder = (await dbModule.getCanvasFolders()).find((f) => f.id === innerFolder.id);
    assert.ok(promotedFolder);
    assert.equal(promotedFolder.parentCanvasId, null);
    assert.equal(promotedFolder.parentFolderId, null);

    const promotedDirect = await dbModule.getCanvasById(directSubBoard.id);
    assert.ok(promotedDirect);
    assert.equal(promotedDirect.parentCanvasId, null);
    assert.equal(promotedDirect.folderId, null);

    // Deleting innerFolder (after placing it inside a new board) promotes child boards into that board
    const holderBoard = await dbModule.saveCanvas({ name: 'Holder Board', nodes: [], edges: [] });
    const folderInHolder = await dbModule.saveCanvasFolder({
      name: 'Temp Group',
      parentCanvasId: holderBoard.id
    });
    const childInTemp = await dbModule.saveCanvas({
      name: 'Moved Up Sub-board',
      folderId: folderInHolder.id,
      nodes: [],
      edges: []
    });
    await dbModule.deleteCanvasFolder(folderInHolder.id);
    const promotedToBoard = await dbModule.getCanvasById(childInTemp.id);
    assert.ok(promotedToBoard);
    assert.equal(promotedToBoard.parentCanvasId, holderBoard.id);
    assert.equal(promotedToBoard.folderId, null);
  });

  it('plans Option A organization layouts with folders inside boards and direct sub-boards', async () => {
    const umbrella = await dbModule.saveCanvas({ name: 'Umbrella', nodes: [], edges: [] });
    const flagship = await dbModule.saveCanvas({ name: 'Flagship Arc', nodes: [], edges: [] });
    const retro = await dbModule.saveCanvas({ name: 'Retro Arc', nodes: [], edges: [] });

    const payload = parseCanvasOrganizationJson(JSON.stringify({
      schemaVersion: 1,
      app: 'BingeLog',
      type: 'canvas_organization',
      exportedAt: new Date().toISOString(),
      folders: [
        { path: ['Animated'], parentBoardName: 'Umbrella', color: '#3b82f6' },
        { path: ['Animated', 'Vintage'], parentBoardName: 'Umbrella', color: '#06b6d4' }
      ],
      assignments: [
        { boardName: 'Umbrella' },
        { boardName: 'Flagship Arc', parentBoardName: 'Umbrella' },
        { boardName: 'Retro Arc', parentBoardName: 'Umbrella', folderPath: ['Animated', 'Vintage'] }
      ]
    }));

    const res = await dbModule.applyCanvasOrganization(payload);
    assert.equal(res.createdFoldersCount, 2);
    assert.equal(res.movedBoardsCount, 2);

    const folders = await dbModule.getCanvasFolders();
    const animated = folders.find((f) => f.name === 'Animated');
    const vintage = folders.find((f) => f.name === 'Vintage');
    assert.ok(animated && vintage);
    assert.equal(animated.parentCanvasId, umbrella.id);
    assert.equal(vintage.parentFolderId, animated.id);
    assert.equal(vintage.parentCanvasId, null);

    const flagshipAfter = await dbModule.getCanvasById(flagship.id);
    const retroAfter = await dbModule.getCanvasById(retro.id);
    assert.equal(flagshipAfter.parentCanvasId, umbrella.id);
    assert.equal(flagshipAfter.folderId, null);
    assert.equal(retroAfter.folderId, vintage.id);
    assert.equal(retroAfter.parentCanvasId, null);

    // Serialize round-trip keeps parentBoardName on folders & assignments
    const exported = serializeCanvasOrganization(folders, [umbrella, flagshipAfter, retroAfter]);
    assert.ok(exported.folders.some((f) => f.parentBoardName === 'Umbrella' && f.path.join('/') === 'Animated/Vintage'));
    assert.ok(exported.assignments.some((a) => a.boardName === 'Retro Arc' && a.parentBoardName === 'Umbrella'));
  });

  it('supports multi-membership focus views, 1-hop crossover neighbors, export/import, and cloud sync diff', async () => {
    const nodes = [
      { id: 'n_a', type: 'mediaNode', position: { x: 0, y: 0 }, data: { title: 'Part 1', type: 'movie', year: 2014 } },
      { id: 'n_b', type: 'mediaNode', position: { x: 250, y: 0 }, data: { title: 'Team Event', type: 'movie', year: 2018 } },
      { id: 'n_c', type: 'mediaNode', position: { x: 500, y: 0 }, data: { title: 'Part 2', type: 'movie', year: 2023 } },
      { id: 'n_d', type: 'mediaNode', position: { x: 750, y: 0 }, data: { title: 'Unrelated Film', type: 'movie', year: 2022 } }
    ];
    const edges = [
      { id: 'e1', source: 'n_a', target: 'n_b', relationType: 'crossover' },
      { id: 'e2', source: 'n_b', target: 'n_c', relationType: 'sequel' },
      { id: 'e3', source: 'n_c', target: 'n_d', relationType: 'release' }
    ];
    const focusViews = [
      {
        id: 'fv_1',
        name: 'Team Slice',
        color: '#06b6d4',
        nodeIds: ['n_a', 'n_c'],
        includeDirectCrossovers: false,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z'
      },
      {
        id: 'fv_2',
        name: 'Event Arc',
        color: '#f97316',
        nodeIds: ['n_b', 'n_c'],
        includeDirectCrossovers: true,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z'
      }
    ];

    // n_c belongs to BOTH focus views
    const memberViews = getFocusViewsForNode('n_c', focusViews);
    assert.deepEqual(memberViews.map((v) => v.name), ['Team Slice', 'Event Arc']);

    // Without neighbors: only n_a and n_c
    const strict = computeFocusedGraph(nodes, edges, focusViews[0], false);
    assert.deepEqual(strict.visibleNodes.map((n) => n.id), ['n_a', 'n_c']);
    assert.equal(strict.visibleEdges.length, 0);

    // With 1-hop neighbors: pulls in n_b and n_d as context neighbors
    const withNeighbors = computeFocusedGraph(nodes, edges, focusViews[0], true);
    assert.deepEqual(withNeighbors.visibleNodes.map((n) => n.id), ['n_a', 'n_b', 'n_c', 'n_d']);
    assert.equal(withNeighbors.neighborNodeIds.has('n_b'), true);
    assert.equal(withNeighbors.neighborNodeIds.has('n_d'), true);
    assert.equal(withNeighbors.visibleEdges.length, 3);

    // Persist in DB & round-trip via export/import
    const saved = await dbModule.saveCanvas({
      name: 'Focus Test Board',
      nodes,
      edges,
      focusViews
    });
    assert.equal(saved.focusViews.length, 2);

    const exported = serializeCanvasForExport(saved);
    const parsed = parseCanvasImportJson(JSON.stringify(exported));
    assert.equal(parsed.focusViews.length, 2);
    assert.deepEqual(parsed.focusViews[0].nodeIds, ['n_a', 'n_c']);

    // Cloud sync detects focusViews-only changes
    const remoteUpdated = {
      version: 1,
      updatedAt: new Date(Date.now() + 60_000).toISOString(),
      deviceId: 'remote_dev',
      media: [],
      episodes: [],
      customLists: [],
      canvases: [{ ...saved, focusViews: [focusViews[0]] }],
      canvasFolders: [],
      tombstones: []
    };
    const merged = mergeSyncPayload(
      {
        media: [],
        episodes: [],
        customLists: [],
        canvases: [saved],
        canvasFolders: [],
        tombstones: []
      },
      remoteUpdated
    );
    assert.equal(merged.hasChanges, true);
  });

  it('resolves legacy compact vertical overlaps for portrait nodes without distorting spaced rows', () => {
    const legacyNodes = [
      { id: 'c1_r1', type: 'mediaNode', position: { x: 0, y: 220 }, data: { title: 'A1', type: 'movie' } },
      { id: 'c1_r2', type: 'mediaNode', position: { x: 0, y: 440 }, data: { title: 'A2', type: 'movie' } },
      { id: 'c1_r3', type: 'mediaNode', position: { x: 0, y: 660 }, data: { title: 'A3', type: 'movie' } },
      { id: 'c2_r1', type: 'mediaNode', position: { x: 390, y: 220 }, data: { title: 'B1', type: 'movie' } },
      { id: 'c2_r2', type: 'mediaNode', position: { x: 390, y: 440 }, data: { title: 'B2', type: 'movie' } },
      { id: 'c2_micro', type: 'mediaNode', position: { x: 390, y: 450 }, data: { title: 'B3', type: 'movie' } }
    ];

    const { nodes: spaced, adjusted } = resolveMediaNodeOverlaps(legacyNodes);
    assert.equal(adjusted, true);

    // Row 1 across columns remains horizontally aligned
    const a1 = spaced.find((n) => n.id === 'c1_r1');
    const b1 = spaced.find((n) => n.id === 'c2_r1');
    assert.equal(a1.position.y, b1.position.y);

    // Zero pairwise bounding-box overlaps remain
    for (let i = 0; i < spaced.length; i++) {
      for (let j = i + 1; j < spaced.length; j++) {
        const a = spaced[i];
        const b = spaced[j];
        const overlapsX = Math.abs(a.position.x - b.position.x) < MEDIA_NODE_WIDTH;
        const overlapsY = Math.abs(a.position.y - b.position.y) < MEDIA_NODE_HEIGHT;
        assert.equal(overlapsX && overlapsY, false, `Nodes ${a.id} and ${b.id} must not overlap`);
      }
    }

    // Already well-spaced single-row graph is a no-op
    const singleRow = [
      { id: 's1', type: 'mediaNode', position: { x: 0, y: 100 }, data: { title: 'S1', type: 'movie' } },
      { id: 's2', type: 'mediaNode', position: { x: 350, y: 100 }, data: { title: 'S2', type: 'movie' } }
    ];
    const untouched = resolveMediaNodeOverlaps(singleRow);
    assert.equal(untouched.adjusted, false);
  });

  it('applies and round-trips declarative focusViews in canvas_organization JSON idempotently', async () => {
    const board = await dbModule.saveCanvas({
      name: 'Saga Alpha',
      nodes: [
        { id: 'n1', type: 'mediaNode', position: { x: 0, y: 0 }, data: { title: 'Pilot Film', type: 'movie', tmdbId: 101, universes: ['Core Arc'] } },
        { id: 'n2', type: 'mediaNode', position: { x: 300, y: 0 }, data: { title: 'Team-Up Special', type: 'movie', tmdbId: 102, universes: ['Core Arc', 'Spin-Off Arc'] } },
        { id: 'n3', type: 'mediaNode', position: { x: 600, y: 0 }, data: { title: 'Side Story', type: 'tv', tmdbId: 103, universes: ['Spin-Off Arc'] } }
      ],
      edges: []
    });

    const orgJson = parseCanvasOrganizationJson(JSON.stringify({
      schemaVersion: 1,
      app: 'BingeLog',
      type: 'canvas_organization',
      exportedAt: new Date().toISOString(),
      assignments: [
        {
          boardName: 'Saga Alpha',
          focusViews: [
            { name: 'Core Slice', color: '#3b82f6', universes: ['Core Arc'] },
            { name: 'By ID & Title', color: '#10b981', includeDirectCrossovers: true, tmdbIds: [102], nodeTitles: ['Side Story'] },
            { name: 'No Matches', nodeTitles: ['Does Not Exist'] }
          ]
        }
      ]
    }));

    const first = await dbModule.applyCanvasOrganization(orgJson);
    assert.equal(first.syncedFocusViewsCount, 2);

    const saved = await dbModule.getCanvasById(board.id);
    assert.equal(saved.focusViews.length, 2);
    assert.deepEqual(saved.focusViews.find((v) => v.name === 'Core Slice').nodeIds, ['n1', 'n2']);
    assert.deepEqual(saved.focusViews.find((v) => v.name === 'By ID & Title').nodeIds, ['n2', 'n3']);
    assert.equal(saved.focusViews.find((v) => v.name === 'By ID & Title').includeDirectCrossovers, true);

    // Re-applying same layout is idempotent
    const second = await dbModule.applyCanvasOrganization(orgJson);
    assert.equal(second.syncedFocusViewsCount, 0);

    // Exported layout JSON preserves focusViews
    const exported = serializeCanvasOrganization([], [saved]);
    const assignment = exported.assignments.find((a) => a.boardName === 'Saga Alpha');
    assert.ok(assignment && assignment.focusViews.length === 2);
    assert.ok(assignment.focusViews[0].nodeTitles.length === 2);
  });
});
