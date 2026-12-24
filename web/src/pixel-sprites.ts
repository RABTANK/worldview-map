import { TILE_DEFS, type TileType } from '../../src/shared/tiles.js';
import type { TileAsset } from '../../src/shared/types.js';

const cache = new Map<string, HTMLCanvasElement>();
const imageCache = new Map<string, { url: string; img: HTMLImageElement; ready: boolean }>();
let onTileImageReady: (() => void) | null = null;

export function setOnTileImageReady(cb: () => void): void {
  onTileImageReady = cb;
}

export function syncTileAssets(assets: TileAsset[]): void {
  const active = new Set<string>();
  for (const asset of assets) {
    active.add(asset.id);
    if (!asset.hasImage || !asset.imageUrl) {
      imageCache.delete(asset.id);
      continue;
    }
    const existing = imageCache.get(asset.id);
    if (existing && existing.url === asset.imageUrl) continue;
    const img = new Image();
    const entry = { url: asset.imageUrl, img, ready: false };
    img.onload = () => {
      entry.ready = true;
      onTileImageReady?.();
    };
    img.src = asset.imageUrl;
    imageCache.set(asset.id, entry);
  }
  for (const key of [...imageCache.keys()]) {
    if (!active.has(key)) imageCache.delete(key);
  }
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
      px(ctx, 3, 4, 1, 1, '#4e465c');
      px(ctx, 11, 12, 1, 1, '#4e465c');
      return;
    case 'wall':
      px(ctx, 0, 0, 16, 16, '#3f4258');
      px(ctx, 0, 0, 16, 4, '#5a5f7a');
      px(ctx, 0, 4, 16, 1, '#262838');
      px(ctx, 0, 9, 16, 1, '#262838');
      px(ctx, 0, 14, 16, 2, '#232534');
      px(ctx, 7, 4, 1, 5, '#262838');
      px(ctx, 3, 9, 1, 5, '#262838');
      px(ctx, 11, 9, 1, 5, '#262838');
      px(ctx, 2, 1, 4, 1, '#6f7596');
      px(ctx, 10, 2, 4, 1, '#6f7596');
      return;
    case 'door':
      px(ctx, 1, 0, 14, 16, '#523418');
      px(ctx, 3, 1, 10, 15, '#8b6220');
      px(ctx, 4, 2, 8, 13, '#a4742a');
      px(ctx, 4, 8, 8, 1, '#75501a');
      px(ctx, 10, 9, 2, 2, '#ffd466');
      return;
    case 'gate':
      px(ctx, 0, 0, 16, 16, '#3d3328');
      px(ctx, 1, 1, 14, 15, '#6e5026');
      px(ctx, 2, 2, 5, 13, '#8f6932');
      px(ctx, 9, 2, 5, 13, '#8f6932');
      px(ctx, 7, 1, 2, 15, '#2d2318');
      px(ctx, 2, 5, 12, 1, '#b89440');
      px(ctx, 2, 11, 12, 1, '#b89440');
      return;
    case 'window':
      px(ctx, 0, 0, 16, 16, '#3f4258');
      px(ctx, 2, 2, 12, 10, '#2a3548');
      px(ctx, 3, 3, 10, 8, '#66a8cc');
      px(ctx, 4, 4, 3, 3, '#a8e0ff');
      px(ctx, 7, 3, 2, 8, '#2a3548');
      px(ctx, 3, 7, 10, 1, '#2a3548');
      px(ctx, 1, 12, 14, 2, '#626885');
      return;
    case 'stairs_up':
      px(ctx, 0, 0, 16, 16, '#262836');
      for (let i = 0; i < 5; i++) {
        px(ctx, 1, 2 + i * 3, 14, 2, i % 2 === 0 ? '#c4c7d6' : '#9ca1b5');
        px(ctx, 1, 4 + i * 3, 14, 1, '#585c70');
      }
      px(ctx, 7, 2, 2, 4, '#f2d48a');
      px(ctx, 6, 3, 4, 1, '#f2d48a');
      return;
    case 'stairs_down':
      px(ctx, 0, 0, 16, 16, '#14161f');
      for (let i = 0; i < 5; i++) {
        px(ctx, 1 + i, 2 + i * 3, 14 - i * 2, 2, i < 3 ? '#7f8496' : '#4a4f61');
      }
      px(ctx, 7, 10, 2, 4, '#7dbaa8');
      px(ctx, 6, 12, 4, 1, '#7dbaa8');
      return;
    case 'grass':
      px(ctx, 0, 0, 16, 16, '#2d5a34');
      px(ctx, 2, 3, 2, 1, '#3b7343');
      px(ctx, 10, 2, 1, 2, '#42854b');
      px(ctx, 11, 3, 1, 1, '#3b7343');
      px(ctx, 4, 10, 1, 2, '#42854b');
      px(ctx, 5, 11, 1, 1, '#3b7343');
      px(ctx, 12, 12, 2, 1, '#254a2b');
      px(ctx, 7, 6, 1, 1, '#4f9957');
      return;
    case 'water':
      px(ctx, 0, 0, 16, 16, '#1c4b75');
      px(ctx, 2, 4, 5, 1, '#3c85bd');
      px(ctx, 9, 9, 5, 1, '#3c85bd');
      px(ctx, 4, 13, 4, 1, '#5ca8e0');
      px(ctx, 11, 2, 3, 1, '#5ca8e0');
      return;
    case 'path':
      px(ctx, 0, 0, 16, 16, '#7a6850');
      px(ctx, 2, 2, 3, 2, '#8c7a60');
      px(ctx, 9, 6, 4, 2, '#8c7a60');
      px(ctx, 3, 11, 3, 2, '#695842');
      px(ctx, 12, 13, 2, 1, '#9c8a70');
      return;
    case 'carpet':
      px(ctx, 1, 1, 14, 14, '#7d2638');
      px(ctx, 2, 2, 12, 12, '#993046');
      px(ctx, 3, 3, 10, 10, '#7d2638');
      px(ctx, 4, 4, 8, 8, '#a63850');
      px(ctx, 2, 2, 12, 1, '#d9b15f');
      px(ctx, 2, 13, 12, 1, '#d9b15f');
      return;
    case 'bridge':
      px(ctx, 0, 0, 16, 16, '#6e4728');
      for (let y = 1; y < 16; y += 3) px(ctx, 0, y, 16, 1, '#4a2e18');
      px(ctx, 0, 0, 16, 2, '#8f5e36');
      px(ctx, 0, 14, 16, 2, '#8f5e36');
      return;
    case 'throne':
      px(ctx, 3, 1, 10, 14, '#6e4b16');
      px(ctx, 4, 2, 8, 7, '#a83244');
      px(ctx, 3, 8, 10, 5, '#c9972c');
      px(ctx, 5, 1, 6, 2, '#ffd74f');
      px(ctx, 7, 0, 2, 2, '#ffe88a');
      return;
    case 'altar':
      px(ctx, 2, 4, 12, 9, '#b8bcd1');
      px(ctx, 1, 3, 14, 3, '#e1e4f2');
      px(ctx, 6, 7, 4, 5, '#7a7e99');
      px(ctx, 7, 4, 2, 5, '#ffd466');
      px(ctx, 6, 5, 4, 1, '#ffd466');
      return;
    case 'bed':
      px(ctx, 3, 1, 10, 14, '#593622');
      px(ctx, 4, 2, 8, 4, '#e6e1d6');
      px(ctx, 4, 6, 8, 8, '#3f6a99');
      px(ctx, 4, 6, 8, 2, '#5a8cc4');
      return;
    case 'bed_large':
      px(ctx, 1, 1, 14, 14, '#593622');
      px(ctx, 2, 2, 5, 4, '#e6e1d6');
      px(ctx, 9, 2, 5, 4, '#e6e1d6');
      px(ctx, 2, 6, 12, 8, '#8a3146');
      px(ctx, 2, 6, 12, 2, '#b04860');
      return;
    case 'table':
      px(ctx, 1, 3, 14, 8, '#7a522e');
      px(ctx, 2, 4, 12, 6, '#96673b');
      px(ctx, 2, 11, 2, 4, '#4f331b');
      px(ctx, 12, 11, 2, 4, '#4f331b');
      return;
    case 'desk':
      px(ctx, 1, 3, 14, 9, '#5e3d22');
      px(ctx, 2, 4, 12, 5, '#7d5330');
      px(ctx, 4, 5, 4, 3, '#e8dcc0');
      px(ctx, 10, 5, 2, 2, '#4ea3c7');
      px(ctx, 2, 12, 2, 3, '#3e2715');
      px(ctx, 12, 12, 2, 3, '#3e2715');
      return;
    case 'chair':
      px(ctx, 4, 3, 8, 4, '#6e4726');
      px(ctx, 4, 7, 8, 4, '#8c5c33');
      px(ctx, 4, 11, 2, 3, '#472c16');
      px(ctx, 10, 11, 2, 3, '#472c16');
      return;
    case 'chest':
      px(ctx, 2, 5, 12, 9, '#7a501c');
      px(ctx, 2, 4, 12, 4, '#a66e28');
      px(ctx, 2, 8, 12, 1, '#3b2810');
      px(ctx, 7, 7, 2, 3, '#ffd466');
      return;
    case 'bookshelf':
      px(ctx, 1, 1, 14, 14, '#4f3420');
      px(ctx, 2, 2, 12, 5, '#2b1b10');
      px(ctx, 2, 8, 12, 5, '#2b1b10');
      const books = ['#b84a4a', '#4a7bb8', '#5ba363', '#d4a64a', '#8f5ab8'];
      books.forEach((c, i) => {
        px(ctx, 3 + i * 2, 3, 2, 4, c);
        px(ctx, 3 + i * 2, 9, 2, 4, books[(i + 2) % books.length]);
      });
      return;
    case 'pillar':
      px(ctx, 4, 1, 8, 14, '#80859c');
      px(ctx, 5, 2, 3, 12, '#a2a7bd');
      px(ctx, 3, 1, 10, 2, '#b9bed1');
      px(ctx, 3, 13, 10, 2, '#5e6275');
      return;
    case 'fountain':
      px(ctx, 1, 3, 14, 11, '#7a8096');
      px(ctx, 2, 4, 12, 9, '#2e7aa8');
      px(ctx, 4, 6, 8, 5, '#4da6db');
      px(ctx, 6, 2, 4, 6, '#b5bacf');
      px(ctx, 7, 1, 2, 3, '#b8eaff');
      return;
    case 'statue':
      px(ctx, 4, 11, 8, 4, '#6d7185');
      px(ctx, 6, 5, 4, 6, '#b2b7cc');
      px(ctx, 6, 2, 4, 3, '#ccd1e6');
      px(ctx, 5, 6, 6, 2, '#9ca1b8');
      return;
    case 'counter':
      px(ctx, 0, 4, 16, 10, '#6b4d2b');
      px(ctx, 0, 3, 16, 4, '#997240');
      px(ctx, 0, 7, 16, 1, '#4a331a');
      return;
    case 'barrel':
      px(ctx, 3, 2, 10, 12, '#7d4f28');
      px(ctx, 4, 1, 8, 2, '#996537');
      px(ctx, 3, 5, 10, 1, '#3b3d4a');
      px(ctx, 3, 10, 10, 1, '#3b3d4a');
      return;
    case 'plant':
      px(ctx, 5, 10, 6, 5, '#8a4c2e');
      px(ctx, 4, 9, 8, 2, '#a35d3b');
      px(ctx, 3, 4, 10, 5, '#3b8244');
      px(ctx, 5, 2, 6, 4, '#56b05f');
      px(ctx, 7, 4, 2, 2, '#76d97e');
      return;
    case 'forge':
      px(ctx, 1, 2, 14, 12, '#4a4042');
      px(ctx, 3, 5, 10, 7, '#261a19');
      px(ctx, 4, 7, 8, 4, '#d9532b');
      px(ctx, 5, 8, 6, 3, '#ffb13b');
      px(ctx, 6, 9, 4, 2, '#ffe875');
      return;
    case 'anvil':
      px(ctx, 3, 10, 10, 4, '#363842');
      px(ctx, 6, 7, 4, 3, '#4f5261');
      px(ctx, 2, 4, 12, 3, '#6e7285');
      px(ctx, 13, 5, 2, 1, '#8c90a6');
      return;
    case 'stove':
      px(ctx, 2, 2, 12, 12, '#4a464a');
      px(ctx, 4, 4, 3, 3, '#211c1e');
      px(ctx, 9, 4, 3, 3, '#d9532b');
      px(ctx, 4, 9, 8, 3, '#2b2426');
      return;
    case 'fireplace':
      px(ctx, 1, 1, 14, 14, '#5c5861');
      px(ctx, 3, 5, 10, 9, '#241816');
      px(ctx, 5, 8, 6, 5, '#e05a28');
      px(ctx, 6, 9, 4, 4, '#ffbf40');
      px(ctx, 7, 10, 2, 2, '#fff08a');
      return;
    case 'well':
      px(ctx, 2, 4, 12, 10, '#6a7085');
      px(ctx, 4, 6, 8, 6, '#1a3a5a');
      px(ctx, 5, 7, 3, 1, '#5ca8e0');
      px(ctx, 2, 1, 2, 5, '#6e4a28');
      px(ctx, 12, 1, 2, 5, '#6e4a28');
      px(ctx, 2, 1, 12, 2, '#8f5e32');
      return;
    case 'grave':
      px(ctx, 4, 4, 8, 9, '#7a7d8a');
      px(ctx, 5, 2, 6, 3, '#969aa8');
      px(ctx, 7, 5, 2, 5, '#4c4f59');
      px(ctx, 6, 6, 4, 1, '#4c4f59');
      px(ctx, 3, 13, 10, 2, '#3d4a3a');
      return;
    default: {
      px(ctx, 0, 0, 16, 16, '#666');
    }
  }
}

export function getTileSprite(tileId: string, fallbackColor?: string): HTMLCanvasElement | HTMLImageElement {
  const custom = imageCache.get(tileId);
  if (custom && custom.ready) return custom.img;
  const cached = cache.get(tileId);
  if (cached) return cached;
  const canvas = document.createElement('canvas');
  canvas.width = 16;
  canvas.height = 16;
  const ctx = canvas.getContext('2d')!;
  if (tileId in TILE_DEFS) {
    drawSprite(ctx, tileId as TileType);
  } else {
    px(ctx, 0, 0, 16, 16, fallbackColor && fallbackColor !== 'transparent' ? fallbackColor : '#883388');
  }
  if (tileId in TILE_DEFS) {
    cache.set(tileId, canvas);
  }
  return canvas;
}
