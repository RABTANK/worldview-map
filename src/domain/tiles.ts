import { eq } from 'drizzle-orm';
import { customTiles } from '../db/schema.js';
import { BUILTIN_TILE_GROUPS, TILE_DEFS, TILE_TYPES, type TileType } from '../shared/tiles.js';
import { LAYER_KEYS, type LayerKey, type TileAsset, type TileGroupSummary } from '../shared/types.js';
import type { DB } from './auth.js';
import { AppError } from './errors.js';
import { normalizeName, normalizeTags, nowIso } from './validate.js';

const MAX_IMAGE_BYTES = 512 * 1024; // 512 KB per pixel tile image
const ALLOWED_MIMES = new Set(['image/png', 'image/webp', 'image/gif', 'image/jpeg']);

function assertTileId(raw: string): string {
  const id = raw.trim().toLowerCase();
  if (!/^[a-z0-9_-]{1,64}$/.test(id)) {
    throw new AppError(400, 'VALIDATION', '砖块 ID 只能包含小写字母、数字、下划线和短横线（1–64 位）');
  }
  return id;
}

function assertLayer(raw: string | undefined, fallback: LayerKey = 'object'): LayerKey {
  if (!raw) return fallback;
  if (!(LAYER_KEYS as readonly string[]).includes(raw)) {
    throw new AppError(400, 'VALIDATION', `无效图层: ${raw}`);
  }
  return raw as LayerKey;
}

function assertGroup(raw: string | undefined, fallback: string): string {
  if (!raw) return fallback;
  const g = raw.trim();
  if (g.length < 1 || g.length > 32) {
    throw new AppError(400, 'VALIDATION', '分组名长度需在 1–32 个字符之间');
  }
  return g;
}

function assertColor(raw: string | undefined, fallback: string): string {
  if (!raw) return fallback;
  const c = raw.trim();
  if (c === 'transparent' || /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(c)) return c;
  throw new AppError(400, 'VALIDATION', `无效颜色: ${raw}`);
}

function parseImageInput(
  imageBase64?: string | null,
  imageMime?: string | null,
): { mime: string | null; base64: string | null } {
  if (imageBase64 == null || imageBase64 === '') return { mime: null, base64: null };
  let raw = imageBase64.trim();
  let mime = imageMime?.trim().toLowerCase() || '';
  const dataUri = /^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/s.exec(raw);
  if (dataUri) {
    mime = dataUri[1].toLowerCase();
    raw = dataUri[2].replace(/\s+/g, '');
  } else {
    raw = raw.replace(/\s+/g, '');
    if (!mime) mime = 'image/png';
  }
  if (!ALLOWED_MIMES.has(mime)) {
    throw new AppError(400, 'VALIDATION', `不支持的图片格式: ${mime}（支持 png/webp/gif/jpeg）`);
  }
  const buf = Buffer.from(raw, 'base64');
  if (!buf.length) throw new AppError(400, 'VALIDATION', '图片内容为空');
  if (buf.length > MAX_IMAGE_BYTES) {
    throw new AppError(400, 'VALIDATION', `单张砖块图片不能超过 ${Math.round(MAX_IMAGE_BYTES / 1024)} KB`);
  }
  return { mime, base64: buf.toString('base64') };
}

function parseTags(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export class TileService {
  constructor(private db: DB) {}

  private builtinAsset(id: TileType): TileAsset {
    const def = TILE_DEFS[id];
    return {
      id,
      name: def.name,
      group: BUILTIN_TILE_GROUPS[def.group] ?? def.group,
      description: def.description,
      tags: [...def.tags],
      walkable: def.walkable,
      defaultLayer: def.defaultLayer,
      color: def.color,
      hasImage: false,
      imageUrl: null,
      builtin: true,
      overridden: false,
      updatedAt: null,
    };
  }

  private mergeRow(row: typeof customTiles.$inferSelect): TileAsset {
    const builtin = row.id in TILE_DEFS;
    const hasImage = Boolean(row.imageBase64 && row.imageMime);
    return {
      id: row.id,
      name: row.name,
      group: row.groupName,
      description: row.description,
      tags: parseTags(row.tags),
      walkable: row.walkable === 1,
      defaultLayer: row.defaultLayer as LayerKey,
      color: row.color,
      hasImage,
      imageUrl: hasImage ? `./api/tiles/${encodeURIComponent(row.id)}/image?v=${encodeURIComponent(row.updatedAt)}` : null,
      builtin,
      overridden: builtin,
      updatedAt: row.updatedAt,
    };
  }

  list(filter?: { group?: string; tag?: string; q?: string }): TileAsset[] {
    const map = new Map<string, TileAsset>();
    for (const id of TILE_TYPES) {
      map.set(id, this.builtinAsset(id));
    }
    const rows = this.db.select().from(customTiles).all();
    for (const row of rows) {
      map.set(row.id, this.mergeRow(row));
    }
    let items = [...map.values()];
    if (filter?.group) {
      const g = filter.group.trim().toLowerCase();
      items = items.filter((t) => t.group.toLowerCase() === g);
    }
    if (filter?.tag) {
      const tag = filter.tag.trim().toLowerCase();
      items = items.filter((t) => t.tags.some((x) => x.toLowerCase() === tag));
    }
    if (filter?.q) {
      const q = filter.q.trim().toLowerCase();
      items = items.filter(
        (t) =>
          t.id.toLowerCase().includes(q) ||
          t.name.toLowerCase().includes(q) ||
          t.group.toLowerCase().includes(q) ||
          t.description.toLowerCase().includes(q) ||
          t.tags.some((x) => x.toLowerCase().includes(q)),
      );
    }
    return items;
  }

  groups(): TileGroupSummary[] {
    const counts = new Map<string, number>();
    for (const t of this.list()) {
      counts.set(t.group, (counts.get(t.group) ?? 0) + 1);
    }
    return [...counts.entries()].map(([group, count]) => ({ group, count }));
  }

  get(id: string): TileAsset {
    const clean = assertTileId(id);
    const row = this.db.select().from(customTiles).where(eq(customTiles.id, clean)).get();
    if (row) return this.mergeRow(row);
    if (clean in TILE_DEFS) return this.builtinAsset(clean as TileType);
    throw new AppError(404, 'NOT_FOUND', `找不到砖块: ${clean}`);
  }

  getImage(id: string): { mime: string; buffer: Buffer } {
    const clean = assertTileId(id);
    const row = this.db.select().from(customTiles).where(eq(customTiles.id, clean)).get();
    if (!row || !row.imageBase64 || !row.imageMime) {
      throw new AppError(404, 'NOT_FOUND', `砖块 ${clean} 没有自定义图片`);
    }
    return { mime: row.imageMime, buffer: Buffer.from(row.imageBase64, 'base64') };
  }

  upsert(input: {
    id: string;
    name?: string;
    group?: string;
    description?: string;
    tags?: string[];
    walkable?: boolean;
    defaultLayer?: string;
    color?: string;
    imageBase64?: string | null;
    imageMime?: string | null;
  }): TileAsset {
    const id = assertTileId(input.id);
    const existing = this.db.select().from(customTiles).where(eq(customTiles.id, id)).get();
    const base = id in TILE_DEFS ? this.builtinAsset(id as TileType) : null;
    const now = nowIso();

    const name = normalizeName(input.name ?? existing?.name ?? base?.name ?? id);
    const groupName = assertGroup(input.group, existing?.groupName ?? base?.group ?? '自定义');
    const description = (input.description ?? existing?.description ?? base?.description ?? '').slice(0, 500);
    const tags = input.tags !== undefined ? normalizeTags(input.tags) : existing ? parseTags(existing.tags) : (base?.tags ?? []);
    const walkable = input.walkable !== undefined ? input.walkable : existing ? existing.walkable === 1 : (base?.walkable ?? true);
    const defaultLayer = assertLayer(input.defaultLayer, (existing?.defaultLayer as LayerKey | undefined) ?? base?.defaultLayer ?? 'object');
    const color = assertColor(input.color, existing?.color ?? base?.color ?? '#888888');

    let imageMime = existing?.imageMime ?? null;
    let imageBase64 = existing?.imageBase64 ?? null;
    if (input.imageBase64 !== undefined) {
      const parsed = parseImageInput(input.imageBase64, input.imageMime);
      imageMime = parsed.mime;
      imageBase64 = parsed.base64;
    }

    if (existing) {
      this.db
        .update(customTiles)
        .set({
          name,
          groupName,
          description,
          tags: JSON.stringify(tags),
          walkable: walkable ? 1 : 0,
          defaultLayer,
          color,
          imageMime,
          imageBase64,
          updatedAt: now,
        })
        .where(eq(customTiles.id, id))
        .run();
    } else {
      this.db
        .insert(customTiles)
        .values({
          id,
          name,
          groupName,
          description,
          tags: JSON.stringify(tags),
          walkable: walkable ? 1 : 0,
          defaultLayer,
          color,
          imageMime,
          imageBase64,
          createdAt: now,
          updatedAt: now,
        })
        .run();
    }
    return this.get(id);
  }

  delete(id: string, confirm: boolean): { deleted: string; revertedToBuiltin: boolean } {
    if (!confirm) throw new AppError(400, 'CONFIRMATION_REQUIRED', '删除砖块需要 confirm=true');
    const clean = assertTileId(id);
    const existing = this.db.select().from(customTiles).where(eq(customTiles.id, clean)).get();
    if (!existing) throw new AppError(404, 'NOT_FOUND', `砖块 ${clean} 没有自定义记录`);
    this.db.delete(customTiles).where(eq(customTiles.id, clean)).run();
    return { deleted: clean, revertedToBuiltin: clean in TILE_DEFS };
  }

  isKnownTile(tileId: string): boolean {
    const key = tileId.trim().toLowerCase();
    if (key in TILE_DEFS) return true;
    return Boolean(this.db.select().from(customTiles).where(eq(customTiles.id, key)).get());
  }
}
