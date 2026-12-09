import { getCanvases, saveCanvas, getSetting, setSetting } from '../db/index';
import { BUNDLED_CANVASES, type BundledCanvasEntry } from '../data/bundledCanvases';
import type { FranchiseCanvas } from '../types';

export const SEEDED_BUNDLED_CANVASES_SETTING_KEY = 'seeded_bundled_canvas_ids';

export interface SeedBundledCanvasesDeps {
  bundled?: BundledCanvasEntry[];
  getCanvases?: () => Promise<FranchiseCanvas[]>;
  saveCanvas?: (canvas: Partial<FranchiseCanvas> & { name: string }) => Promise<FranchiseCanvas>;
  getSetting?: <T = unknown>(key: string, defaultValue?: T | null) => Promise<T | null>;
  setSetting?: <T = unknown>(key: string, value: T) => Promise<T>;
}

export interface SeedBundledCanvasesResult {
  addedCount: number;
  addedNames: string[];
}

/**
 * Seed curated Franchise Canvas boards into IndexedDB exactly once per seedKey.
 * Preserves user deletions/renames on subsequent loads and skips duplicates if a board
 * with the same name already exists.
 */
export async function seedBundledCanvases(
  deps: SeedBundledCanvasesDeps = {}
): Promise<SeedBundledCanvasesResult> {
  const bundled = deps.bundled ?? BUNDLED_CANVASES;
  const readCanvases = deps.getCanvases ?? getCanvases;
  const writeCanvas = deps.saveCanvas ?? saveCanvas;
  const readSetting = deps.getSetting ?? getSetting;
  const writeSetting = deps.setSetting ?? setSetting;

  const existingSeedKeys =
    (await readSetting<string[]>(SEEDED_BUNDLED_CANVASES_SETTING_KEY, [])) || [];
  const seededSet = new Set(existingSeedKeys);

  const pending = bundled.filter((entry) => !seededSet.has(entry.seedKey));
  if (pending.length === 0) {
    return { addedCount: 0, addedNames: [] };
  }

  const existingCanvases = await readCanvases();
  const existingNamesLower = new Set(
    existingCanvases.map((c) => (c.name || '').trim().toLowerCase())
  );

  const nextSeededKeys = [...existingSeedKeys];
  const addedNames: string[] = [];

  for (const entry of pending) {
    const canvasData = entry.payload?.canvas;
    const rawName = (canvasData?.name || '').trim();
    if (!rawName) {
      if (!seededSet.has(entry.seedKey)) {
        seededSet.add(entry.seedKey);
        nextSeededKeys.push(entry.seedKey);
      }
      continue;
    }

    const lowerName = rawName.toLowerCase();
    if (!existingNamesLower.has(lowerName)) {
      await writeCanvas({
        name: rawName,
        description: canvasData.description || '',
        nodes: canvasData.nodes || [],
        edges: canvasData.edges || [],
        viewport: canvasData.viewport
      });
      existingNamesLower.add(lowerName);
      addedNames.push(rawName);
    }

    if (!seededSet.has(entry.seedKey)) {
      seededSet.add(entry.seedKey);
      nextSeededKeys.push(entry.seedKey);
    }
  }

  await writeSetting(SEEDED_BUNDLED_CANVASES_SETTING_KEY, nextSeededKeys);

  return {
    addedCount: addedNames.length,
    addedNames
  };
}
