import { TILE_DEFS, type TileType } from '../../src/shared/tiles.js';
import type { TileAsset } from '../../src/shared/types.js';

const proceduralCache = new Map<string, HTMLCanvasElement>();
const assetMeta = new Map<string, TileAsset>();
const loadedImages = new Map<string, HTMLImageElement>();
const loadingQueue: string[] = [];
const queuedOrLoading = new Set<string>();
const failedIds = new Set<string>();
const MAX_CONCURRENT_LOADS = 12;
let activeLoads = 0;

let onTileImageReady: (() => void) | null = null;
let notifyTimer: number | null = null;

function scheduleNotify(): void {
  if (!onTileImageReady || notifyTimer !== null) return;
  notifyTimer = window.setTimeout(() => {
    notifyTimer = null;
    onTileImageReady?.();
  }, 120);
}

export function setOnTileImageReady(cb: () => void): void {
  onTileImageReady = cb;
}

/**
 * Only stores metadata — does NOT eagerly fire 4,000+ HTTP image requests!
 * Images are lazy-loaded on demand when a tile is actually drawn in the viewport.
 */
export function syncTileAssets(assets: TileAsset[]): void {
  const nextIds = new Set<string>();
  for (const asset of assets) {
    nextIds.add(asset.id);
    const prev = assetMeta.get(asset.id);
    if (prev && prev.imageUrl !== asset.imageUrl) {
      loadedImages.delete(asset.id);
      queuedOrLoading.delete(asset.id);
      failedIds.delete(asset.id);
    }
    assetMeta.set(asset.id, asset);
  }
  for (const key of [...assetMeta.keys()]) {
    if (!nextIds.has(key)) {
      assetMeta.delete(key);
      loadedImages.delete(key);
      queuedOrLoading.delete(key);
      failedIds.delete(key);
    }
  }
}

function pumpQueue(): void {
  while (activeLoads < MAX_CONCURRENT_LOADS && loadingQueue.length > 0) {
    const id = loadingQueue.shift()!;
    const asset = assetMeta.get(id);
    if (!asset || !asset.hasImage || !asset.imageUrl || loadedImages.has(id) || failedIds.has(id)) {
      queuedOrLoading.delete(id);
      continue;
    }
    activeLoads += 1;
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      activeLoads -= 1;
      loadedImages.set(id, img);
      queuedOrLoading.delete(id);
      scheduleNotify();
      pumpQueue();
    };
    img.onerror = () => {
      activeLoads -= 1;
      failedIds.add(id);
      queuedOrLoading.delete(id);
      pumpQueue();
    };
    img.src = asset.imageUrl;
  }
}

function ensureLazyLoad(tileId: string): void {
  if (loadedImages.has(tileId) || queuedOrLoading.has(tileId) || failedIds.has(tileId)) return;
  const asset = assetMeta.get(tileId);
  if (!asset || !asset.hasImage || !asset.imageUrl) return;
  queuedOrLoading.add(tileId);
  loadingQueue.push(tileId);
  pumpQueue();
}

function px(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string): void {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

function drawSprite(ctx: CanvasRenderingContext2D, id: TileType): void {
  switch (id) {
    case 'void':
      return;
    case 'floor':
      px(ctx, 0, 0, 16, 16, '#3a3444');
      px(ctx, 0, 0, 16, 1, '#484056');
      px(ctx, 0, 8, 16, 1, '#484056');
      px(ctx, 7, 0, 1, 8, '#2d2836');
      px(ctx, 15, 8, 1, 8, '#2d2836');
      return;
    case 'wall':
      px(ctx, 0, 0, 16, 16, '#3f4258');
      px(ctx, 0, 0, 16, 4, '#5a5f7a');
      px(ctx, 0, 4, 16, 1, '#262838');
      px(ctx, 0, 9, 16, 1, '#262838');
      px(ctx, 7, 4, 1, 5, '#262838');
      px(ctx, 3, 9, 1, 5, '#262838');
      return;
    case 'door':
      px(ctx, 1, 0, 14, 16, '#523418');
      px(ctx, 3, 1, 10, 15, '#8b6220');
      px(ctx, 4, 2, 8, 13, '#a4742a');
      px(ctx, 10, 9, 2, 2, '#ffd466');
      return;
    case 'gate':
      px(ctx, 0, 0, 16, 16, '#3d3328');
      px(ctx, 1, 1, 14, 15, '#6e5026');
      px(ctx, 2, 2, 5, 13, '#8f6932');
      px(ctx, 9, 2, 5, 13, '#8f6932');
      px(ctx, 7, 1, 2, 15, '#2d2318');
      return;
    case 'window':
      px(ctx, 0, 0, 16, 16, '#3f4258');
      px(ctx, 2, 2, 12, 10, '#2a3548');
      px(ctx, 3, 3, 10, 8, '#66a8cc');
      px(ctx, 4, 4, 3, 3, '#a8e0ff');
      return;
    case 'stairs_up':
      px(ctx, 0, 0, 16, 16, '#262836');
      for (let i = 0; i < 5; i++) px(ctx, 1, 2 + i * 3, 14, 2, i % 2 === 0 ? '#c4c7d6' : '#9ca1b5');
      return;
    case 'stairs_down':
      px(ctx, 0, 0, 16, 16, '#14161f');
      for (let i = 0; i < 5; i++) px(ctx, 1 + i, 2 + i * 3, 14 - i * 2, 2, i < 3 ? '#7f8496' : '#4a4f61');
      return;
    case 'grass':
      px(ctx, 0, 0, 16, 16, '#2d5a34');
      px(ctx, 2, 3, 2, 1, '#3b7343');
      px(ctx, 10, 2, 1, 2, '#42854b');
      return;
    case 'water':
      px(ctx, 0, 0, 16, 16, '#1c4b75');
      px(ctx, 2, 4, 5, 1, '#3c85bd');
      px(ctx, 9, 9, 5, 1, '#3c85bd');
      return;
    case 'path':
      px(ctx, 0, 0, 16, 16, '#7a6850');
      px(ctx, 2, 2, 3, 2, '#8c7a60');
      return;
    case 'carpet':
      px(ctx, 1, 1, 14, 14, '#7d2638');
      px(ctx, 2, 2, 12, 12, '#993046');
      px(ctx, 2, 2, 12, 1, '#d9b15f');
      px(ctx, 2, 13, 12, 1, '#d9b15f');
      return;
    case 'bridge':
      px(ctx, 0, 0, 16, 16, '#6e4728');
      for (let y = 1; y < 16; y += 3) px(ctx, 0, y, 16, 1, '#4a2e18');
      return;
    case 'throne':
      px(ctx, 3, 1, 10, 14, '#6e4b16');
      px(ctx, 4, 2, 8, 7, '#a83244');
      px(ctx, 5, 1, 6, 2, '#ffd74f');
      return;
    case 'altar':
      px(ctx, 2, 4, 12, 9, '#b8bcd1');
      px(ctx, 1, 3, 14, 3, '#e1e4f2');
      px(ctx, 7, 4, 2, 5, '#ffd466');
      return;
    case 'bed':
      px(ctx, 3, 1, 10, 14, '#593622');
      px(ctx, 4, 2, 8, 4, '#e6e1d6');
      px(ctx, 4, 6, 8, 8, '#3f6a99');
      return;
    case 'bed_large':
      px(ctx, 1, 1, 14, 14, '#593622');
      px(ctx, 2, 2, 5, 4, '#e6e1d6');
      px(ctx, 9, 2, 5, 4, '#e6e1d6');
      px(ctx, 2, 6, 12, 8, '#8a3146');
      return;
    case 'table':
      px(ctx, 1, 3, 14, 8, '#7a522e');
      px(ctx, 2, 4, 12, 6, '#96673b');
      return;
    case 'desk':
      px(ctx, 1, 3, 14, 9, '#5e3d22');
      px(ctx, 4, 5, 4, 3, '#e8dcc0');
      return;
    case 'chair':
      px(ctx, 4, 3, 8, 4, '#6e4726');
      px(ctx, 4, 7, 8, 4, '#8c5c33');
      return;
    case 'chest':
      px(ctx, 2, 5, 12, 9, '#7a501c');
      px(ctx, 2, 4, 12, 4, '#a66e28');
      px(ctx, 7, 7, 2, 3, '#ffd466');
      return;
    case 'bookshelf':
      px(ctx, 1, 1, 14, 14, '#4f3420');
      px(ctx, 2, 2, 12, 5, '#2b1b10');
      px(ctx, 2, 8, 12, 5, '#2b1b10');
      px(ctx, 3, 3, 2, 4, '#b84a4a');
      px(ctx, 6, 3, 2, 4, '#4a7bb8');
      px(ctx, 9, 3, 2, 4, '#5ba363');
      return;
    case 'pillar':
      px(ctx, 4, 1, 8, 14, '#80859c');
      px(ctx, 3, 1, 10, 2, '#b9bed1');
      px(ctx, 3, 13, 10, 2, '#5e6275');
      return;
    case 'fountain':
      px(ctx, 1, 3, 14, 11, '#7a8096');
      px(ctx, 2, 4, 12, 9, '#2e7aa8');
      px(ctx, 6, 2, 4, 6, '#b5bacf');
      return;
    case 'statue':
      px(ctx, 4, 11, 8, 4, '#6d7185');
      px(ctx, 6, 2, 4, 9, '#b2b7cc');
      return;
    case 'counter':
      px(ctx, 0, 4, 16, 10, '#6b4d2b');
      px(ctx, 0, 3, 16, 4, '#997240');
      return;
    case 'barrel':
      px(ctx, 3, 2, 10, 12, '#7d4f28');
      px(ctx, 3, 5, 10, 1, '#3b3d4a');
      px(ctx, 3, 10, 10, 1, '#3b3d4a');
      return;
    case 'plant':
      px(ctx, 5, 10, 6, 5, '#8a4c2e');
      px(ctx, 3, 4, 10, 5, '#3b8244');
      px(ctx, 5, 2, 6, 4, '#56b05f');
      return;
    case 'forge':
      px(ctx, 1, 2, 14, 12, '#4a4042');
      px(ctx, 4, 7, 8, 4, '#d9532b');
      px(ctx, 5, 8, 6, 3, '#ffb13b');
      return;
    case 'anvil':
      px(ctx, 3, 10, 10, 4, '#363842');
      px(ctx, 2, 4, 12, 3, '#6e7285');
      return;
    case 'stove':
      px(ctx, 2, 2, 12, 12, '#4a464a');
      px(ctx, 9, 4, 3, 3, '#d9532b');
      return;
    case 'fireplace':
      px(ctx, 1, 1, 14, 14, '#5c5861');
      px(ctx, 5, 8, 6, 5, '#e05a28');
      px(ctx, 6, 9, 4, 4, '#ffbf40');
      return;
    case 'well':
      px(ctx, 2, 4, 12, 10, '#6a7085');
      px(ctx, 4, 6, 8, 6, '#1a3a5a');
      return;
    case 'grave':
      px(ctx, 4, 4, 8, 9, '#7a7d8a');
      px(ctx, 5, 2, 6, 3, '#969aa8');
      return;
    default:
      px(ctx, 0, 0, 16, 16, '#666');
  }
}

export function getTileSprite(tileId: string, fallbackColor?: string): HTMLCanvasElement | HTMLImageElement | null {
  const loaded = loadedImages.get(tileId);
  if (loaded) return loaded;

  // Trigger lazy queued loading ONLY when actually requested for drawing
  ensureLazyLoad(tileId);

  const asset = assetMeta.get(tileId);
  if (asset?.hasImage && !failedIds.has(tileId)) {
    // Still loading: return null so caller draws a fast flat color rectangle instead of creating canvases!
    return null;
  }

  const cached = proceduralCache.get(tileId);
  if (cached) return cached;
  if (tileId in TILE_DEFS) {
    const canvas = document.createElement('canvas');
    canvas.width = 16;
    canvas.height = 16;
    drawSprite(canvas.getContext('2d')!, tileId as TileType);
    proceduralCache.set(tileId, canvas);
    return canvas;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 16;
  canvas.height = 16;
  px(canvas.getContext('2d')!, 0, 0, 16, 16, fallbackColor && fallbackColor !== 'transparent' ? fallbackColor : '#883388');
  proceduralCache.set(tileId, canvas);
  return canvas;
}
