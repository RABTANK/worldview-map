import type { LayerKey } from './types.js';

/**
 * 34 种 RPG 像素瓦片语义定义（迁移自 old 分支 tile-config.js）。
 * 数据库与 AI 只引用语义 ID，不绑定图集像素坐标。
 */
export const TILE_DEFS = {
  void: { name: '空', color: 'transparent', border: 'transparent', char: ' ', walkable: false, defaultLayer: 'ground' as LayerKey },
  wall: { name: '墙壁', color: '#3a3a4e', border: '#5a5a7e', char: '#', walkable: false, defaultLayer: 'object' as LayerKey },
  floor: { name: '地板', color: '#2a2a3a', border: '#33334a', char: '.', walkable: true, defaultLayer: 'ground' as LayerKey },
  door: { name: '门', color: '#8b6914', border: '#b8860b', char: 'D', walkable: true, defaultLayer: 'object' as LayerKey },
  window: { name: '窗', color: '#4a6a8a', border: '#5a7a9a', char: 'W', walkable: false, defaultLayer: 'object' as LayerKey },
  stairs_up: { name: '上楼', color: '#c0c0c0', border: '#d0d0d0', char: 'U', walkable: true, defaultLayer: 'object' as LayerKey },
  stairs_down: { name: '下楼', color: '#8a8a8a', border: '#9a9a9a', char: 'X', walkable: true, defaultLayer: 'object' as LayerKey },
  grass: { name: '草地', color: '#2a4a2a', border: '#3a5a3a', char: 'G', walkable: true, defaultLayer: 'ground' as LayerKey },
  water: { name: '水域', color: '#1a3a5a', border: '#2a4a6a', char: '~', walkable: false, defaultLayer: 'ground' as LayerKey },
  path: { name: '路径', color: '#4a4a3a', border: '#5a5a4a', char: '-', walkable: true, defaultLayer: 'ground' as LayerKey },
  throne: { name: '王座', color: '#8b6914', border: '#ffd700', char: 'H', walkable: false, defaultLayer: 'object' as LayerKey },
  altar: { name: '祭坛', color: '#d0d0e0', border: '#e0e0f0', char: 'A', walkable: false, defaultLayer: 'object' as LayerKey },
  bed: { name: '床', color: '#5a3a2a', border: '#6a4a3a', char: 'b', walkable: false, defaultLayer: 'object' as LayerKey },
  bed_large: { name: '大床', color: '#6a3a2a', border: '#7a4a3a', char: 'B', walkable: false, defaultLayer: 'object' as LayerKey },
  table: { name: '桌子', color: '#6a4a2a', border: '#7a5a3a', char: 'T', walkable: false, defaultLayer: 'object' as LayerKey },
  desk: { name: '书桌', color: '#5a4a2a', border: '#6a5a3a', char: 'd', walkable: false, defaultLayer: 'object' as LayerKey },
  chair: { name: '椅子', color: '#4a3a2a', border: '#5a4a3a', char: 'c', walkable: true, defaultLayer: 'object' as LayerKey },
  chest: { name: '箱子', color: '#8b6914', border: '#a07914', char: 'C', walkable: false, defaultLayer: 'object' as LayerKey },
  bookshelf: { name: '书架', color: '#4a3a2a', border: '#5a4a3a', char: 'S', walkable: false, defaultLayer: 'object' as LayerKey },
  pillar: { name: '柱子', color: '#5a5a6a', border: '#7a7a8a', char: 'P', walkable: false, defaultLayer: 'object' as LayerKey },
  fountain: { name: '喷泉', color: '#3a6a8a', border: '#4a7a9a', char: 'f', walkable: false, defaultLayer: 'object' as LayerKey },
  statue: { name: '雕像', color: '#8a8a9a', border: '#9a9aaa', char: 's', walkable: false, defaultLayer: 'object' as LayerKey },
  counter: { name: '柜台', color: '#6a5a3a', border: '#7a6a4a', char: 'K', walkable: false, defaultLayer: 'object' as LayerKey },
  barrel: { name: '木桶', color: '#6a4a2a', border: '#7a5a3a', char: 'O', walkable: false, defaultLayer: 'object' as LayerKey },
  plant: { name: '植物', color: '#3a5a2a', border: '#4a6a3a', char: 'p', walkable: false, defaultLayer: 'object' as LayerKey },
  carpet: { name: '地毯', color: '#6a2a2a', border: '#7a3a3a', char: 'R', walkable: true, defaultLayer: 'decal' as LayerKey },
  forge: { name: '熔炉', color: '#5a2a1a', border: '#6a3a2a', char: 'F', walkable: false, defaultLayer: 'object' as LayerKey },
  anvil: { name: '铁砧', color: '#4a4a4a', border: '#5a5a5a', char: 'N', walkable: false, defaultLayer: 'object' as LayerKey },
  stove: { name: '炉灶', color: '#5a3a1a', border: '#6a4a2a', char: 'E', walkable: false, defaultLayer: 'object' as LayerKey },
  fireplace: { name: '壁炉', color: '#5a2a1a', border: '#7a3a2a', char: 'L', walkable: false, defaultLayer: 'object' as LayerKey },
  well: { name: '水井', color: '#3a4a5a', border: '#4a5a6a', char: 'I', walkable: false, defaultLayer: 'object' as LayerKey },
  grave: { name: '墓穴', color: '#3a3a3a', border: '#4a4a4a', char: 'g', walkable: false, defaultLayer: 'object' as LayerKey },
  bridge: { name: '桥', color: '#6a4a2a', border: '#7a5a3a', char: '=', walkable: true, defaultLayer: 'decal' as LayerKey },
  gate: { name: '大门', color: '#5a4a3a', border: '#8b6914', char: 'M', walkable: true, defaultLayer: 'object' as LayerKey },
} as const;

export type TileType = keyof typeof TILE_DEFS;

export const TILE_TYPES = Object.keys(TILE_DEFS) as TileType[];

export const TILE_ALIASES: Record<string, TileType> = {
  floor_wood: 'floor',
  floor_stone: 'floor',
  rug: 'carpet',
  stairs: 'stairs_up',
  furniture: 'table',
  lamp: 'fireplace',
};

export function normalizeTileType(value: string): TileType | null {
  const key = value.trim().toLowerCase();
  if (key in TILE_DEFS) return key as TileType;
  if (key in TILE_ALIASES) return TILE_ALIASES[key];
  return null;
}

export function isTileType(value: string): value is TileType {
  return normalizeTileType(value) !== null;
}

export function isWalkableTile(value: string | undefined): boolean {
  if (!value) return false;
  const tile = normalizeTileType(value);
  return tile ? TILE_DEFS[tile].walkable : false;
}

export const CHAR_TO_TILE: Record<string, TileType> = Object.fromEntries(
  TILE_TYPES.map((type) => [TILE_DEFS[type].char, type]),
);

export function tileKey(x: number, y: number): string {
  return `${x},${y}`;
}

export function parseTileKey(key: string): { x: number; y: number } | null {
  const parts = key.split(',');
  if (parts.length !== 2) return null;
  const x = Number(parts[0]);
  const y = Number(parts[1]);
  if (!Number.isInteger(x) || !Number.isInteger(y)) return null;
  return { x, y };
}
