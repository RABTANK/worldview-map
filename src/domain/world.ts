import { eq, asc, desc } from 'drizzle-orm';
import type Database from 'better-sqlite3';
import { auditLogs, mapLayers, maps, overworldEdges, overworldNodes, portals, snapshots } from '../db/schema.js';
import { hasScope, type DB } from './auth.js';
import { AppError } from './errors.js';
import { newId, normalizeName, normalizeTags, nowIso } from './validate.js';
import {
  isTileType,
  isWalkableTile,
  normalizeTileType,
  parseTileKey,
  tileKey,
} from '../shared/tiles.js';
import {
  EDGE_KINDS,
  LAYER_KEYS,
  NODE_KINDS,
  PORTAL_KINDS,
  type Actor,
  type AuditLog,
  type EdgeKind,
  type LayerKey,
  type LayerMap,
  type MapKind,
  type MapMeta,
  type MapScene,
  type MapTreeNode,
  type NodeKind,
  type OverworldEdge,
  type OverworldNode,
  type OverworldView,
  type PaintOp,
  type Point,
  type Portal,
  type PortalKind,
  type SnapshotMeta,
  type ValidationIssue,
  type ValidationReport,
} from '../shared/types.js';

export type WorldOptions = {
  snapshotLimit?: number;
};

type SnapshotPayload = {
  version: 4;
  maps: (typeof maps.$inferSelect)[];
  overworldNodes: (typeof overworldNodes.$inferSelect)[];
  overworldEdges: (typeof overworldEdges.$inferSelect)[];
  mapLayers: (typeof mapLayers.$inferSelect)[];
  portals: (typeof portals.$inferSelect)[];
};

function parseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

const MAX_MAP_DIM = 16384;
const MAX_MATERIALIZED_BASE_CELLS = 65536; // <= 256x256
const MAX_SINGLE_OP_CELLS = 262144; // guard single fill_rect/clear_rect against OOM

function toMapMeta(row: typeof maps.$inferSelect): MapMeta {
  return {
    id: row.id,
    kind: row.kind as MapKind,
    name: row.name,
    description: row.description,
    tags: parseJson<string[]>(row.tags, []),
    parentMapId: row.parentMapId,
    width: row.width,
    height: row.height,
    tileSize: row.tileSize,
    tilesetId: row.tilesetId,
    ambient: row.ambient,
    baseTile: row.baseTile ?? null,
    revision: row.revision,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toNode(row: typeof overworldNodes.$inferSelect): OverworldNode {
  return {
    id: row.id,
    mapId: row.mapId,
    name: row.name,
    kind: row.kind as NodeKind,
    x: row.x,
    y: row.y,
    icon: row.icon,
    color: row.color,
    size: row.size,
    description: row.description,
    tags: parseJson<string[]>(row.tags, []),
    targetMapId: row.targetMapId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toEdge(row: typeof overworldEdges.$inferSelect): OverworldEdge {
  return {
    id: row.id,
    mapId: row.mapId,
    fromNodeId: row.fromNodeId,
    toNodeId: row.toNodeId,
    name: row.name,
    kind: row.kind as EdgeKind,
    waypoints: parseJson<Point[]>(row.waypoints, []),
    bidirectional: row.bidirectional === 1,
    color: row.color,
    description: row.description,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toPortal(row: typeof portals.$inferSelect): Portal {
  return {
    id: row.id,
    sourceMapId: row.sourceMapId,
    x: row.x,
    y: row.y,
    width: row.width,
    height: row.height,
    kind: row.kind as PortalKind,
    label: row.label,
    targetMapId: row.targetMapId,
    targetX: row.targetX,
    targetY: row.targetY,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toSnapshotMeta(row: typeof snapshots.$inferSelect): SnapshotMeta {
  return {
    id: row.id,
    label: row.label,
    reason: row.reason,
    actorKeyId: row.actorKeyId,
    createdAt: row.createdAt,
  };
}

function emptyLayers(): LayerMap {
  return { ground: {}, decal: {}, object: {}, overhead: {} };
}

function assertLayer(layer: string): LayerKey {
  if (!(LAYER_KEYS as readonly string[]).includes(layer)) {
    throw new AppError(400, 'VALIDATION', `无效图层: ${layer}`);
  }
  return layer as LayerKey;
}

function assertMapId(id: string): string {
  const clean = id.trim();
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(clean)) {
    throw new AppError(400, 'VALIDATION', 'ID 只能包含字母、数字、下划线和短横线（1–80 位）');
  }
  return clean;
}

function assertColor(color: string | null | undefined, fallback: string): string {
  if (!color) return fallback;
  const c = color.trim();
  if (!/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(c)) {
    throw new AppError(400, 'VALIDATION', `无效颜色: ${color}`);
  }
  return c;
}

function clampCoord(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(val)));
}

export class WorldService {
  private snapshotLimit: number;

  constructor(
    private db: DB,
    private sqlite: Database.Database,
    options: WorldOptions = {},
  ) {
    this.snapshotLimit = options.snapshotLimit ?? 30;
  }

  private log(
    actor: Actor,
    action: string,
    entityType: string,
    entityId: string | null,
    detail: Record<string, unknown> = {},
    snapshotId: string | null = null,
  ): void {
    this.db
      .insert(auditLogs)
      .values({
        id: newId(),
        actorKeyId: actor.keyId,
        actorName: actor.name,
        action,
        entityType,
        entityId,
        detail: JSON.stringify(detail),
        snapshotId,
        createdAt: nowIso(),
      })
      .run();
  }

  private bumpRevision(mapId: string): void {
    const row = this.db.select().from(maps).where(eq(maps.id, mapId)).get();
    if (!row) return;
    this.db
      .update(maps)
      .set({ revision: row.revision + 1, updatedAt: nowIso() })
      .where(eq(maps.id, mapId))
      .run();
  }

  private readLayers(mapId: string): LayerMap {
    const result = emptyLayers();
    const rows = this.db.select().from(mapLayers).where(eq(mapLayers.mapId, mapId)).all();
    for (const row of rows) {
      if ((LAYER_KEYS as readonly string[]).includes(row.layerKey)) {
        result[row.layerKey as LayerKey] = parseJson<Record<string, string>>(row.data, {});
      }
    }
    return result;
  }

  private writeLayer(mapId: string, layerKey: LayerKey, data: Record<string, string>): void {
    const existing = this.db.select().from(mapLayers).where(eq(mapLayers.mapId, mapId)).all();
    const match = existing.find((r) => r.layerKey === layerKey);
    const now = nowIso();
    const encoded = JSON.stringify(data);
    if (match) {
      this.db.update(mapLayers).set({ data: encoded, updatedAt: now }).where(eq(mapLayers.id, match.id)).run();
    } else {
      this.db
        .insert(mapLayers)
        .values({
          id: newId(),
          mapId,
          layerKey,
          data: encoded,
          updatedAt: now,
        })
        .run();
    }
  }

  private getMapRow(id: string): typeof maps.$inferSelect {
    const row = this.db.select().from(maps).where(eq(maps.id, id)).get();
    if (!row) throw new AppError(404, 'NOT_FOUND', `找不到地图: ${id}`);
    return row;
  }

  private ensureOverworld(mapId?: string): typeof maps.$inferSelect {
    if (mapId) {
      const row = this.getMapRow(mapId);
      if (row.kind !== 'overworld') throw new AppError(400, 'VALIDATION', `地图 ${mapId} 不是 overworld`);
      return row;
    }
    const row = this.db.select().from(maps).where(eq(maps.kind, 'overworld')).orderBy(asc(maps.createdAt)).get();
    if (!row) throw new AppError(404, 'NOT_FOUND', '尚未创建顶层点线图 (overworld)');
    return row;
  }

  // ---- Overworld ----

  getOverworld(mapId?: string): OverworldView {
    const row = this.ensureOverworld(mapId);
    const nodes = this.db.select().from(overworldNodes).where(eq(overworldNodes.mapId, row.id)).all().map(toNode);
    const edges = this.db.select().from(overworldEdges).where(eq(overworldEdges.mapId, row.id)).all().map(toEdge);
    return { map: toMapMeta(row), nodes, edges };
  }

  createOverworld(
    input: { id?: string; name: string; description?: string; width?: number; height?: number },
    actor: Actor,
  ): MapMeta {
    const id = input.id ? assertMapId(input.id) : 'world_root';
    const existing = this.db.select().from(maps).where(eq(maps.id, id)).get();
    if (existing) throw new AppError(409, 'CONFLICT', `地图 ID 已存在: ${id}`);
    const now = nowIso();
    const row = {
      id,
      kind: 'overworld',
      name: normalizeName(input.name),
      description: (input.description ?? '').slice(0, 4000),
      tags: '[]',
      parentMapId: null,
      width: clampCoord(input.width ?? 1000, 200, MAX_MAP_DIM),
      height: clampCoord(input.height ?? 700, 200, MAX_MAP_DIM),
      tileSize: 16,
      tilesetId: 'overworld',
      ambient: 'day',
      baseTile: null,
      revision: 1,
      createdAt: now,
      updatedAt: now,
    };
    this.db.insert(maps).values(row).run();
    this.log(actor, 'create', 'map', id, { kind: 'overworld', name: row.name });
    return toMapMeta(row);
  }

  upsertNode(
    input: {
      id?: string;
      mapId?: string;
      name: string;
      kind?: string;
      x: number;
      y: number;
      icon?: string;
      color?: string;
      size?: number;
      description?: string;
      tags?: string[];
      targetMapId?: string | null;
    },
    actor: Actor,
  ): OverworldNode {
    const ow = this.ensureOverworld(input.mapId);
    const kind = (input.kind ?? 'city') as NodeKind;
    if (!(NODE_KINDS as readonly string[]).includes(kind)) {
      throw new AppError(400, 'VALIDATION', `无效节点类型: ${kind}`);
    }
    if (input.targetMapId) this.getMapRow(input.targetMapId);
    const now = nowIso();
    const id = input.id ? assertMapId(input.id) : newId();
    const existing = this.db.select().from(overworldNodes).where(eq(overworldNodes.id, id)).get();
    const values = {
      id,
      mapId: ow.id,
      name: normalizeName(input.name),
      kind,
      x: Number(input.x),
      y: Number(input.y),
      icon: (input.icon ?? '●').slice(0, 8),
      color: assertColor(input.color, '#e0b15a'),
      size: clampCoord(input.size ?? 12, 4, 40),
      description: (input.description ?? '').slice(0, 4000),
      tags: JSON.stringify(normalizeTags(input.tags)),
      targetMapId: input.targetMapId ?? null,
      updatedAt: now,
    };
    if (existing) {
      this.db.update(overworldNodes).set(values).where(eq(overworldNodes.id, id)).run();
      this.log(actor, 'update', 'overworld_node', id, { name: values.name });
    } else {
      this.db.insert(overworldNodes).values({ ...values, createdAt: now }).run();
      this.log(actor, 'create', 'overworld_node', id, { name: values.name });
    }
    this.bumpRevision(ow.id);
    return toNode(this.db.select().from(overworldNodes).where(eq(overworldNodes.id, id)).get()!);
  }

  deleteNode(id: string, confirm: boolean, actor: Actor): { deleted: string } {
    if (!confirm) throw new AppError(400, 'CONFIRMATION_REQUIRED', '删除节点需要 confirm=true');
    const existing = this.db.select().from(overworldNodes).where(eq(overworldNodes.id, id)).get();
    if (!existing) throw new AppError(404, 'NOT_FOUND', `找不到节点: ${id}`);
    this.db.delete(overworldNodes).where(eq(overworldNodes.id, id)).run();
    this.bumpRevision(existing.mapId);
    this.log(actor, 'delete', 'overworld_node', id, { name: existing.name });
    return { deleted: id };
  }

  upsertEdge(
    input: {
      id?: string;
      mapId?: string;
      fromNodeId: string;
      toNodeId: string;
      name?: string;
      kind?: string;
      waypoints?: Point[];
      bidirectional?: boolean;
      color?: string | null;
      description?: string;
    },
    actor: Actor,
  ): OverworldEdge {
    const ow = this.ensureOverworld(input.mapId);
    const kind = (input.kind ?? 'road') as EdgeKind;
    if (!(EDGE_KINDS as readonly string[]).includes(kind)) {
      throw new AppError(400, 'VALIDATION', `无效连线类型: ${kind}`);
    }
    const from = this.db.select().from(overworldNodes).where(eq(overworldNodes.id, input.fromNodeId)).get();
    const to = this.db.select().from(overworldNodes).where(eq(overworldNodes.id, input.toNodeId)).get();
    if (!from || !to) throw new AppError(404, 'NOT_FOUND', '起点或终点节点不存在');
    const id = input.id ? assertMapId(input.id) : newId();
    const now = nowIso();
    const existing = this.db.select().from(overworldEdges).where(eq(overworldEdges.id, id)).get();
    const values = {
      id,
      mapId: ow.id,
      fromNodeId: input.fromNodeId,
      toNodeId: input.toNodeId,
      name: (input.name ?? '').slice(0, 80),
      kind,
      waypoints: JSON.stringify(input.waypoints ?? []),
      bidirectional: input.bidirectional === false ? 0 : 1,
      color: input.color ? assertColor(input.color, '#d8b46a') : null,
      description: (input.description ?? '').slice(0, 4000),
      updatedAt: now,
    };
    if (existing) {
      this.db.update(overworldEdges).set(values).where(eq(overworldEdges.id, id)).run();
      this.log(actor, 'update', 'overworld_edge', id, { name: values.name });
    } else {
      this.db.insert(overworldEdges).values({ ...values, createdAt: now }).run();
      this.log(actor, 'create', 'overworld_edge', id, { name: values.name });
    }
    this.bumpRevision(ow.id);
    return toEdge(this.db.select().from(overworldEdges).where(eq(overworldEdges.id, id)).get()!);
  }

  deleteEdge(id: string, confirm: boolean, actor: Actor): { deleted: string } {
    if (!confirm) throw new AppError(400, 'CONFIRMATION_REQUIRED', '删除连线需要 confirm=true');
    const existing = this.db.select().from(overworldEdges).where(eq(overworldEdges.id, id)).get();
    if (!existing) throw new AppError(404, 'NOT_FOUND', `找不到连线: ${id}`);
    this.db.delete(overworldEdges).where(eq(overworldEdges.id, id)).run();
    this.bumpRevision(existing.mapId);
    this.log(actor, 'delete', 'overworld_edge', id, { name: existing.name });
    return { deleted: id };
  }

  // ---- Tilemap Scenes ----

  listMaps(): MapMeta[] {
    return this.db.select().from(maps).orderBy(asc(maps.kind), asc(maps.name)).all().map(toMapMeta);
  }

  getTree(): MapTreeNode[] {
    const allMaps = this.db.select().from(maps).all();
    const allPortals = this.db.select().from(portals).all();
    const portalCount = new Map<string, number>();
    for (const p of allPortals) {
      portalCount.set(p.sourceMapId, (portalCount.get(p.sourceMapId) ?? 0) + 1);
    }
    const byId = new Map<string, MapTreeNode>();
    for (const m of allMaps) {
      byId.set(m.id, {
        id: m.id,
        name: m.name,
        kind: m.kind as MapKind,
        parentMapId: m.parentMapId,
        width: m.width,
        height: m.height,
        portalCount: portalCount.get(m.id) ?? 0,
        children: [],
      });
    }
    const roots: MapTreeNode[] = [];
    for (const node of byId.values()) {
      if (node.parentMapId && byId.has(node.parentMapId) && node.parentMapId !== node.id) {
        byId.get(node.parentMapId)!.children.push(node);
      } else {
        roots.push(node);
      }
    }
    return roots;
  }

  private buildBreadcrumb(mapId: string): { id: string; name: string; kind: MapKind }[] {
    const trail: { id: string; name: string; kind: MapKind }[] = [];
    const seen = new Set<string>();
    let cur: string | null = mapId;
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      const row = this.db.select().from(maps).where(eq(maps.id, cur)).get();
      if (!row) break;
      trail.unshift({ id: row.id, name: row.name, kind: row.kind as MapKind });
      cur = row.parentMapId;
    }
    return trail;
  }

  getScene(mapId: string): MapScene {
    const row = this.getMapRow(mapId);
    if (row.kind !== 'tilemap') {
      throw new AppError(400, 'VALIDATION', `地图 ${mapId} 是 ${row.kind}，请使用 overworld 接口`);
    }
    const layers = this.readLayers(mapId);
    const mapPortals = this.db.select().from(portals).where(eq(portals.sourceMapId, mapId)).all().map(toPortal);
    return {
      map: toMapMeta(row),
      breadcrumb: this.buildBreadcrumb(mapId),
      layers,
      portals: mapPortals,
    };
  }

  createScene(
    input: {
      id?: string;
      name: string;
      description?: string;
      tags?: string[];
      parentMapId?: string | null;
      width?: number;
      height?: number;
      tileSize?: number;
      tilesetId?: string;
      ambient?: string;
      baseTile?: string;
    },
    actor: Actor,
  ): MapMeta {
    const id = input.id ? assertMapId(input.id) : newId();
    if (this.db.select().from(maps).where(eq(maps.id, id)).get()) {
      throw new AppError(409, 'CONFLICT', `地图 ID 已存在: ${id}`);
    }
    if (input.parentMapId) this.getMapRow(input.parentMapId);
    const width = clampCoord(input.width ?? 24, 4, MAX_MAP_DIM);
    const height = clampCoord(input.height ?? 18, 4, MAX_MAP_DIM);
    const base = input.baseTile ? normalizeTileType(input.baseTile) : null;
    if (input.baseTile && !base) throw new AppError(400, 'VALIDATION', `未知瓦片类型: ${input.baseTile}`);
    const now = nowIso();
    const row = {
      id,
      kind: 'tilemap',
      name: normalizeName(input.name),
      description: (input.description ?? '').slice(0, 4000),
      tags: JSON.stringify(normalizeTags(input.tags)),
      parentMapId: input.parentMapId ?? null,
      width,
      height,
      tileSize: clampCoord(input.tileSize ?? 16, 8, 64),
      tilesetId: (input.tilesetId ?? 'old-procedural-16').slice(0, 64),
      ambient: (input.ambient ?? 'day').slice(0, 32),
      baseTile: base,
      revision: 1,
      createdAt: now,
      updatedAt: now,
    };
    this.db.insert(maps).values(row).run();
    if (base && width * height <= MAX_MATERIALIZED_BASE_CELLS) {
      const ground: Record<string, string> = {};
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          ground[tileKey(x, y)] = base;
        }
      }
      this.writeLayer(id, 'ground', ground);
    }
    this.log(actor, 'create', 'map', id, { kind: 'tilemap', name: row.name, width, height });
    return toMapMeta(row);
  }

  updateScene(
    mapId: string,
    input: {
      name?: string;
      description?: string;
      tags?: string[];
      parentMapId?: string | null;
      ambient?: string;
      tilesetId?: string;
    },
    actor: Actor,
  ): MapMeta {
    const row = this.getMapRow(mapId);
    if (input.parentMapId) {
      if (input.parentMapId === mapId) throw new AppError(400, 'VALIDATION', 'parentMapId 不能指向自己');
      this.getMapRow(input.parentMapId);
    }
    this.db
      .update(maps)
      .set({
        name: input.name !== undefined ? normalizeName(input.name) : row.name,
        description: input.description !== undefined ? input.description.slice(0, 4000) : row.description,
        tags: input.tags !== undefined ? JSON.stringify(normalizeTags(input.tags)) : row.tags,
        parentMapId: input.parentMapId !== undefined ? input.parentMapId : row.parentMapId,
        ambient: input.ambient !== undefined ? input.ambient.slice(0, 32) : row.ambient,
        tilesetId: input.tilesetId !== undefined ? input.tilesetId.slice(0, 64) : row.tilesetId,
        revision: row.revision + 1,
        updatedAt: nowIso(),
      })
      .where(eq(maps.id, mapId))
      .run();
    this.log(actor, 'update', 'map', mapId, { fields: Object.keys(input) });
    return toMapMeta(this.getMapRow(mapId));
  }

  deleteScene(mapId: string, confirm: boolean, actor: Actor): { deleted: string; snapshotId: string } {
    if (!confirm) throw new AppError(400, 'CONFIRMATION_REQUIRED', '删除地图需要 confirm=true');
    const row = this.getMapRow(mapId);
    const snap = this.createSnapshot(`删除前自动备份：${row.name}`, 'auto:before_delete', actor);
    this.db.delete(maps).where(eq(maps.id, mapId)).run();
    this.log(actor, 'delete', 'map', mapId, { name: row.name }, snap.id);
    return { deleted: mapId, snapshotId: snap.id };
  }

  // ---- Batch Paint Ops ----

  paintOps(mapId: string, ops: PaintOp[], actor: Actor): { applied: number; revision: number } {
    const row = this.getMapRow(mapId);
    if (row.kind !== 'tilemap') throw new AppError(400, 'VALIDATION', '只能对 tilemap 执行绘图原语');
    const layers = this.readLayers(mapId);
    const dirtyLayers = new Set<LayerKey>();
    const inBounds = (x: number, y: number) => x >= 0 && y >= 0 && x < row.width && y < row.height;

    const put = (layer: LayerKey, x: number, y: number, rawTile: string) => {
      if (!inBounds(x, y)) return;
      const tile = normalizeTileType(rawTile);
      if (!tile) throw new AppError(400, 'VALIDATION', `未知瓦片类型: ${rawTile}`);
      const k = tileKey(x, y);
      if (tile === 'void') {
        delete layers[layer][k];
      } else {
        layers[layer][k] = tile;
      }
      dirtyLayers.add(layer);
    };

    const erase = (layer: LayerKey, x: number, y: number) => {
      if (!inBounds(x, y)) return;
      delete layers[layer][tileKey(x, y)];
      dirtyLayers.add(layer);
    };

    const tx = this.sqlite.transaction(() => {
      for (const op of ops) {
        const layer = assertLayer(op.layer);
        if (op.op === 'fill_rect') {
          if (op.width * op.height > MAX_SINGLE_OP_CELLS) {
            throw new AppError(
              400,
              'VALIDATION',
              `单次 fill_rect 面积 (${op.width}×${op.height}) 超过上限 ${MAX_SINGLE_OP_CELLS} 格，请拆分或使用创建地图时的 baseTile`,
            );
          }
          for (let y = op.y; y < op.y + op.height; y++) {
            for (let x = op.x; x < op.x + op.width; x++) {
              put(layer, x, y, op.tile);
            }
          }
        } else if (op.op === 'stroke_rect') {
          const x2 = op.x + op.width - 1;
          const y2 = op.y + op.height - 1;
          for (let x = op.x; x <= x2; x++) {
            put(layer, x, op.y, op.tile);
            put(layer, x, y2, op.tile);
          }
          for (let y = op.y; y <= y2; y++) {
            put(layer, op.x, y, op.tile);
            put(layer, x2, y, op.tile);
          }
        } else if (op.op === 'draw_line') {
          const steps = Math.max(Math.abs(op.x2 - op.x1), Math.abs(op.y2 - op.y1), 1);
          const brush = Math.max(1, Math.min(8, op.width ?? 1));
          const half = Math.floor(brush / 2);
          for (let i = 0; i <= steps; i++) {
            const cx = Math.round(op.x1 + ((op.x2 - op.x1) * i) / steps);
            const cy = Math.round(op.y1 + ((op.y2 - op.y1) * i) / steps);
            for (let dy = -half; dy < brush - half; dy++) {
              for (let dx = -half; dx < brush - half; dx++) {
                put(layer, cx + dx, cy + dy, op.tile);
              }
            }
          }
        } else if (op.op === 'set_tiles') {
          for (const t of op.tiles) {
            put(layer, t.x, t.y, t.tile);
          }
        } else if (op.op === 'clear_rect') {
          if (op.width * op.height > MAX_SINGLE_OP_CELLS) {
            throw new AppError(
              400,
              'VALIDATION',
              `单次 clear_rect 面积 (${op.width}×${op.height}) 超过上限 ${MAX_SINGLE_OP_CELLS} 格，请拆分处理`,
            );
          }
          for (let y = op.y; y < op.y + op.height; y++) {
            for (let x = op.x; x < op.x + op.width; x++) {
              erase(layer, x, y);
            }
          }
        }
      }
      for (const l of dirtyLayers) {
        this.writeLayer(mapId, l, layers[l]);
      }
      this.bumpRevision(mapId);
    });
    tx();
    this.log(actor, 'paint', 'map', mapId, { ops: ops.length, layers: [...dirtyLayers] });
    return { applied: ops.length, revision: this.getMapRow(mapId).revision };
  }

  setTilePatch(
    mapId: string,
    layer: LayerKey,
    tiles: { x: number; y: number; tile: string }[],
    actor: Actor,
  ): { applied: number; revision: number } {
    return this.paintOps(mapId, [{ op: 'set_tiles', layer, tiles }], actor);
  }

  // ---- Portals ----

  upsertPortal(
    input: {
      id?: string;
      sourceMapId: string;
      x: number;
      y: number;
      width?: number;
      height?: number;
      kind?: string;
      label?: string;
      targetMapId?: string | null;
      targetX?: number;
      targetY?: number;
      createReturnPortal?: boolean;
      returnLabel?: string;
    },
    actor: Actor,
  ): { portal: Portal; returnPortal: Portal | null } {
    const src = this.getMapRow(input.sourceMapId);
    const kind = (input.kind ?? 'door') as PortalKind;
    if (!(PORTAL_KINDS as readonly string[]).includes(kind)) {
      throw new AppError(400, 'VALIDATION', `无效门类型: ${kind}`);
    }
    if (input.targetMapId) this.getMapRow(input.targetMapId);
    const id = input.id ? assertMapId(input.id) : newId();
    const now = nowIso();
    const existing = this.db.select().from(portals).where(eq(portals.id, id)).get();
    const values = {
      id,
      sourceMapId: src.id,
      x: Math.round(input.x),
      y: Math.round(input.y),
      width: clampCoord(input.width ?? 1, 1, 8),
      height: clampCoord(input.height ?? 1, 1, 8),
      kind,
      label: (input.label ?? '').slice(0, 80),
      targetMapId: input.targetMapId ?? null,
      targetX: Math.round(input.targetX ?? 0),
      targetY: Math.round(input.targetY ?? 0),
      updatedAt: now,
    };
    if (existing) {
      this.db.update(portals).set(values).where(eq(portals.id, id)).run();
      this.log(actor, 'update', 'portal', id, { sourceMapId: src.id, targetMapId: values.targetMapId });
    } else {
      this.db.insert(portals).values({ ...values, createdAt: now }).run();
      this.log(actor, 'create', 'portal', id, { sourceMapId: src.id, targetMapId: values.targetMapId });
    }
    this.bumpRevision(src.id);

    let returnPortal: Portal | null = null;
    if (input.createReturnPortal && input.targetMapId) {
      const target = this.getMapRow(input.targetMapId);
      const existingReturn = this.db
        .select()
        .from(portals)
        .where(eq(portals.sourceMapId, target.id))
        .all()
        .find(
          (p) =>
            p.targetMapId === src.id &&
            Math.abs(p.x - values.targetX) <= 1 &&
            Math.abs(p.y - values.targetY) <= 1,
        );
      if (!existingReturn) {
        const retKind: PortalKind =
          kind === 'stairs_up' ? 'stairs_down' : kind === 'stairs_down' ? 'stairs_up' : 'door';
        const retId = newId();
        const retValues = {
          id: retId,
          sourceMapId: target.id,
          x: values.targetX,
          y: values.targetY,
          width: 1,
          height: 1,
          kind: retKind,
          label: (input.returnLabel ?? `返回${src.name}`).slice(0, 80),
          targetMapId: src.id,
          targetX: values.x,
          targetY: values.y,
          createdAt: now,
          updatedAt: now,
        };
        this.db.insert(portals).values(retValues).run();
        this.bumpRevision(target.id);
        this.log(actor, 'create', 'portal', retId, { autoReturn: true, sourceMapId: target.id, targetMapId: src.id });
        returnPortal = toPortal(retValues);
      } else {
        returnPortal = toPortal(existingReturn);
      }
    }

    return {
      portal: toPortal(this.db.select().from(portals).where(eq(portals.id, id)).get()!),
      returnPortal,
    };
  }

  deletePortal(id: string, confirm: boolean, actor: Actor): { deleted: string } {
    if (!confirm) throw new AppError(400, 'CONFIRMATION_REQUIRED', '删除门需要 confirm=true');
    const existing = this.db.select().from(portals).where(eq(portals.id, id)).get();
    if (!existing) throw new AppError(404, 'NOT_FOUND', `找不到门: ${id}`);
    this.db.delete(portals).where(eq(portals.id, id)).run();
    this.bumpRevision(existing.sourceMapId);
    this.log(actor, 'delete', 'portal', id, { label: existing.label });
    return { deleted: id };
  }

  // ---- Validate ----

  validate(mapId?: string): ValidationReport {
    const issues: ValidationIssue[] = [];
    const allMaps = this.db.select().from(maps).all();
    const mapById = new Map(allMaps.map((m) => [m.id, m]));
    const allPortals = this.db.select().from(portals).all();
    const allNodes = this.db.select().from(overworldNodes).all();
    const targetMaps = mapId ? [this.getMapRow(mapId)] : allMaps;

    for (const m of targetMaps) {
      if (m.kind === 'overworld') {
        const nodes = allNodes.filter((n) => n.mapId === m.id);
        for (const n of nodes) {
          if (n.targetMapId && !mapById.has(n.targetMapId)) {
            issues.push({
              severity: 'error',
              code: 'BROKEN_NODE_TARGET',
              mapId: m.id,
              entityId: n.id,
              message: `节点「${n.name}」指向不存在的地图 ${n.targetMapId}`,
            });
          }
        }
        continue;
      }

      const layers = this.readLayers(m.id);
      for (const layerKey of LAYER_KEYS) {
        const data = layers[layerKey];
        for (const [k, tile] of Object.entries(data)) {
          const pt = parseTileKey(k);
          if (!pt || pt.x < 0 || pt.y < 0 || pt.x >= m.width || pt.y >= m.height) {
            issues.push({
              severity: 'error',
              code: 'TILE_OUT_OF_BOUNDS',
              mapId: m.id,
              message: `图层 ${layerKey} 存在越界瓦片 (${k})`,
            });
          }
          if (!isTileType(tile)) {
            issues.push({
              severity: 'error',
              code: 'UNKNOWN_TILE',
              mapId: m.id,
              message: `图层 ${layerKey} (${k}) 使用了未知瓦片 "${tile}"`,
            });
          }
        }
      }

      if (!m.baseTile && m.width * m.height <= 262144 && Object.keys(layers.ground).length < m.width * m.height * 0.5) {
        issues.push({
          severity: 'warning',
          code: 'SPARSE_GROUND',
          mapId: m.id,
          message: `地图「${m.name}」ground 层填充率低于 50%`,
        });
      }

      const srcPortals = allPortals.filter((p) => p.sourceMapId === m.id);
      for (const p of srcPortals) {
        if (p.x < 0 || p.y < 0 || p.x >= m.width || p.y >= m.height) {
          issues.push({
            severity: 'error',
            code: 'PORTAL_OUT_OF_BOUNDS',
            mapId: m.id,
            entityId: p.id,
            message: `门「${p.label || p.id}」坐标 (${p.x},${p.y}) 越界`,
          });
        }
        if (!p.targetMapId) {
          issues.push({
            severity: 'warning',
            code: 'UNLINKED_PORTAL',
            mapId: m.id,
            entityId: p.id,
            message: `门「${p.label || p.id}」尚未绑定目标地图`,
          });
          continue;
        }
        const target = mapById.get(p.targetMapId);
        if (!target) {
          issues.push({
            severity: 'error',
            code: 'BROKEN_PORTAL_TARGET',
            mapId: m.id,
            entityId: p.id,
            message: `门「${p.label || p.id}」指向不存在的地图 ${p.targetMapId}`,
          });
          continue;
        }
        if (target.kind === 'tilemap') {
          const tLayers = this.readLayers(target.id);
          const tk = tileKey(p.targetX, p.targetY);
          const objTile = tLayers.object[tk];
          if (objTile && !isWalkableTile(objTile)) {
            issues.push({
              severity: 'error',
              code: 'PORTAL_BLOCKED_DEST',
              mapId: m.id,
              entityId: p.id,
              message: `门「${p.label || p.id}」落点 (${target.name} ${p.targetX},${p.targetY}) 被 ${objTile} 阻挡`,
            });
          }
          const hasBack = allPortals.some((rp) => rp.sourceMapId === target.id && rp.targetMapId === m.id);
          if (!hasBack) {
            issues.push({
              severity: 'warning',
              code: 'ONE_WAY_PORTAL',
              mapId: m.id,
              entityId: p.id,
              message: `门「${p.label || p.id}」从「${m.name}」通往「${target.name}」，但目标地图没有返回门`,
            });
          }
        }
      }
    }

    if (!mapId) {
      const reachable = new Set<string>();
      const queue: string[] = [];
      for (const m of allMaps) {
        if (m.kind === 'overworld') {
          reachable.add(m.id);
          queue.push(m.id);
        }
      }
      for (const n of allNodes) {
        if (n.targetMapId && !reachable.has(n.targetMapId)) {
          reachable.add(n.targetMapId);
          queue.push(n.targetMapId);
        }
      }
      while (queue.length) {
        const cur = queue.shift()!;
        for (const p of allPortals) {
          if (p.sourceMapId === cur && p.targetMapId && !reachable.has(p.targetMapId)) {
            reachable.add(p.targetMapId);
            queue.push(p.targetMapId);
          }
        }
      }
      for (const m of allMaps) {
        if (!reachable.has(m.id)) {
          issues.push({
            severity: 'warning',
            code: 'ORPHAN_MAP',
            mapId: m.id,
            message: `地图「${m.name}」无法从顶层点线图通过节点或门到达`,
          });
        }
      }
    }

    const errors = issues.filter((i) => i.severity === 'error').length;
    const warnings = issues.filter((i) => i.severity === 'warning').length;
    return { ok: errors === 0, errors, warnings, issues };
  }

  // ---- Search ----

  search(query: string): { maps: MapMeta[]; nodes: OverworldNode[]; portals: Portal[] } {
    const q = query.trim().toLowerCase();
    if (!q) return { maps: [], nodes: [], portals: [] };
    const matchedMaps = this.db
      .select()
      .from(maps)
      .all()
      .filter((m) => m.name.toLowerCase().includes(q) || m.description.toLowerCase().includes(q) || m.tags.toLowerCase().includes(q))
      .map(toMapMeta);
    const matchedNodes = this.db
      .select()
      .from(overworldNodes)
      .all()
      .filter((n) => n.name.toLowerCase().includes(q) || n.description.toLowerCase().includes(q) || n.tags.toLowerCase().includes(q))
      .map(toNode);
    const matchedPortals = this.db
      .select()
      .from(portals)
      .all()
      .filter((p) => p.label.toLowerCase().includes(q))
      .map(toPortal);
    return { maps: matchedMaps, nodes: matchedNodes, portals: matchedPortals };
  }

  // ---- Snapshots & Audit ----

  private capturePayload(): SnapshotPayload {
    return {
      version: 4,
      maps: this.db.select().from(maps).all(),
      overworldNodes: this.db.select().from(overworldNodes).all(),
      overworldEdges: this.db.select().from(overworldEdges).all(),
      mapLayers: this.db.select().from(mapLayers).all(),
      portals: this.db.select().from(portals).all(),
    };
  }

  private pruneSnapshots(keepId: string): void {
    const all = this.db.select().from(snapshots).orderBy(asc(snapshots.createdAt)).all();
    while (all.length > this.snapshotLimit) {
      const idx = all.findIndex((s) => s.id !== keepId && s.reason.startsWith('auto:'));
      const drop = idx >= 0 ? all.splice(idx, 1)[0] : all.find((s) => s.id !== keepId);
      if (!drop) break;
      this.db.delete(snapshots).where(eq(snapshots.id, drop.id)).run();
    }
  }

  createSnapshot(label: string, reason = 'manual', actor: Actor): SnapshotMeta {
    const id = newId();
    const row = {
      id,
      label: label.trim().slice(0, 120) || '未命名快照',
      reason,
      actorKeyId: actor.keyId,
      payload: JSON.stringify(this.capturePayload()),
      createdAt: nowIso(),
    };
    this.db.insert(snapshots).values(row).run();
    this.pruneSnapshots(id);
    if (reason === 'manual') this.log(actor, 'snapshot', 'snapshot', id, { label: row.label }, id);
    return toSnapshotMeta(row);
  }

  listSnapshots(): SnapshotMeta[] {
    return this.db.select().from(snapshots).orderBy(desc(snapshots.createdAt)).all().map(toSnapshotMeta);
  }

  getSnapshot(id: string): SnapshotMeta & { counts: Record<string, number> } {
    const row = this.db.select().from(snapshots).where(eq(snapshots.id, id)).get();
    if (!row) throw new AppError(404, 'NOT_FOUND', '快照不存在');
    const payload = parseJson<SnapshotPayload>(row.payload, {
      version: 4,
      maps: [],
      overworldNodes: [],
      overworldEdges: [],
      mapLayers: [],
      portals: [],
    });
    return {
      ...toSnapshotMeta(row),
      counts: {
        maps: payload.maps.length,
        nodes: payload.overworldNodes.length,
        edges: payload.overworldEdges.length,
        layers: payload.mapLayers.length,
        portals: payload.portals.length,
      },
    };
  }

  rollbackSnapshot(id: string, confirm: boolean, actor: Actor): { restored: string; backupSnapshotId: string } {
    if (!hasScope(actor, 'admin')) throw new AppError(403, 'FORBIDDEN', '回滚需要 admin 权限');
    if (!confirm) throw new AppError(400, 'CONFIRMATION_REQUIRED', '回滚需要 confirm=true');
    const row = this.db.select().from(snapshots).where(eq(snapshots.id, id)).get();
    if (!row) throw new AppError(404, 'NOT_FOUND', '快照不存在');
    const payload = parseJson<SnapshotPayload>(row.payload, null as unknown as SnapshotPayload);
    if (!payload || !Array.isArray(payload.maps)) {
      throw new AppError(400, 'VALIDATION', '快照载荷格式无效');
    }
    const backup = this.createSnapshot(`回滚前自动备份：${row.label}`, 'auto:before_rollback', actor);
    const tx = this.sqlite.transaction(() => {
      this.sqlite.pragma('foreign_keys = OFF');
      try {
        this.db.delete(portals).run();
        this.db.delete(mapLayers).run();
        this.db.delete(overworldEdges).run();
        this.db.delete(overworldNodes).run();
        this.db.delete(maps).run();
        if (payload.maps.length) this.db.insert(maps).values(payload.maps).run();
        if (payload.overworldNodes.length) this.db.insert(overworldNodes).values(payload.overworldNodes).run();
        if (payload.overworldEdges.length) this.db.insert(overworldEdges).values(payload.overworldEdges).run();
        if (payload.mapLayers.length) this.db.insert(mapLayers).values(payload.mapLayers).run();
        if (payload.portals.length) this.db.insert(portals).values(payload.portals).run();
      } finally {
        this.sqlite.pragma('foreign_keys = ON');
      }
    });
    tx();
    this.log(actor, 'rollback', 'snapshot', id, { backupSnapshotId: backup.id }, backup.id);
    return { restored: id, backupSnapshotId: backup.id };
  }

  listLogs(limit = 100): AuditLog[] {
    const safeLimit = Math.max(1, Math.min(500, limit));
    return this.db
      .select()
      .from(auditLogs)
      .orderBy(desc(auditLogs.createdAt))
      .limit(safeLimit)
      .all()
      .map((r) => ({
        id: r.id,
        actorKeyId: r.actorKeyId,
        actorName: r.actorName,
        action: r.action,
        entityType: r.entityType,
        entityId: r.entityId,
        detail: parseJson<Record<string, unknown>>(r.detail, {}),
        snapshotId: r.snapshotId,
        createdAt: r.createdAt,
      }));
  }
}
