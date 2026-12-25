import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import fastifyStatic from '@fastify/static';
import { z } from 'zod';
import { AppError } from '../domain/errors.js';
import { hasScope } from '../domain/auth.js';
import { RateLimiter } from '../domain/rate-limit.js';
import { TILE_DEFS, TILE_TYPES } from '../shared/tiles.js';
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
import type { Runtime } from '../runtime.js';
import { openapi } from './openapi.js';

const require = createRequire(import.meta.url);
const swaggerDist = path.dirname(require.resolve('swagger-ui-dist/package.json'));
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const webDist = path.join(rootDir, 'web/dist');
const cartographerDocPath = path.join(rootDir, 'docs/CARTOGRAPHER.md');

declare module 'fastify' {
  interface FastifyRequest {
    actor: Actor;
  }
}

const DOCS_HTML = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <title>世界观地图 v4 API</title>
  <link rel="stylesheet" href="./docs/assets/swagger-ui.css" />
</head>
<body>
  <div id="swagger"></div>
  <script src="./docs/assets/swagger-ui-bundle.js"></script>
  <script src="./docs/init.js"></script>
</body>
</html>`;

export function getCartographerPromptPayload(runtime?: Runtime) {
  let prompt = '';
  try {
    prompt = fs.readFileSync(cartographerDocPath, 'utf-8');
  } catch {
    prompt = '世界观地图 v4 制图规范文档未找到。';
  }
  const tileList = runtime
    ? runtime.tiles.list()
    : TILE_TYPES.map((id) => ({ id, ...TILE_DEFS[id] }));
  const groups = runtime ? runtime.tiles.groups() : [];
  return {
    version: '4.0.0',
    prompt,
    layers: [...LAYER_KEYS],
    nodeKinds: [...NODE_KINDS],
    edgeKinds: [...EDGE_KINDS],
    portalKinds: [...PORTAL_KINDS],
    tileGroups: groups,
    tiles: tileList,
    paintOps: [
      { op: 'fill_rect', fields: ['layer', 'x', 'y', 'width', 'height', 'tile'] },
      { op: 'stroke_rect', fields: ['layer', 'x', 'y', 'width', 'height', 'tile'] },
      { op: 'draw_line', fields: ['layer', 'x1', 'y1', 'x2', 'y2', 'tile', 'width?'] },
      { op: 'set_tiles', fields: ['layer', 'tiles: [{x,y,tile}]'] },
      { op: 'clear_rect', fields: ['layer', 'x', 'y', 'width', 'height'] },
    ],
    endpoints: {
      apiIndex: 'GET /api/',
      prompt: 'GET /api/cartographer/prompt',
      tiles: 'GET /api/tiles',
      tileGroups: 'GET /api/tiles/groups',
      upsertTile: 'POST /api/tiles',
      updateTile: 'PATCH /api/tiles/:id',
      deleteTile: 'DELETE /api/tiles/:id?confirm=true',
      tileImage: 'GET /api/tiles/:id/image',
      overworld: 'GET /api/overworld',
      upsertNode: 'POST /api/overworld/nodes',
      upsertEdge: 'POST /api/overworld/edges',
      tree: 'GET /api/maps/tree',
      listMaps: 'GET /api/maps',
      createMap: 'POST /api/maps',
      getMap: 'GET /api/maps/:id',
      updateMap: 'PATCH /api/maps/:id',
      deleteMap: 'DELETE /api/maps/:id?confirm=true',
      paint: 'POST /api/maps/:id/paint',
      patchTiles: 'PATCH /api/maps/:id/tiles',
      upsertPortal: 'POST /api/portals',
      deletePortal: 'DELETE /api/portals/:id?confirm=true',
      validate: 'GET /api/validate',
      search: 'GET /api/search?q=...',
      snapshots: 'GET /api/snapshots',
      createSnapshot: 'POST /api/snapshots',
    },
  };
}

function parseBody<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) {
    throw new AppError(400, 'VALIDATION', result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
  }
  return result.data;
}

const nodeSchema = z.object({
  id: z.string().optional(),
  mapId: z.string().optional(),
  name: z.string().min(1).max(80),
  kind: z.enum(NODE_KINDS).optional(),
  x: z.number().finite(),
  y: z.number().finite(),
  icon: z.string().max(8).optional(),
  color: z.string().optional(),
  size: z.number().finite().optional(),
  description: z.string().max(4000).optional(),
  tags: z.array(z.string()).max(12).optional(),
  targetMapId: z.string().nullable().optional(),
});

const edgeSchema = z.object({
  id: z.string().optional(),
  mapId: z.string().optional(),
  fromNodeId: z.string().min(1),
  toNodeId: z.string().min(1),
  name: z.string().max(80).optional(),
  kind: z.enum(EDGE_KINDS).optional(),
  waypoints: z.array(z.object({ x: z.number().finite(), y: z.number().finite() })).max(32).optional(),
  bidirectional: z.boolean().optional(),
  color: z.string().nullable().optional(),
  description: z.string().max(4000).optional(),
});

const createMapSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1).max(80),
  description: z.string().max(4000).optional(),
  tags: z.array(z.string()).max(12).optional(),
  parentMapId: z.string().nullable().optional(),
  width: z.number().int().min(4).max(16384).optional(),
  height: z.number().int().min(4).max(16384).optional(),
  tileSize: z.number().int().min(8).max(64).optional(),
  tilesetId: z.string().max(64).optional(),
  ambient: z.string().max(32).optional(),
  baseTile: z.string().optional(),
});

const patchMapSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  description: z.string().max(4000).optional(),
  tags: z.array(z.string()).max(12).optional(),
  parentMapId: z.string().nullable().optional(),
  ambient: z.string().max(32).optional(),
  tilesetId: z.string().max(64).optional(),
});

const paintOpSchema = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('fill_rect'),
    layer: z.enum(LAYER_KEYS),
    x: z.number().int(),
    y: z.number().int(),
    width: z.number().int().min(1).max(16384),
    height: z.number().int().min(1).max(16384),
    tile: z.string().min(1),
  }),
  z.object({
    op: z.literal('stroke_rect'),
    layer: z.enum(LAYER_KEYS),
    x: z.number().int(),
    y: z.number().int(),
    width: z.number().int().min(1).max(16384),
    height: z.number().int().min(1).max(16384),
    tile: z.string().min(1),
  }),
  z.object({
    op: z.literal('draw_line'),
    layer: z.enum(LAYER_KEYS),
    x1: z.number().int(),
    y1: z.number().int(),
    x2: z.number().int(),
    y2: z.number().int(),
    tile: z.string().min(1),
    width: z.number().int().min(1).max(8).optional(),
  }),
  z.object({
    op: z.literal('set_tiles'),
    layer: z.enum(LAYER_KEYS),
    tiles: z.array(z.object({ x: z.number().int(), y: z.number().int(), tile: z.string().min(1) })).max(4096),
  }),
  z.object({
    op: z.literal('clear_rect'),
    layer: z.enum(LAYER_KEYS),
    x: z.number().int(),
    y: z.number().int(),
    width: z.number().int().min(1).max(16384),
    height: z.number().int().min(1).max(16384),
  }),
]);

const paintBodySchema = z.object({ ops: z.array(paintOpSchema).min(1).max(500) });

const tilePatchSchema = z.object({
  layer: z.enum(LAYER_KEYS),
  tiles: z.array(z.object({ x: z.number().int(), y: z.number().int(), tile: z.string().min(1) })).min(1).max(4096),
});

const portalSchema = z.object({
  id: z.string().optional(),
  sourceMapId: z.string().min(1),
  x: z.number().int(),
  y: z.number().int(),
  width: z.number().int().min(1).max(8).optional(),
  height: z.number().int().min(1).max(8).optional(),
  kind: z.enum(PORTAL_KINDS).optional(),
  label: z.string().max(80).optional(),
  targetMapId: z.string().nullable().optional(),
  targetX: z.number().int().optional(),
  targetY: z.number().int().optional(),
  createReturnPortal: z.boolean().optional(),
  returnLabel: z.string().max(80).optional(),
});

const snapshotSchema = z.object({ label: z.string().min(1).max(120) });
const rollbackSchema = z.object({ confirm: z.boolean().optional() });
const createKeySchema = z.object({
  name: z.string().min(1).max(80),
  scopes: z.array(z.string()).min(1),
});

const tileUpsertSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(80).optional(),
  group: z.string().min(1).max(32).optional(),
  description: z.string().max(500).optional(),
  tags: z.array(z.string()).max(12).optional(),
  walkable: z.boolean().optional(),
  defaultLayer: z.enum(LAYER_KEYS).optional(),
  color: z.string().optional(),
  imageBase64: z.string().nullable().optional(),
  imageMime: z.string().nullable().optional(),
});

const tilePatchBodySchema = tileUpsertSchema.omit({ id: true });

function pathnameOf(url: string): string {
  return url.split('?')[0] ?? url;
}

function isPublic(method: string, url: string): boolean {
  const pathname = pathnameOf(url);
  if (
    pathname === '/health' ||
    pathname === '/api' ||
    pathname === '/api/' ||
    pathname === '/api/openapi.json' ||
    pathname === '/api/cartographer/prompt' ||
    pathname === '/api/cartographer/tiles' ||
    pathname === '/api/tiles/groups' ||
    /^\/api\/tiles\/[^/]+\/image$/.test(pathname)
  ) {
    return true;
  }
  if ((method === 'GET' || method === 'HEAD') && (pathname === '/api/tiles' || /^\/api\/tiles\/[^/]+$/.test(pathname))) {
    return true;
  }
  if (pathname === '/docs' || pathname.startsWith('/docs/')) return true;
  return !pathname.startsWith('/api');
}

function requiredScope(method: string, url: string): Scope {
  const pathname = pathnameOf(url);
  if (pathname === '/api/keys' || pathname.startsWith('/api/keys/') || pathname.endsWith('/rollback')) return 'admin';
  if (method === 'DELETE') return 'delete';
  if (method === 'POST' || method === 'PUT' || method === 'PATCH') return 'write';
  return 'read';
}

function queryFlag(value: unknown): boolean {
  return value === true || value === 'true' || value === '1';
}

export type AppOptions = {
  runtime: Runtime;
  rateLimitPerMin?: number;
  serveStatic?: boolean;
};

export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  const { world, keys } = options.runtime;
  const limiter = new RateLimiter(options.rateLimitPerMin ?? options.runtime.config.rateLimitPerMin, 60_000);
  const app = Fastify({
    logger: process.env.NODE_ENV === 'test' ? false : { level: process.env.LOG_LEVEL ?? 'info' },
    bodyLimit: 5 * 1024 * 1024,
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError) {
      return reply.status(error.status).send({ error: { code: error.code, message: error.message } });
    }
    request.log.error({ err: error }, 'unhandled error');
    return reply.status(500).send({ error: { code: 'INTERNAL', message: '服务器内部错误' } });
  });

  app.setNotFoundHandler((request, reply) => {
    const pathname = pathnameOf(request.url);
    reply.status(404).send({ error: { code: 'NOT_FOUND', message: `找不到 ${request.method} ${pathname}` } });
  });

  app.addHook('onRequest', async (_request, reply) => {
    reply.header('cache-control', 'no-store');
  });

  app.addHook('preHandler', async (request, reply) => {
    if (isPublic(request.method, request.url)) return;
    const header = request.headers.authorization;
    const bearer = typeof header === 'string' && header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
    const alt = request.headers['x-api-key'];
    const token = bearer || (typeof alt === 'string' ? alt.trim() : '');
    const actor = token ? keys.authenticate(token) : null;
    if (!actor || !actor.keyId) {
      const ipLimit = limiter.hit(`ip:${request.ip}`);
      if (!ipLimit.ok) {
        reply.header('retry-after', String(ipLimit.retryAfterSec));
        throw new AppError(429, 'RATE_LIMITED', '请求过于频繁');
      }
      throw new AppError(401, 'UNAUTHORIZED', '缺少或无效的访问密码 / API Key');
    }
    const limit = limiter.hit(actor.keyId);
    if (!limit.ok) {
      reply.header('retry-after', String(limit.retryAfterSec));
      throw new AppError(429, 'RATE_LIMITED', '请求过于频繁');
    }
    const scope = requiredScope(request.method, request.url);
    if (!hasScope(actor, scope)) {
      throw new AppError(403, 'FORBIDDEN', `权限不足，需要 ${scope}`);
    }
    request.actor = actor;
  });

  await app.register(cors, { origin: [/^http:\/\/localhost:\d+$/, /^http:\/\/127\.0\.0\.1:\d+$/] });
  await app.register(helmet, {
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    crossOriginOpenerPolicy: false,
    originAgentCluster: false,
  });

  // Public endpoints
  app.get('/health', async () => ({ ok: true, service: 'worldview-map', version: '4.0.0' }));
  app.get('/api/openapi.json', async () => openapi);

  const apiIndexHandler = async () => ({
    service: 'worldview-map',
    version: '4.0.0',
    description: '顶层点线图 + 任意深度像素 RPG 瓦片地图（最大 16384×16384，支持动态扩展砖块库）',
    auth: {
      requiredFor: '标记为 read / write / delete / admin 的接口',
      headers: [
        'Authorization: Bearer <访问密码或 API Key>',
        'X-API-Key: <访问密码或 API Key>',
      ],
      note: '公开接口无需传密码；写/删/查图需在请求头传入访问密码或对应的 wm_... API Key。',
    },
    quickStartForAI: [
      '1. GET ./api/cartographer/prompt（公开）获取完整制图规范与绘图原语',
      '2. GET ./api/tiles/groups 与 GET ./api/tiles?group=&tag=&q=（公开）查询实时动态砖块库（不写死数量）',
      '2. 带密码调用 GET ./api/overworld 与 GET ./api/maps/tree 读取现状',
      '3. 调用 POST ./api/overworld/nodes、POST ./api/maps、POST ./api/maps/:id/paint、POST ./api/portals 制图',
      '4. 调用 GET ./api/validate 完成体检（确保 errors === 0）',
    ],
    endpoints: [
      { method: 'GET', path: '/api/', auth: 'public', summary: 'API 目录与 AI 接入说明' },
      { method: 'GET', path: '/api/cartographer/prompt', auth: 'public', summary: '制图 AI 完整规范与提示词' },
      { method: 'GET', path: '/api/cartographer/tiles', auth: 'public', summary: '全部可用语义瓦片字典（含自定义砖块）' },
      { method: 'GET', path: '/api/tiles', auth: 'public', summary: '列出/筛选像素砖块（支持 ?group=&tag=&q=）' },
      { method: 'GET', path: '/api/tiles/groups', auth: 'public', summary: '砖块分组统计' },
      { method: 'GET', path: '/api/tiles/:id/image', auth: 'public', summary: '获取自定义砖块图片' },
      { method: 'POST', path: '/api/tiles', auth: 'write', summary: '创建/上传自定义像素砖块（支持 imageBase64/dataURI、分组、描述、标签）' },
      { method: 'PATCH', path: '/api/tiles/:id', auth: 'write', summary: '修改砖块（改名、改分组、描述、标签、可通行、替换图片；可覆盖内置砖块）' },
      { method: 'DELETE', path: '/api/tiles/:id?confirm=true', auth: 'delete', summary: '删除自定义砖块（内置砖块则还原默认）' },
      { method: 'GET', path: '/api/openapi.json', auth: 'public', summary: 'OpenAPI 3.1 契约' },
      { method: 'GET', path: '/health', auth: 'public', summary: '健康检查' },
      { method: 'GET', path: '/api/me', auth: 'read', summary: '当前鉴权身份与权限' },
      { method: 'GET', path: '/api/overworld', auth: 'read', summary: '读取顶层点线图（节点与连线）' },
      { method: 'POST', path: '/api/overworld/nodes', auth: 'write', summary: '创建或更新顶层节点（upsert）' },
      { method: 'DELETE', path: '/api/overworld/nodes/:id?confirm=true', auth: 'delete', summary: '删除顶层节点' },
      { method: 'POST', path: '/api/overworld/edges', auth: 'write', summary: '创建或更新顶层连线（upsert）' },
      { method: 'DELETE', path: '/api/overworld/edges/:id?confirm=true', auth: 'delete', summary: '删除顶层连线' },
      { method: 'GET', path: '/api/maps', auth: 'read', summary: '列出所有地图' },
      { method: 'GET', path: '/api/maps/tree', auth: 'read', summary: '读取地图层级树' },
      { method: 'POST', path: '/api/maps', auth: 'write', summary: '创建像素 RPG 瓦片地图' },
      { method: 'GET', path: '/api/maps/:id', auth: 'read', summary: '读取像素地图（含 4 图层与 portals）' },
      { method: 'PATCH', path: '/api/maps/:id', auth: 'write', summary: '更新地图元数据' },
      { method: 'DELETE', path: '/api/maps/:id?confirm=true', auth: 'delete', summary: '删除地图（自动快照）' },
      { method: 'POST', path: '/api/maps/:id/paint', auth: 'write', summary: '批量绘图原语（fill_rect/stroke_rect/draw_line/set_tiles/clear_rect）' },
      { method: 'PATCH', path: '/api/maps/:id/tiles', auth: 'write', summary: '增量修改单图层瓦片' },
      { method: 'POST', path: '/api/portals', auth: 'write', summary: '创建或更新门/传送门（推荐 createReturnPortal: true）' },
      { method: 'DELETE', path: '/api/portals/:id?confirm=true', auth: 'delete', summary: '删除门/传送门' },
      { method: 'GET', path: '/api/validate', auth: 'read', summary: '体检地图完整性（越界/死门/孤立地图）' },
      { method: 'GET', path: '/api/search?q=...', auth: 'read', summary: '搜索地图/节点/门' },
      { method: 'GET', path: '/api/snapshots', auth: 'read', summary: '列出快照' },
      { method: 'POST', path: '/api/snapshots', auth: 'write', summary: '创建手动快照' },
      { method: 'GET', path: '/api/snapshots/:id', auth: 'read', summary: '快照详情' },
      { method: 'POST', path: '/api/snapshots/:id/rollback', auth: 'admin', summary: '回滚快照（body: {confirm: true}）' },
      { method: 'GET', path: '/api/logs', auth: 'read', summary: '审计日志' },
      { method: 'GET', path: '/api/keys', auth: 'admin', summary: '列出 API Key' },
      { method: 'POST', path: '/api/keys', auth: 'admin', summary: '签发 API Key' },
      { method: 'DELETE', path: '/api/keys/:id', auth: 'admin', summary: '吊销 API Key' },
    ],
  });
  app.get('/api', apiIndexHandler);
  app.get('/api/', apiIndexHandler);
  app.get('/api/cartographer/prompt', async () => getCartographerPromptPayload(options.runtime));
  app.get('/api/cartographer/tiles', async () => ({
    version: '4.0.0',
    groups: options.runtime.tiles.groups(),
    tiles: options.runtime.tiles.list(),
  }));

  // Tile / brick asset management
  app.get('/api/tiles', async (request) => {
    const q = request.query as { group?: string; tag?: string; q?: string };
    return {
      groups: options.runtime.tiles.groups(),
      tiles: options.runtime.tiles.list(q),
    };
  });
  app.get('/api/tiles/groups', async () => ({ groups: options.runtime.tiles.groups() }));
  app.get('/api/tiles/:id', async (request) => options.runtime.tiles.get((request.params as { id: string }).id));
  app.get('/api/tiles/:id/image', async (request, reply) => {
    const { mime, buffer } = options.runtime.tiles.getImage((request.params as { id: string }).id);
    return reply.header('cache-control', 'public, max-age=3600').type(mime).send(buffer);
  });
  app.post('/api/tiles', async (request, reply) => {
    const body = parseBody(tileUpsertSchema, request.body);
    return reply.status(201).send(options.runtime.tiles.upsert(body));
  });
  app.patch('/api/tiles/:id', async (request) => {
    const body = parseBody(tilePatchBodySchema, request.body);
    return options.runtime.tiles.upsert({ id: (request.params as { id: string }).id, ...body });
  });
  app.delete('/api/tiles/:id', async (request) => {
    const query = request.query as { confirm?: string };
    return options.runtime.tiles.delete((request.params as { id: string }).id, queryFlag(query.confirm));
  });
  app.get('/docs', async (_request, reply) => reply.type('text/html; charset=utf-8').send(DOCS_HTML));
  app.get('/docs/init.js', async (_request, reply) => {
    reply.type('application/javascript');
    return "window.ui = SwaggerUIBundle({ url: './api/openapi.json', dom_id: '#swagger' });";
  });

  // Auth info
  app.get('/api/me', async (request) => ({
    id: request.actor.keyId,
    name: request.actor.name,
    scopes: request.actor.scopes,
  }));

  // Overworld
  app.get('/api/overworld', async (request) => {
    const query = request.query as { mapId?: string };
    return world.getOverworld(query.mapId);
  });

  app.post('/api/overworld/nodes', async (request, reply) => {
    const body = parseBody(nodeSchema, request.body);
    return reply.status(200).send(world.upsertNode(body, request.actor));
  });

  app.delete('/api/overworld/nodes/:id', async (request) => {
    const query = request.query as { confirm?: string };
    return world.deleteNode((request.params as { id: string }).id, queryFlag(query.confirm), request.actor);
  });

  app.post('/api/overworld/edges', async (request, reply) => {
    const body = parseBody(edgeSchema, request.body);
    return reply.status(200).send(world.upsertEdge(body, request.actor));
  });

  app.delete('/api/overworld/edges/:id', async (request) => {
    const query = request.query as { confirm?: string };
    return world.deleteEdge((request.params as { id: string }).id, queryFlag(query.confirm), request.actor);
  });

  // Maps & Scenes
  app.get('/api/maps', async () => ({ maps: world.listMaps() }));
  app.get('/api/maps/tree', async () => ({ tree: world.getTree() }));

  app.post('/api/maps', async (request, reply) => {
    const body = parseBody(createMapSchema, request.body);
    return reply.status(201).send(world.createScene(body, request.actor));
  });

  app.get('/api/maps/:id', async (request) => world.getScene((request.params as { id: string }).id));

  app.patch('/api/maps/:id', async (request) => {
    const body = parseBody(patchMapSchema, request.body);
    return world.updateScene((request.params as { id: string }).id, body, request.actor);
  });

  app.delete('/api/maps/:id', async (request) => {
    const query = request.query as { confirm?: string };
    return world.deleteScene((request.params as { id: string }).id, queryFlag(query.confirm), request.actor);
  });

  app.post('/api/maps/:id/paint', async (request) => {
    const body = parseBody(paintBodySchema, request.body);
    return world.paintOps((request.params as { id: string }).id, body.ops as PaintOp[], request.actor);
  });

  app.patch('/api/maps/:id/tiles', async (request) => {
    const body = parseBody(tilePatchSchema, request.body);
    return world.setTilePatch((request.params as { id: string }).id, body.layer as LayerKey, body.tiles, request.actor);
  });

  // Portals
  app.post('/api/portals', async (request) => {
    const body = parseBody(portalSchema, request.body);
    return world.upsertPortal(body, request.actor);
  });

  app.delete('/api/portals/:id', async (request) => {
    const query = request.query as { confirm?: string };
    return world.deletePortal((request.params as { id: string }).id, queryFlag(query.confirm), request.actor);
  });

  // Validate & Search
  app.get('/api/validate', async (request) => {
    const query = request.query as { mapId?: string };
    return world.validate(query.mapId);
  });

  app.get('/api/search', async (request) => {
    const query = request.query as { q?: string };
    return world.search(query.q ?? '');
  });

  // Snapshots & Logs
  app.get('/api/snapshots', async () => ({ snapshots: world.listSnapshots() }));
  app.post('/api/snapshots', async (request, reply) => {
    const body = parseBody(snapshotSchema, request.body);
    return reply.status(201).send(world.createSnapshot(body.label, 'manual', request.actor));
  });
  app.get('/api/snapshots/:id', async (request) => world.getSnapshot((request.params as { id: string }).id));
  app.post('/api/snapshots/:id/rollback', async (request) => {
    const body = parseBody(rollbackSchema, request.body ?? {});
    return world.rollbackSnapshot((request.params as { id: string }).id, Boolean(body.confirm), request.actor);
  });

  app.get('/api/logs', async (request) => {
    const query = request.query as { limit?: string };
    return { logs: world.listLogs(Number(query.limit ?? 100)) };
  });

  // Keys
  app.get('/api/keys', async () => ({ keys: keys.list() }));
  app.post('/api/keys', async (request, reply) => {
    const body = parseBody(createKeySchema, request.body);
    return reply.status(201).send(keys.create(body));
  });
  app.delete('/api/keys/:id', async (request) => keys.revoke((request.params as { id: string }).id));

  // Static assets
  await app.register(fastifyStatic, {
    root: swaggerDist,
    prefix: '/docs/assets/',
    decorateReply: false,
  });

  if (options.serveStatic !== false && fs.existsSync(webDist)) {
    await app.register(fastifyStatic, {
      root: webDist,
      prefix: '/',
      decorateReply: true,
      setHeaders: (res, filePath) => {
        if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          res.setHeader('cache-control', 'public, max-age=31536000, immutable');
        } else if (filePath.endsWith('.html')) {
          res.setHeader('cache-control', 'no-cache');
        }
      },
    });
    app.get('/', async (_request, reply) => reply.header('cache-control', 'no-cache').sendFile('index.html'));
  }

  return app;
}

export async function listen(app: FastifyInstance, runtime: Runtime): Promise<string> {
  return app.listen({ port: runtime.config.port, host: runtime.config.host });
}
