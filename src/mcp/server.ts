import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { hasScope } from '../domain/auth.js';
import { AppError } from '../domain/errors.js';
import { RateLimiter } from '../domain/rate-limit.js';
import { getCartographerPromptPayload } from '../http/app.js';
import type { Runtime } from '../runtime.js';
import {
  EDGE_KINDS,
  LAYER_KEYS,
  NODE_KINDS,
  PORTAL_KINDS,
  type Actor,
  type LayerKey,
  type PaintOp,
  type Scope,
} from '../shared/types.js';

function jsonText(data: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] };
}

function errorText(error: unknown) {
  if (error instanceof AppError) {
    return {
      isError: true,
      content: [{ type: 'text' as const, text: JSON.stringify({ error: { code: error.code, message: error.message } }) }],
    };
  }
  const message = error instanceof Error ? error.message : '服务器内部错误';
  return {
    isError: true,
    content: [{ type: 'text' as const, text: JSON.stringify({ error: { code: 'INTERNAL', message } }) }],
  };
}

export function createMcpServer(runtime: Runtime, apiKey: string): McpServer {
  const server = new McpServer({ name: 'worldview-map', version: '4.0.0' });
  const limiter = new RateLimiter(runtime.config.rateLimitPerMin, 60_000);

  const auth = (scope: Scope): Actor => {
    const actor = runtime.keys.authenticate(apiKey);
    if (!actor || !actor.keyId) throw new AppError(401, 'UNAUTHORIZED', '缺少或无效的 WORLDVIEW_API_KEY');
    const hit = limiter.hit(actor.keyId);
    if (!hit.ok) throw new AppError(429, 'RATE_LIMITED', '请求过于频繁');
    if (!hasScope(actor, scope)) throw new AppError(403, 'FORBIDDEN', `权限不足，需要 ${scope}`);
    return actor;
  };

  const wrap = async <T>(fn: () => T) => {
    try {
      return jsonText(fn());
    } catch (error) {
      return errorText(error);
    }
  };

  server.tool('map_get_cartographer_prompt', '获取制图 AI 完整规范、提示词、全部瓦片字典（含自定义砖块）与绘图原语说明', {}, async () =>
    wrap(() => getCartographerPromptPayload(runtime)),
  );

  server.tool(
    'tile_list',
    '列出全部像素砖块（支持按分组/标签/关键词筛选）',
    { group: z.string().optional(), tag: z.string().optional(), q: z.string().optional() },
    async (args) =>
      wrap(() => ({
        groups: runtime.tiles.groups(),
        tiles: runtime.tiles.list(args),
      })),
  );

  server.tool(
    'tile_upsert',
    '创建或修改像素砖块（支持上传 imageBase64 / data URI、改名、分组、描述、标签，也可覆盖内置砖块）',
    {
      id: z.string(),
      name: z.string().optional(),
      group: z.string().optional(),
      description: z.string().optional(),
      tags: z.array(z.string()).optional(),
      walkable: z.boolean().optional(),
      defaultLayer: z.enum(LAYER_KEYS).optional(),
      color: z.string().optional(),
      imageBase64: z.string().nullable().optional(),
      imageMime: z.string().nullable().optional(),
    },
    async (args) =>
      wrap(() => {
        auth('write');
        return runtime.tiles.upsert(args);
      }),
  );

  server.tool(
    'tile_delete',
    '删除自定义像素砖块（内置砖块则还原默认；需 confirm=true）',
    { id: z.string(), confirm: z.boolean() },
    async ({ id, confirm }) =>
      wrap(() => {
        auth('delete');
        return runtime.tiles.delete(id, confirm);
      }),
  );

  server.tool('map_get_overworld', '读取顶层点线图（全部节点与连线）', { mapId: z.string().optional() }, async ({ mapId }) =>
    wrap(() => {
      auth('read');
      return runtime.world.getOverworld(mapId);
    }),
  );

  server.tool('map_get_tree', '读取整套世界地图层级树', {}, async () =>
    wrap(() => {
      auth('read');
      return { tree: runtime.world.getTree() };
    }),
  );

  server.tool('map_get_scene', '读取指定像素 RPG 地图（含 4 图层和 portals）', { mapId: z.string() }, async ({ mapId }) =>
    wrap(() => {
      auth('read');
      return runtime.world.getScene(mapId);
    }),
  );

  server.tool('map_search', '搜索地图、节点或门', { query: z.string() }, async ({ query }) =>
    wrap(() => {
      auth('read');
      return runtime.world.search(query);
    }),
  );

  server.tool(
    'overworld_upsert_node',
    '创建或更新顶层点线图节点',
    {
      id: z.string().optional(),
      mapId: z.string().optional(),
      name: z.string(),
      kind: z.enum(NODE_KINDS).optional(),
      x: z.number(),
      y: z.number(),
      icon: z.string().optional(),
      color: z.string().optional(),
      size: z.number().optional(),
      description: z.string().optional(),
      tags: z.array(z.string()).optional(),
      targetMapId: z.string().nullable().optional(),
    },
    async (args) =>
      wrap(() => {
        const actor = auth('write');
        return runtime.world.upsertNode(args, actor);
      }),
  );

  server.tool(
    'overworld_delete_node',
    '删除顶层节点（需要 confirm=true）',
    { id: z.string(), confirm: z.boolean() },
    async ({ id, confirm }) =>
      wrap(() => {
        const actor = auth('delete');
        return runtime.world.deleteNode(id, confirm, actor);
      }),
  );

  server.tool(
    'overworld_upsert_edge',
    '创建或更新顶层点线图连线',
    {
      id: z.string().optional(),
      mapId: z.string().optional(),
      fromNodeId: z.string(),
      toNodeId: z.string(),
      name: z.string().optional(),
      kind: z.enum(EDGE_KINDS).optional(),
      waypoints: z.array(z.object({ x: z.number(), y: z.number() })).optional(),
      bidirectional: z.boolean().optional(),
      color: z.string().nullable().optional(),
      description: z.string().optional(),
    },
    async (args) =>
      wrap(() => {
        const actor = auth('write');
        return runtime.world.upsertEdge(args, actor);
      }),
  );

  server.tool(
    'overworld_delete_edge',
    '删除顶层连线（需要 confirm=true）',
    { id: z.string(), confirm: z.boolean() },
    async ({ id, confirm }) =>
      wrap(() => {
        const actor = auth('delete');
        return runtime.world.deleteEdge(id, confirm, actor);
      }),
  );

  server.tool(
    'map_create_scene',
    '创建新的像素 RPG 瓦片地图（可传 baseTile 自动铺底）',
    {
      id: z.string().optional(),
      name: z.string(),
      description: z.string().optional(),
      tags: z.array(z.string()).optional(),
      parentMapId: z.string().nullable().optional(),
      width: z.number().int().min(4).max(16384).optional(),
      height: z.number().int().min(4).max(16384).optional(),
      tileSize: z.number().int().min(8).max(64).optional(),
      ambient: z.string().optional(),
      baseTile: z.string().optional(),
    },
    async (args) =>
      wrap(() => {
        const actor = auth('write');
        return runtime.world.createScene(args, actor);
      }),
  );

  server.tool(
    'map_update_scene',
    '更新像素地图元数据',
    {
      mapId: z.string(),
      name: z.string().optional(),
      description: z.string().optional(),
      tags: z.array(z.string()).optional(),
      parentMapId: z.string().nullable().optional(),
      ambient: z.string().optional(),
    },
    async ({ mapId, ...rest }) =>
      wrap(() => {
        const actor = auth('write');
        return runtime.world.updateScene(mapId, rest, actor);
      }),
  );

  server.tool(
    'map_delete_scene',
    '删除像素地图（需要 confirm=true，删除前自动快照）',
    { mapId: z.string(), confirm: z.boolean() },
    async ({ mapId, confirm }) =>
      wrap(() => {
        const actor = auth('delete');
        return runtime.world.deleteScene(mapId, confirm, actor);
      }),
  );

  server.tool(
    'map_paint_ops',
    '批量绘图原语（fill_rect / stroke_rect / draw_line / set_tiles / clear_rect）',
    {
      mapId: z.string(),
      ops: z.array(z.record(z.any())).min(1).max(500),
    },
    async ({ mapId, ops }) =>
      wrap(() => {
        const actor = auth('write');
        return runtime.world.paintOps(mapId, ops as PaintOp[], actor);
      }),
  );

  server.tool(
    'map_set_tile_patch',
    '增量修改单图层瓦片',
    {
      mapId: z.string(),
      layer: z.enum(LAYER_KEYS),
      tiles: z.array(z.object({ x: z.number().int(), y: z.number().int(), tile: z.string() })).min(1),
    },
    async ({ mapId, layer, tiles }) =>
      wrap(() => {
        const actor = auth('write');
        return runtime.world.setTilePatch(mapId, layer as LayerKey, tiles, actor);
      }),
  );

  server.tool(
    'portal_upsert',
    '创建或更新门/楼梯/传送门（强烈推荐 createReturnPortal=true 自动配对回程门）',
    {
      id: z.string().optional(),
      sourceMapId: z.string(),
      x: z.number().int(),
      y: z.number().int(),
      width: z.number().int().min(1).max(8).optional(),
      height: z.number().int().min(1).max(8).optional(),
      kind: z.enum(PORTAL_KINDS).optional(),
      label: z.string().optional(),
      targetMapId: z.string().nullable().optional(),
      targetX: z.number().int().optional(),
      targetY: z.number().int().optional(),
      createReturnPortal: z.boolean().optional(),
      returnLabel: z.string().optional(),
    },
    async (args) =>
      wrap(() => {
        const actor = auth('write');
        return runtime.world.upsertPortal(args, actor);
      }),
  );

  server.tool(
    'portal_delete',
    '删除门/传送门（需要 confirm=true）',
    { id: z.string(), confirm: z.boolean() },
    async ({ id, confirm }) =>
      wrap(() => {
        const actor = auth('delete');
        return runtime.world.deletePortal(id, confirm, actor);
      }),
  );

  server.tool('map_validate', '体检地图完整性（越界瓦片、未知瓦片、死门、单向门、孤立地图）', { mapId: z.string().optional() }, async ({ mapId }) =>
    wrap(() => {
      auth('read');
      return runtime.world.validate(mapId);
    }),
  );

  server.tool('map_create_snapshot', '创建手动快照', { label: z.string() }, async ({ label }) =>
    wrap(() => {
      const actor = auth('write');
      return runtime.world.createSnapshot(label, 'manual', actor);
    }),
  );

  server.tool('map_list_snapshots', '列出所有快照', {}, async () =>
    wrap(() => {
      auth('read');
      return { snapshots: runtime.world.listSnapshots() };
    }),
  );

  server.tool(
    'map_rollback_snapshot',
    '回滚快照（需要 admin 与 confirm=true）',
    { id: z.string(), confirm: z.boolean() },
    async ({ id, confirm }) =>
      wrap(() => {
        const actor = auth('admin');
        return runtime.world.rollbackSnapshot(id, confirm, actor);
      }),
  );

  return server;
}
