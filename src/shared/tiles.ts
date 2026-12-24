import type { LayerKey } from './types.js';

export const BUILTIN_TILE_GROUPS: Record<string, string> = {
  terrain: '地形基础',
  structure: '建筑结构',
  furniture: '室内家具',
  facility: '功能交互',
};

/**
 * 34 种内置 RPG 像素瓦片语义定义（迁移自 old 分支 tile-config.js）。
 * 数据库与 AI 只引用语义 ID，不绑定图集像素坐标。
 */
export const TILE_DEFS = {
  void: { name: '空', group: 'terrain', description: '透明占位/擦除', tags: ['基础'], color: 'transparent', border: 'transparent', char: ' ', walkable: false, defaultLayer: 'ground' as LayerKey },
  floor: { name: '地板', group: 'terrain', description: '室内石木地板', tags: ['室内', '地面'], color: '#2a2a3a', border: '#33334a', char: '.', walkable: true, defaultLayer: 'ground' as LayerKey },
  grass: { name: '草地', group: 'terrain', description: '室外草地', tags: ['室外', '自然'], color: '#2a4a2a', border: '#3a5a3a', char: 'G', walkable: true, defaultLayer: 'ground' as LayerKey },
  water: { name: '水域', group: 'terrain', description: '河流/湖泊/水渠', tags: ['室外', '自然', '不可通行'], color: '#1a3a5a', border: '#2a4a6a', char: '~', walkable: false, defaultLayer: 'ground' as LayerKey },
  path: { name: '路径', group: 'terrain', description: '街道/土路/石板路', tags: ['道路', '室外'], color: '#4a4a3a', border: '#5a5a4a', char: '-', walkable: true, defaultLayer: 'ground' as LayerKey },
  bridge: { name: '桥', group: 'terrain', description: '跨越水域的木桥', tags: ['道路', '水域'], color: '#6a4a2a', border: '#7a5a3a', char: '=', walkable: true, defaultLayer: 'decal' as LayerKey },
  carpet: { name: '地毯', group: 'terrain', description: '室内红毯装饰', tags: ['室内', '装饰'], color: '#6a2a2a', border: '#7a3a3a', char: 'R', walkable: true, defaultLayer: 'decal' as LayerKey },

  wall: { name: '墙壁', group: 'structure', description: '石砖墙体', tags: ['墙', '阻挡'], color: '#3a3a4e', border: '#5a5a7e', char: '#', walkable: false, defaultLayer: 'object' as LayerKey },
  door: { name: '门', group: 'structure', description: '木门（常用于绑定 portal）', tags: ['门', '入口'], color: '#8b6914', border: '#b8860b', char: 'D', walkable: true, defaultLayer: 'object' as LayerKey },
  gate: { name: '大门', group: 'structure', description: '城门/学院双开门', tags: ['门', '城门'], color: '#5a4a3a', border: '#8b6914', char: 'M', walkable: true, defaultLayer: 'object' as LayerKey },
  window: { name: '窗', group: 'structure', description: '嵌入墙体的窗户', tags: ['墙', '采光'], color: '#4a6a8a', border: '#5a7a9a', char: 'W', walkable: false, defaultLayer: 'object' as LayerKey },
  stairs_up: { name: '上楼', group: 'structure', description: '向上楼梯（可绑 portal）', tags: ['楼梯', '入口'], color: '#c0c0c0', border: '#d0d0d0', char: 'U', walkable: true, defaultLayer: 'object' as LayerKey },
  stairs_down: { name: '下楼', group: 'structure', description: '向下楼梯（可绑 portal）', tags: ['楼梯', '入口'], color: '#8a8a8a', border: '#9a9a9a', char: 'X', walkable: true, defaultLayer: 'object' as LayerKey },
  pillar: { name: '柱子', group: 'structure', description: '拱廊/大厅石柱', tags: ['建筑', '阻挡'], color: '#5a5a6a', border: '#7a7a8a', char: 'P', walkable: false, defaultLayer: 'object' as LayerKey },

  bed: { name: '床', group: 'furniture', description: '单人床', tags: ['卧室', '家具'], color: '#5a3a2a', border: '#6a4a3a', char: 'b', walkable: false, defaultLayer: 'object' as LayerKey },
  bed_large: { name: '大床', group: 'furniture', description: '双人大床', tags: ['卧室', '家具'], color: '#6a3a2a', border: '#7a4a3a', char: 'B', walkable: false, defaultLayer: 'object' as LayerKey },
  table: { name: '桌子', group: 'furniture', description: '木桌/餐桌/课桌', tags: ['家具'], color: '#6a4a2a', border: '#7a5a3a', char: 'T', walkable: false, defaultLayer: 'object' as LayerKey },
  desk: { name: '书桌', group: 'furniture', description: '带卷轴与墨水的书桌/讲台', tags: ['家具', '学习'], color: '#5a4a2a', border: '#6a5a3a', char: 'd', walkable: false, defaultLayer: 'object' as LayerKey },
  chair: { name: '椅子', group: 'furniture', description: '木椅', tags: ['家具', '可通行'], color: '#4a3a2a', border: '#5a4a3a', char: 'c', walkable: true, defaultLayer: 'object' as LayerKey },
  bookshelf: { name: '书架', group: 'furniture', description: '藏书书架', tags: ['家具', '学院'], color: '#4a3a2a', border: '#5a4a3a', char: 'S', walkable: false, defaultLayer: 'object' as LayerKey },
  counter: { name: '柜台', group: 'furniture', description: '商铺/酒馆/交易所柜台', tags: ['商贸', '家具'], color: '#6a5a3a', border: '#7a6a4a', char: 'K', walkable: false, defaultLayer: 'object' as LayerKey },
  barrel: { name: '木桶', group: 'furniture', description: '储物木桶', tags: ['杂物', '商贸'], color: '#6a4a2a', border: '#7a5a3a', char: 'O', walkable: false, defaultLayer: 'object' as LayerKey },
  chest: { name: '箱子', group: 'furniture', description: '宝箱/储物箱', tags: ['杂物', '交互'], color: '#8b6914', border: '#a07914', char: 'C', walkable: false, defaultLayer: 'object' as LayerKey },

  throne: { name: '王座', group: 'facility', description: '金色王座', tags: ['权威', '装饰'], color: '#8b6914', border: '#ffd700', char: 'H', walkable: false, defaultLayer: 'object' as LayerKey },
  altar: { name: '祭坛', group: 'facility', description: '神圣祭坛/阵图讲台', tags: ['神圣', '魔法'], color: '#d0d0e0', border: '#e0e0f0', char: 'A', walkable: false, defaultLayer: 'object' as LayerKey },
  fountain: { name: '喷泉', group: 'facility', description: '广场活水喷泉', tags: ['广场', '水景'], color: '#3a6a8a', border: '#4a7a9a', char: 'f', walkable: false, defaultLayer: 'object' as LayerKey },
  statue: { name: '雕像', group: 'facility', description: '守护神/人物石像', tags: ['广场', '装饰'], color: '#8a8a9a', border: '#9a9aaa', char: 's', walkable: false, defaultLayer: 'object' as LayerKey },
  forge: { name: '熔炉', group: 'facility', description: '铁匠熔炉', tags: ['铁器', '火源'], color: '#5a2a1a', border: '#6a3a2a', char: 'F', walkable: false, defaultLayer: 'object' as LayerKey },
  anvil: { name: '铁砧', group: 'facility', description: '打铁砧台', tags: ['铁器'], color: '#4a4a4a', border: '#5a5a5a', char: 'N', walkable: false, defaultLayer: 'object' as LayerKey },
  stove: { name: '炉灶', group: 'facility', description: '厨房炉灶', tags: ['厨房', '火源'], color: '#5a3a1a', border: '#6a4a2a', char: 'E', walkable: false, defaultLayer: 'object' as LayerKey },
  fireplace: { name: '壁炉', group: 'facility', description: '室内暖炉/照明', tags: ['室内', '火源'], color: '#5a2a1a', border: '#7a3a2a', char: 'L', walkable: false, defaultLayer: 'object' as LayerKey },
  well: { name: '水井', group: 'facility', description: '取水水井', tags: ['室外', '水景'], color: '#3a4a5a', border: '#4a5a6a', char: 'I', walkable: false, defaultLayer: 'object' as LayerKey },
  grave: { name: '墓穴', group: 'facility', description: '石碑墓穴', tags: ['室外', '墓园'], color: '#3a3a3a', border: '#4a4a4a', char: 'g', walkable: false, defaultLayer: 'object' as LayerKey },
  plant: { name: '植物', group: 'facility', description: '盆栽/灌木绿植', tags: ['自然', '装饰'], color: '#3a5a2a', border: '#4a6a3a', char: 'p', walkable: false, defaultLayer: 'object' as LayerKey },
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

export function normalizeTileType(value: string): string | null {
  const key = value.trim().toLowerCase();
  if (!key) return null;
  if (key in TILE_DEFS) return key;
  if (key in TILE_ALIASES) return TILE_ALIASES[key];
  if (/^[a-z0-9_-]{1,64}$/.test(key)) return key;
  return null;
}

export function isBuiltinTileType(value: string): value is TileType {
  const key = value.trim().toLowerCase();
  return key in TILE_DEFS || key in TILE_ALIASES;
}

export function isTileType(value: string): boolean {
  return normalizeTileType(value) !== null;
}

export function isWalkableTile(value: string | undefined): boolean {
  if (!value) return false;
  const key = value.trim().toLowerCase();
  if (key in TILE_DEFS) return TILE_DEFS[key as TileType].walkable;
  if (key in TILE_ALIASES) return TILE_DEFS[TILE_ALIASES[key]].walkable;
  return true;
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
