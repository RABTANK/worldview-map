import { describe, expect, it } from 'vitest';
import { createRuntime } from '../src/runtime.js';
import { buildApp } from '../src/http/app.js';
import { TILE_TYPES } from '../src/shared/tiles.js';
import type { Actor } from '../src/shared/types.js';

const admin: Actor = { keyId: 'test', name: 'tester', scopes: ['read', 'write', 'delete', 'admin'] };

describe('worldview-map v4', () => {
  it('supports empty overworld, tilemap painting, bidirectional portals, and validate', () => {
    const rt = createRuntime({ dbPath: ':memory:' });
    const ow = rt.world.createOverworld({ id: 'world_root', name: '世界总览' }, admin);
    expect(ow.kind).toBe('overworld');
    expect(rt.world.getOverworld().nodes).toHaveLength(0);

    const city = rt.world.createScene(
      { id: 'city_a', name: '银港', width: 20, height: 16, parentMapId: 'world_root', baseTile: 'grass' },
      admin,
    );
    const room = rt.world.createScene(
      { id: 'room_a', name: '门厅', width: 12, height: 10, parentMapId: 'city_a', baseTile: 'floor' },
      admin,
    );

    rt.world.upsertNode({ id: 'n_city', name: '银港', x: 300, y: 200, targetMapId: city.id }, admin);
    rt.world.paintOps(
      city.id,
      [
        { op: 'stroke_rect', layer: 'object', x: 4, y: 4, width: 8, height: 6, tile: 'wall' },
        { op: 'set_tiles', layer: 'object', tiles: [{ x: 7, y: 9, tile: 'door' }] },
      ],
      admin,
    );
    rt.world.paintOps(
      room.id,
      [{ op: 'stroke_rect', layer: 'object', x: 0, y: 0, width: 12, height: 10, tile: 'wall' }],
      admin,
    );
    rt.world.setTilePatch(room.id, 'object', [{ x: 6, y: 9, tile: 'door' }], admin);

    const { portal, returnPortal } = rt.world.upsertPortal(
      {
        sourceMapId: city.id,
        x: 7,
        y: 9,
        kind: 'door',
        label: '进入门厅',
        targetMapId: room.id,
        targetX: 6,
        targetY: 9,
        createReturnPortal: true,
      },
      admin,
    );
    expect(portal.targetMapId).toBe(room.id);
    expect(returnPortal?.targetMapId).toBe(city.id);

    const report = rt.world.validate();
    expect(report.ok).toBe(true);
    expect(report.errors).toBe(0);
    expect(report.warnings).toBe(0);
    expect(TILE_TYPES.length).toBe(34);
  });

  it('exposes public cartographer prompt and tiles over HTTP', async () => {
    const rt = createRuntime({ dbPath: ':memory:' });
    rt.world.createOverworld({ id: 'world_root', name: '世界总览' }, admin);
    const { token } = rt.keys.create({ name: 'editor', scopes: ['read', 'write', 'delete'] });
    const app = await buildApp({ runtime: rt, serveStatic: false });

    const promptRes = await app.inject({ method: 'GET', url: '/api/cartographer/prompt' });
    expect(promptRes.statusCode).toBe(200);
    const body = promptRes.json();
    expect(body.version).toBe('4.0.0');
    expect(body.tiles).toHaveLength(34);
    expect(body.prompt).toContain('制图 AI');

    const unauthRes = await app.inject({ method: 'GET', url: '/api/overworld' });
    expect(unauthRes.statusCode).toBe(401);

    const owRes = await app.inject({
      method: 'GET',
      url: '/api/overworld',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(owRes.statusCode).toBe(200);
    expect(owRes.json().nodes).toHaveLength(0);

    await app.close();
  });

  it('creates a 16384x16384 map with lazy baseTile without materializing millions of cells', () => {
    const rt = createRuntime({ dbPath: ':memory:' });
    rt.world.createOverworld({ id: 'world_root', name: '世界总览' }, admin);
    const huge = rt.world.createScene(
      { id: 'huge_16k', name: '巨型大陆', width: 16384, height: 16384, parentMapId: 'world_root', baseTile: 'grass' },
      admin,
    );
    expect(huge.width).toBe(16384);
    expect(huge.height).toBe(16384);
    expect(huge.baseTile).toBe('grass');
    const sc = rt.world.getScene(huge.id);
    expect(Object.keys(sc.layers.ground)).toHaveLength(0);
    const report = rt.world.validate(huge.id);
    expect(report.ok).toBe(true);
    expect(report.errors).toBe(0);
    expect(report.warnings).toBe(0);
  });
});
