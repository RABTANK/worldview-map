import './style.css';
import { fitCamera, screenToWorld, worldToScreen, type Camera } from '../../src/shared/camera.js';
import { tileKey } from '../../src/shared/tiles.js';
import {
  LAYER_KEYS,
  type EdgeKind,
  type LayerKey,
  type MapScene,
  type MapTreeNode,
  type OverworldNode,
  type OverworldView,
  type Portal,
  type Scope,
  type TileAsset,
  type TileGroupSummary,
} from '../../src/shared/types.js';
import { Api, ApiError } from './api.js';
import { getTileSprite, setOnTileImageReady, syncTileAssets } from './pixel-sprites.js';

const KEY_STORAGE = 'worldview-map-api-key';

const EDGE_COLORS: Record<EdgeKind, { color: string; dash: number[]; width: number }> = {
  road: { color: '#e0b15a', dash: [], width: 3 },
  sea: { color: '#6cb8d6', dash: [8, 6], width: 2.5 },
  trail: { color: '#b58d63', dash: [4, 4], width: 2 },
  rail: { color: '#c4c7d6', dash: [10, 3], width: 2.5 },
  portal: { color: '#b885f2', dash: [3, 5], width: 2 },
};

const canvas = document.querySelector<HTMLCanvasElement>('#map-canvas')!;
const ctx = canvas.getContext('2d')!;
const hint = document.querySelector<HTMLParagraphElement>('#hint')!;
const crumbs = document.querySelector<HTMLElement>('#crumbs')!;
const who = document.querySelector<HTMLElement>('#who')!;
const sceneInfo = document.querySelector<HTMLElement>('#scene-info')!;
const inspector = document.querySelector<HTMLElement>('#inspector')!;
const paletteSection = document.querySelector<HTMLElement>('#palette-section')!;
const paletteBody = document.querySelector<HTMLElement>('#palette-body')!;
const brushToggleBtn = document.querySelector<HTMLButtonElement>('#brush-toggle-btn')!;
const layerTabs = document.querySelector<HTMLElement>('#layer-tabs')!;
const groupTabs = document.querySelector<HTMLElement>('#group-tabs')!;
const tileSearch = document.querySelector<HTMLInputElement>('#tile-search')!;
const brushMeta = document.querySelector<HTMLElement>('#brush-meta')!;
const paletteEl = document.querySelector<HTMLElement>('#palette')!;
const treeEl = document.querySelector<HTMLElement>('#tree')!;
const statusEl = document.querySelector<HTMLElement>('#status')!;

const keyDialog = document.querySelector<HTMLDialogElement>('#key-dialog')!;
const keyInput = document.querySelector<HTMLInputElement>('#key-input')!;
const promptDialog = document.querySelector<HTMLDialogElement>('#prompt-dialog')!;
const promptContent = document.querySelector<HTMLElement>('#prompt-content')!;

const tileDialog = document.querySelector<HTMLDialogElement>('#tile-dialog')!;
const tileForm = document.querySelector<HTMLFormElement>('#tile-form')!;
const tileDialogTitle = document.querySelector<HTMLElement>('#tile-dialog-title')!;
const tileIdInput = document.querySelector<HTMLInputElement>('#tile-id')!;
const tileNameInput = document.querySelector<HTMLInputElement>('#tile-name')!;
const tileGroupInput = document.querySelector<HTMLInputElement>('#tile-group')!;
const tileGroupList = document.querySelector<HTMLDataListElement>('#tile-group-list')!;
const tileDescInput = document.querySelector<HTMLTextAreaElement>('#tile-desc')!;
const tileTagsInput = document.querySelector<HTMLInputElement>('#tile-tags')!;
const tileLayerInput = document.querySelector<HTMLSelectElement>('#tile-layer')!;
const tileColorInput = document.querySelector<HTMLInputElement>('#tile-color')!;
const tileWalkableInput = document.querySelector<HTMLInputElement>('#tile-walkable')!;
const tileFileInput = document.querySelector<HTMLInputElement>('#tile-file')!;
const tileDeleteBtn = document.querySelector<HTMLButtonElement>('#tile-delete-btn')!;

const api = new Api(() => sessionStorage.getItem(KEY_STORAGE) ?? '');

let scopes: Scope[] = [];
let mode: 'overworld' | 'tilemap' = 'overworld';
let overworld: OverworldView | null = null;
let scene: MapScene | null = null;
let treeData: MapTreeNode[] = [];
const backStack: { mode: 'overworld' | 'tilemap'; mapId: string | null }[] = [];

let camera: Camera = { x: 500, y: 350, zoom: 0.9 };
let gridVisible = true;

let selectedNodeId: string | null = null;
let selectedTile: { x: number; y: number } | null = null;
let hoveredNodeId: string | null = null;
let hoveredTile: { x: number; y: number } | null = null;
let hoveredPortal: Portal | null = null;

let activeLayer: LayerKey = 'object';
let activeBrush: string | null = null;
let brushMode = false;
let tileAssets: TileAsset[] = [];
let tileAssetMap = new Map<string, TileAsset>();
let tileAssetsLoaded = false;
let tileGroups: TileGroupSummary[] = [];
let activeGroup = '全部';
let tileSearchQuery = '';
let editingTileId: string | null = null;

// 64x64 spatial chunk index + 1px/tile overview bitmap for 60 FPS on huge maps
const CHUNK_SIZE = 64;
type ChunkTile = { x: number; y: number; tile: string };
let sceneChunks: Record<LayerKey, Map<string, ChunkTile[]>> | null = null;
let sceneOverview: HTMLCanvasElement | null = null;
let sceneChunksRev = -1;
let sceneChunksMapId = '';
let drawRafPending = false;

function tileById(id: string): TileAsset | undefined {
  return tileAssetMap.get(id);
}

function parseRgb(hex: string | undefined): [number, number, number] {
  if (!hex || hex === 'transparent') return [136, 136, 136];
  let body = hex.trim().replace('#', '');
  if (body.length === 3) body = body.split('').map((c) => c + c).join('');
  if (body.length !== 6) return [136, 136, 136];
  const v = Number.parseInt(body, 16);
  if (!Number.isFinite(v)) return [136, 136, 136];
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

function rebuildSceneChunks(): void {
  if (!scene) {
    sceneChunks = null;
    sceneOverview = null;
    sceneChunksMapId = '';
    sceneChunksRev = -1;
    return;
  }
  const built: Record<LayerKey, Map<string, ChunkTile[]>> = {
    ground: new Map(),
    decal: new Map(),
    object: new Map(),
    overhead: new Map(),
  };
  const mw = scene.map.width;
  const mh = scene.map.height;
  const useOverview = mw <= 4096 && mh <= 4096;
  let overview: HTMLCanvasElement | null = null;
  let imgData: ImageData | null = null;
  let opx: Uint8ClampedArray | null = null;
  if (useOverview) {
    overview = document.createElement('canvas');
    overview.width = mw;
    overview.height = mh;
    const octx = overview.getContext('2d')!;
    imgData = octx.createImageData(mw, mh);
    opx = imgData.data;
    const bg = scene.map.baseTile ? parseRgb(tileAssetMap.get(scene.map.baseTile)?.color) : [20, 23, 32];
    for (let i = 0; i < opx.length; i += 4) {
      opx[i] = bg[0];
      opx[i + 1] = bg[1];
      opx[i + 2] = bg[2];
      opx[i + 3] = 255;
    }
  }
  for (const layer of LAYER_KEYS) {
    const data = scene.layers[layer];
    for (const [k, tile] of Object.entries(data)) {
      const comma = k.indexOf(',');
      if (comma === -1) continue;
      const x = Number(k.slice(0, comma));
      const y = Number(k.slice(comma + 1));
      if (x < 0 || y < 0 || x >= mw || y >= mh) continue;
      const cx = Math.floor(x / CHUNK_SIZE);
      const cy = Math.floor(y / CHUNK_SIZE);
      const ck = `${cx},${cy}`;
      let list = built[layer].get(ck);
      if (!list) {
        list = [];
        built[layer].set(ck, list);
      }
      list.push({ x, y, tile });
      if (opx) {
        const asset = tileAssetMap.get(tile);
        if (!asset || asset.color !== 'transparent') {
          const [r, g, b] = parseRgb(asset?.color);
          const idx = (y * mw + x) * 4;
          opx[idx] = r;
          opx[idx + 1] = g;
          opx[idx + 2] = b;
          opx[idx + 3] = 255;
        }
      }
    }
  }
  if (overview && imgData) {
    overview.getContext('2d')!.putImageData(imgData, 0, 0);
  }
  sceneChunks = built;
  sceneOverview = overview;
  sceneChunksMapId = scene.map.id;
  sceneChunksRev = scene.map.revision;
}

function scheduleDraw(): void {
  if (drawRafPending) return;
  drawRafPending = true;
  requestAnimationFrame(() => {
    drawRafPending = false;
    draw();
  });
}

setOnTileImageReady(() => {
  scheduleDraw();
});

let dragging: { type: 'pan' | 'node'; startX: number; startY: number; nodeId?: string; moved: boolean } | null = null;
const activePointers = new Map<number, { x: number; y: number }>();
let pinchPrevDist: number | null = null;

function canWrite(): boolean {
  return scopes.includes('write') || scopes.includes('admin');
}

function setStatus(msg: string, error = false): void {
  statusEl.textContent = msg;
  statusEl.classList.toggle('error', error);
}

function esc(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
}

function viewSize(): { width: number; height: number } {
  const rect = canvas.getBoundingClientRect();
  return { width: rect.width, height: rect.height };
}

function resize(): void {
  const rect = canvas.parentElement!.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.max(1, Math.floor(rect.width * dpr));
  canvas.height = Math.max(1, Math.floor(rect.height * dpr));
  draw();
}

function fit(): void {
  const { width, height } = viewSize();
  if (width < 2 || height < 2) return;
  if (mode === 'overworld' && overworld) {
    if (overworld.nodes.length === 0) {
      camera = fitCamera({ minX: 0, minY: 0, maxX: overworld.map.width, maxY: overworld.map.height }, width, height, 40);
    } else {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const n of overworld.nodes) {
        minX = Math.min(minX, n.x);
        minY = Math.min(minY, n.y);
        maxX = Math.max(maxX, n.x);
        maxY = Math.max(maxY, n.y);
      }
      const pad = 120;
      camera = fitCamera({ minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad }, width, height, 40);
    }
  } else if (mode === 'tilemap' && scene) {
    const ts = scene.map.tileSize;
    camera = fitCamera(
      { minX: 0, minY: 0, maxX: scene.map.width * ts, maxY: scene.map.height * ts },
      width,
      height,
      40,
    );
  }
  draw();
}

function draw(): void {
  const { width, height } = viewSize();
  if (width < 2 || height < 2) return;
  const dpr = canvas.width / width;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.imageSmoothingEnabled = false;

  if (mode === 'overworld') {
    drawOverworld(width, height);
  } else {
    drawTilemap(width, height);
  }
}

function drawOverworld(width: number, height: number): void {
  ctx.fillStyle = '#0c0f16';
  ctx.fillRect(0, 0, width, height);

  if (gridVisible) {
    const step = 100;
    const tl = screenToWorld(camera, width, height, 0, 0);
    const br = screenToWorld(camera, width, height, width, height);
    ctx.strokeStyle = 'rgba(130, 145, 180, 0.1)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = Math.floor(tl.x / step) * step; x <= br.x; x += step) {
      const p = worldToScreen(camera, width, height, x, 0);
      ctx.moveTo(p.x, 0);
      ctx.lineTo(p.x, height);
    }
    for (let y = Math.floor(tl.y / step) * step; y <= br.y; y += step) {
      const p = worldToScreen(camera, width, height, 0, y);
      ctx.moveTo(0, p.y);
      ctx.lineTo(width, p.y);
    }
    ctx.stroke();
  }

  if (!overworld) return;

  if (overworld.nodes.length === 0) {
    ctx.fillStyle = '#7e879d';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '600 18px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText('空白世界总览（0 节点 / 0 地图）', width / 2, height / 2 - 20);
    ctx.font = '13px ui-monospace, monospace';
    ctx.fillStyle = '#5c667d';
    ctx.fillText('AI 可 GET /api/cartographer/prompt 获取制图规范与 34 种像素瓦片字典', width / 2, height / 2 + 12);
    hint.textContent = '空白顶层点线图 · 点击右上角「制图规范」查看 AI 接入说明';
    return;
  }

  const nodeById = new Map(overworld.nodes.map((n) => [n.id, n]));

  // Edges
  for (const edge of overworld.edges) {
    const a = nodeById.get(edge.fromNodeId);
    const b = nodeById.get(edge.toNodeId);
    if (!a || !b) continue;
    const style = EDGE_COLORS[edge.kind] ?? EDGE_COLORS.road;
    ctx.save();
    ctx.strokeStyle = edge.color ?? style.color;
    ctx.lineWidth = style.width;
    ctx.setLineDash(style.dash);
    ctx.beginPath();
    const pa = worldToScreen(camera, width, height, a.x, a.y);
    ctx.moveTo(pa.x, pa.y);
    for (const wp of edge.waypoints) {
      const p = worldToScreen(camera, width, height, wp.x, wp.y);
      ctx.lineTo(p.x, p.y);
    }
    const pb = worldToScreen(camera, width, height, b.x, b.y);
    ctx.lineTo(pb.x, pb.y);
    ctx.stroke();
    ctx.restore();

    if (edge.name) {
      const mid = worldToScreen(camera, width, height, (a.x + b.x) / 2, (a.y + b.y) / 2);
      ctx.font = '11px "PingFang SC", sans-serif';
      ctx.fillStyle = '#c8cedc';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(edge.name, mid.x, mid.y - 8);
    }
  }

  // Nodes
  for (const node of overworld.nodes) {
    const p = worldToScreen(camera, width, height, node.x, node.y);
    const r = Math.max(8, node.size);
    const selected = node.id === selectedNodeId;
    const hovered = node.id === hoveredNodeId;

    if (node.targetMapId) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, r + 5, 0, Math.PI * 2);
      ctx.strokeStyle = selected || hovered ? '#6bc4ad' : 'rgba(107, 196, 173, 0.35)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fillStyle = node.color;
    ctx.fill();
    ctx.strokeStyle = selected ? '#ffffff' : hovered ? '#e0b15a' : '#0b0d14';
    ctx.lineWidth = selected ? 3 : 2;
    ctx.stroke();

    ctx.font = 'bold 13px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.strokeStyle = 'rgba(11, 13, 20, 0.9)';
    ctx.lineWidth = 3;
    ctx.strokeText(node.name, p.x, p.y + r + 5);
    ctx.fillStyle = '#eef0f5';
    ctx.fillText(node.name, p.x, p.y + r + 5);
  }

  hint.textContent = '点线图 · 点击节点查看 · 双击带绿圈节点进入像素 RPG 地图 · 拖空白平移 / 滚轮缩放';
}

function drawTilemap(width: number, height: number): void {
  ctx.fillStyle = '#090b10';
  ctx.fillRect(0, 0, width, height);
  if (!scene) return;
  if (!sceneChunks || sceneChunksMapId !== scene.map.id || sceneChunksRev !== scene.map.revision) {
    rebuildSceneChunks();
  }

  const ts = scene.map.tileSize;
  const scaledTs = ts * camera.zoom;
  const { width: mapW, height: mapH } = scene.map;

  // Map frame backdrop
  const tl = worldToScreen(camera, width, height, 0, 0);
  const br = worldToScreen(camera, width, height, mapW * ts, mapH * ts);
  ctx.fillStyle = '#141720';
  ctx.fillRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);
  ctx.strokeStyle = '#3c4359';
  ctx.lineWidth = 1;
  ctx.strokeRect(tl.x - 0.5, tl.y - 0.5, br.x - tl.x + 1, br.y - tl.y + 1);

  // Visible tile range (viewport culling)
  const worldTL = screenToWorld(camera, width, height, 0, 0);
  const worldBR = screenToWorld(camera, width, height, width, height);
  const minTx = Math.max(0, Math.floor(worldTL.x / ts) - 1);
  const maxTx = Math.min(mapW - 1, Math.ceil(worldBR.x / ts) + 1);
  const minTy = Math.max(0, Math.floor(worldTL.y / ts) - 1);
  const maxTy = Math.min(mapH - 1, Math.ceil(worldBR.y / ts) + 1);

  ctx.imageSmoothingEnabled = false;

  // Fast path: zoomed-out overview bitmap (1 drawImage call instead of 340k!)
  if (scaledTs < 4 && sceneOverview) {
    ctx.drawImage(
      sceneOverview,
      Math.round(tl.x),
      Math.round(tl.y),
      Math.max(1, Math.ceil(br.x - tl.x)),
      Math.max(1, Math.ceil(br.y - tl.y)),
    );
  } else {
    // Lazy baseTile rendering (avoids materializing millions of cells on 16k maps)
    if (scene.map.baseTile && maxTx >= minTx && maxTy >= minTy) {
      const baseAsset = tileById(scene.map.baseTile);
      if (scaledTs < 3) {
        ctx.fillStyle = baseAsset?.color && baseAsset.color !== 'transparent' ? baseAsset.color : '#2a4a2a';
        ctx.fillRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);
      } else {
        const sprite = getTileSprite(scene.map.baseTile, baseAsset?.color);
        const drawW = Math.ceil(scaledTs);
        const drawH = Math.ceil(scaledTs);
        for (let y = minTy; y <= maxTy; y++) {
          const py = Math.round(worldToScreen(camera, width, height, 0, y * ts).y);
          for (let x = minTx; x <= maxTx; x++) {
            const px = Math.round(worldToScreen(camera, width, height, x * ts, 0).x);
            ctx.drawImage(sprite, px, py, drawW, drawH);
          }
        }
      }
    }

    // Only traverse visible 64x64 chunks
    const minCx = Math.floor(minTx / CHUNK_SIZE);
    const maxCx = Math.floor(maxTx / CHUNK_SIZE);
    const minCy = Math.floor(minTy / CHUNK_SIZE);
    const maxCy = Math.floor(maxTy / CHUNK_SIZE);
    const drawW = Math.max(1, Math.ceil(scaledTs));
    const drawH = Math.max(1, Math.ceil(scaledTs));

    if (sceneChunks && maxTx >= minTx && maxTy >= minTy) {
      for (const layer of LAYER_KEYS) {
        const layerChunks = sceneChunks[layer];
        for (let cy = minCy; cy <= maxCy; cy++) {
          for (let cx = minCx; cx <= maxCx; cx++) {
            const list = layerChunks.get(`${cx},${cy}`);
            if (!list) continue;
            for (const entry of list) {
              if (entry.x < minTx || entry.x > maxTx || entry.y < minTy || entry.y > maxTy) continue;
              const pos = worldToScreen(camera, width, height, entry.x * ts, entry.y * ts);
              const asset = tileAssetMap.get(entry.tile);
              if (scaledTs < 2.5) {
                ctx.fillStyle = asset?.color || '#888888';
                ctx.fillRect(Math.round(pos.x), Math.round(pos.y), drawW, drawH);
              } else {
                const sprite = getTileSprite(entry.tile, asset?.color);
                ctx.drawImage(sprite, Math.round(pos.x), Math.round(pos.y), drawW, drawH);
              }
            }
          }
        }
      }
    }
  }

  if (gridVisible && scaledTs >= 8 && (maxTx - minTx) <= 200 && (maxTy - minTy) <= 200) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = minTx; x <= maxTx + 1; x++) {
      const p = worldToScreen(camera, width, height, x * ts, 0);
      ctx.moveTo(p.x, Math.max(tl.y, 0));
      ctx.lineTo(p.x, Math.min(br.y, height));
    }
    for (let y = minTy; y <= maxTy + 1; y++) {
      const p = worldToScreen(camera, width, height, 0, y * ts);
      ctx.moveTo(Math.max(tl.x, 0), p.y);
      ctx.lineTo(Math.min(br.x, width), p.y);
    }
    ctx.stroke();
  }

  // Portal highlights
  for (const portal of scene.portals) {
    const p = worldToScreen(camera, width, height, portal.x * ts, portal.y * ts);
    const pw = portal.width * scaledTs;
    const ph = portal.height * scaledTs;
    const active = hoveredPortal?.id === portal.id;
    ctx.save();
    ctx.strokeStyle = portal.targetMapId ? (active ? '#ffe88a' : '#6bc4ad') : '#e07a5f';
    ctx.fillStyle = portal.targetMapId ? 'rgba(107, 196, 173, 0.18)' : 'rgba(224, 122, 95, 0.18)';
    ctx.lineWidth = active ? 3 : 2;
    ctx.fillRect(p.x, p.y, pw, ph);
    ctx.strokeRect(p.x + 1, p.y + 1, pw - 2, ph - 2);
    if (portal.label && (active || scaledTs >= 18)) {
      ctx.font = 'bold 11px "PingFang SC", sans-serif';
      const tw = ctx.measureText(portal.label).width;
      const lx = p.x + pw / 2;
      const ly = p.y - 10;
      ctx.fillStyle = 'rgba(12, 15, 22, 0.88)';
      ctx.fillRect(lx - tw / 2 - 4, ly - 8, tw + 8, 16);
      ctx.fillStyle = '#eef0f5';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(portal.label, lx, ly);
    }
    ctx.restore();
  }

  // Hover / selected tile
  if (hoveredTile) {
    const p = worldToScreen(camera, width, height, hoveredTile.x * ts, hoveredTile.y * ts);
    ctx.strokeStyle = activeBrush ? '#e0b15a' : '#6bc4ad';
    ctx.lineWidth = 2;
    ctx.strokeRect(p.x, p.y, scaledTs, scaledTs);
  }
  if (selectedTile) {
    const p = worldToScreen(camera, width, height, selectedTile.x * ts, selectedTile.y * ts);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.strokeRect(p.x + 1, p.y + 1, scaledTs - 2, scaledTs - 2);
  }

  hint.textContent = hoveredPortal
    ? `门：${hoveredPortal.label || hoveredPortal.kind}${hoveredPortal.targetMapId ? '（点击进入）' : '（未连接目标）'}`
    : activeBrush
      ? `画笔：${tileById(activeBrush)?.name ?? activeBrush}（${activeLayer} 层） · 点击落子 · 再点当前画笔取消`
      : '像素 RPG 地图 · 点击带边框的门进入下一层 · 拖空白平移 / 滚轮缩放';
}

function renderCrumbs(): void {
  crumbs.replaceChildren();
  const rootBtn = document.createElement('button');
  rootBtn.type = 'button';
  rootBtn.textContent = overworld?.map.name || '世界总览';
  rootBtn.classList.toggle('active', mode === 'overworld');
  rootBtn.addEventListener('click', () => {
    void openOverworld(true);
  });
  crumbs.append(rootBtn);

  if (mode === 'tilemap' && scene) {
    for (const c of scene.breadcrumb) {
      if (c.kind === 'overworld') continue;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = c.name;
      btn.classList.toggle('active', c.id === scene.map.id);
      btn.addEventListener('click', () => {
        void openScene(c.id, true);
      });
      crumbs.append(btn);
    }
  }
}

function renderSceneInfo(): void {
  if (mode === 'overworld' && overworld) {
    sceneInfo.innerHTML = `<strong>${esc(overworld.map.name)}</strong>点线缩略图 · ${overworld.nodes.length} 节点 · ${overworld.edges.length} 连线`;
  } else if (mode === 'tilemap' && scene) {
    sceneInfo.innerHTML = `<strong>${esc(scene.map.name)}</strong>${scene.map.width}×${scene.map.height} 像素格 · ${scene.portals.length} 扇门 · rev ${scene.map.revision}`;
  } else {
    sceneInfo.textContent = '未加载';
  }
}

function renderTree(): void {
  treeEl.replaceChildren();
  const renderNode = (node: MapTreeNode, depth: number) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tree-item';
    btn.style.paddingLeft = `${0.6 + depth * 0.8}rem`;
    const active = (mode === 'overworld' && node.kind === 'overworld') || (mode === 'tilemap' && scene?.map.id === node.id);
    if (active) btn.classList.add('active');
    btn.innerHTML = `<span>${esc(node.name)}</span><small>${node.kind === 'overworld' ? '点线图' : `${node.width}×${node.height}`}</small>`;
    btn.addEventListener('click', () => {
      if (node.kind === 'overworld') void openOverworld(true);
      else void openScene(node.id, true);
    });
    treeEl.append(btn);
    for (const child of node.children) renderNode(child, depth + 1);
  };
  for (const r of treeData) renderNode(r, 0);
}

function syncModePill(): void {
  const pill = document.querySelector<HTMLButtonElement>('#m-mode-pill');
  if (!pill) return;
  if (mode === 'tilemap' && brushMode) {
    const name = activeBrush ? tileById(activeBrush)?.name ?? activeBrush : '未选砖块';
    pill.textContent = `画笔：${name}`;
    pill.classList.add('painting');
  } else {
    pill.textContent = '浏览模式';
    pill.classList.remove('painting');
  }
}

function renderPalette(): void {
  syncModePill();
  paletteSection.hidden = mode !== 'tilemap' || !canWrite();
  if (paletteSection.hidden) return;
  brushToggleBtn.textContent = brushMode ? '关闭画笔' : '开启画笔';
  brushToggleBtn.classList.toggle('active', brushMode);
  paletteBody.hidden = !brushMode;
  if (!brushMode) return;

  layerTabs.replaceChildren();
  for (const l of LAYER_KEYS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = l;
    btn.classList.toggle('active', activeLayer === l);
    btn.addEventListener('click', () => {
      activeLayer = l;
      renderPalette();
    });
    layerTabs.append(btn);
  }

  // Group tabs
  groupTabs.replaceChildren();
  const groups = [{ group: '全部', count: tileAssets.length }, ...tileGroups];
  if (activeGroup !== '全部' && !tileGroups.some((g) => g.group === activeGroup)) {
    activeGroup = '全部';
  }
  for (const g of groups) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = `${g.group} (${g.count})`;
    btn.classList.toggle('active', activeGroup === g.group);
    btn.addEventListener('click', () => {
      activeGroup = g.group;
      renderPalette();
    });
    groupTabs.append(btn);
  }

  // Selected brush metadata card
  const selectedAsset = activeBrush ? tileById(activeBrush) : undefined;
  if (selectedAsset) {
    brushMeta.hidden = false;
    const tagsHtml = selectedAsset.tags.map((t) => `<span class="tag-chip">#${esc(t)}</span>`).join('');
    brushMeta.innerHTML = `<div class="row" style="justify-content:space-between;margin:0 0 0.2rem;"><strong>${esc(selectedAsset.name)} <code>${esc(selectedAsset.id)}</code></strong><button type="button" id="edit-brush-btn" style="padding:0.15rem 0.45rem;font-size:0.72rem;">编辑</button></div><div>分组：${esc(selectedAsset.group)} · ${selectedAsset.walkable ? '可通行' : '阻挡'} · 默认 ${esc(selectedAsset.defaultLayer)}${selectedAsset.hasImage ? ' · 自定义图' : ''}</div><div>${esc(selectedAsset.description || '无描述')}</div><div>${tagsHtml}</div>`;
    brushMeta.querySelector('#edit-brush-btn')?.addEventListener('click', () => openTileDialog(selectedAsset));
  } else {
    brushMeta.hidden = true;
    brushMeta.innerHTML = '';
  }

  // Filtered tiles
  const q = tileSearchQuery.trim().toLowerCase();
  const filtered = tileAssets.filter((t) => {
    if (activeGroup !== '全部' && t.group !== activeGroup) return false;
    if (!q) return true;
    return (
      t.id.toLowerCase().includes(q) ||
      t.name.toLowerCase().includes(q) ||
      t.group.toLowerCase().includes(q) ||
      t.description.toLowerCase().includes(q) ||
      t.tags.some((tag) => tag.toLowerCase().includes(q))
    );
  });

  paletteEl.replaceChildren();
  const MAX_VISIBLE_PALETTE = activeGroup === '全部' && !q ? 120 : 1200;
  const shown = filtered.slice(0, MAX_VISIBLE_PALETTE);
  for (const asset of shown) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'swatch';
    btn.title = `${asset.name} (${asset.id})\n分组：${asset.group}\n${asset.description || ''}${asset.tags.length ? '\n标签：' + asset.tags.join(', ') : ''}`;
    if (activeBrush === asset.id) btn.classList.add('active');
    const icon = document.createElement('canvas');
    icon.width = 16;
    icon.height = 16;
    icon.getContext('2d')!.drawImage(getTileSprite(asset.id, asset.color), 0, 0, 16, 16);
    const label = document.createElement('span');
    label.textContent = asset.name;
    btn.append(icon, label);
    btn.addEventListener('click', () => {
      activeBrush = activeBrush === asset.id ? null : asset.id;
      if (activeBrush) activeLayer = asset.defaultLayer;
      renderPalette();
      draw();
    });
    paletteEl.append(btn);
  }
  if (filtered.length > shown.length) {
    const note = document.createElement('p');
    note.className = 'muted';
    note.style.gridColumn = '1 / -1';
    note.style.margin = '0.35rem 0 0';
    note.textContent = `当前仅显示前 ${shown.length} / ${filtered.length} 个砖块，请点上方分组或输入关键词筛选。`;
    paletteEl.append(note);
  }
}

function openTileDialog(asset?: TileAsset): void {
  editingTileId = asset?.id ?? null;
  tileDialogTitle.textContent = asset ? `编辑砖块：${asset.name}` : '上传新像素砖块';
  tileIdInput.value = asset?.id ?? '';
  tileIdInput.readOnly = Boolean(asset);
  tileNameInput.value = asset?.name ?? '';
  tileGroupInput.value = asset?.group ?? (activeGroup !== '全部' ? activeGroup : '自定义');
  tileDescInput.value = asset?.description ?? '';
  tileTagsInput.value = asset?.tags.join(', ') ?? '';
  tileLayerInput.value = asset?.defaultLayer ?? 'object';
  tileColorInput.value = asset?.color && asset.color.startsWith('#') ? asset.color : '#6b7280';
  tileWalkableInput.checked = asset?.walkable ?? true;
  tileFileInput.value = '';
  tileDeleteBtn.hidden = !asset || (!asset.overridden && asset.builtin);
  tileDeleteBtn.textContent = asset?.builtin ? '还原默认' : '删除砖块';

  tileGroupList.replaceChildren();
  for (const g of tileGroups) {
    const opt = document.createElement('option');
    opt.value = g.group;
    tileGroupList.append(opt);
  }
  tileDialog.showModal();
}

function renderInspector(): void {
  inspector.replaceChildren();
  if (mode === 'overworld') {
    const node = overworld?.nodes.find((n) => n.id === selectedNodeId) ?? null;
    if (!node) {
      const p = document.createElement('p');
      p.className = 'muted';
      p.textContent = canWrite()
        ? '点击节点查看详情；或新建一个顶层节点 / 让制图 AI 绘制定稿。'
        : '点击节点查看详情；双击已绑定地图的节点可进入。';
      inspector.append(p);
      if (canWrite()) {
        const addBtn = document.createElement('button');
        addBtn.type = 'button';
        addBtn.className = 'primary';
        addBtn.textContent = '新建节点';
        addBtn.addEventListener('click', async () => {
          const name = prompt('节点名称：');
          if (!name) return;
          const x = Math.round(camera.x);
          const y = Math.round(camera.y);
          const created = await api.upsertNode({ name, x, y, kind: 'city' });
          selectedNodeId = created.id;
          await reload();
          setStatus(`已创建节点「${name}」`);
        });
        inspector.append(addBtn);
      }
      return;
    }

    const box = document.createElement('div');
    box.className = 'info-box';
    box.innerHTML = `<strong>${esc(node.name)}</strong>类型：${node.kind} · 坐标：(${Math.round(node.x)}, ${Math.round(node.y)})<br/>${esc(node.description || '无描述')}`;
    inspector.append(box);

    const row = document.createElement('div');
    row.className = 'row';
    if (node.targetMapId) {
      const enterBtn = document.createElement('button');
      enterBtn.type = 'button';
      enterBtn.className = 'primary';
      enterBtn.textContent = '进入像素地图';
      enterBtn.addEventListener('click', () => void openScene(node.targetMapId!, true));
      row.append(enterBtn);
    } else if (canWrite()) {
      const mkBtn = document.createElement('button');
      mkBtn.type = 'button';
      mkBtn.className = 'primary';
      mkBtn.textContent = '创建并绑定像素地图';
      mkBtn.addEventListener('click', async () => {
        const created = await api.createScene({
          name: node.name,
          width: 24,
          height: 18,
          parentMapId: overworld!.map.id,
          baseTile: 'grass',
        });
        await api.upsertNode({ ...node, targetMapId: created.id });
        await reload();
        await openScene(created.id, true);
        setStatus(`已创建并进入「${node.name}」`);
      });
      row.append(mkBtn);
    }
    if (canWrite()) {
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.textContent = '删除节点';
      delBtn.addEventListener('click', async () => {
        if (!confirm(`确认删除节点「${node.name}」？`)) return;
        await api.deleteNode(node.id);
        selectedNodeId = null;
        await reload();
        setStatus('已删除节点');
      });
      row.append(delBtn);
    }
    inspector.append(row);
  } else if (mode === 'tilemap' && scene) {
    if (!selectedTile) {
      const p = document.createElement('p');
      p.className = 'muted';
      p.textContent = '点击格子查看图层或门；直接点击带绿框的门即可进入目标地图。';
      inspector.append(p);
      return;
    }
    const k = tileKey(selectedTile.x, selectedTile.y);
    const portal = scene.portals.find(
      (pt) => selectedTile!.x >= pt.x && selectedTile!.x < pt.x + pt.width && selectedTile!.y >= pt.y && selectedTile!.y < pt.y + pt.height,
    );
    const info = document.createElement('div');
    info.className = 'info-box';
    const layerSummary = LAYER_KEYS.map((l) => `${l}: ${scene!.layers[l][k] ?? '—'}`).join(' · ');
    info.innerHTML = `<strong>格子 (${selectedTile.x}, ${selectedTile.y})</strong>${esc(layerSummary)}`;
    inspector.append(info);

    const row = document.createElement('div');
    row.className = 'row';
    if (portal?.targetMapId) {
      const enter = document.createElement('button');
      enter.type = 'button';
      enter.className = 'primary';
      enter.textContent = `进入：${portal.label || portal.targetMapId}`;
      enter.addEventListener('click', () => void openScene(portal.targetMapId!, true));
      row.append(enter);
    }
    if (portal && canWrite()) {
      const del = document.createElement('button');
      del.type = 'button';
      del.textContent = '删门';
      del.addEventListener('click', async () => {
        await api.deletePortal(portal.id);
        await reload();
        setStatus('已删除门');
      });
      row.append(del);
    }
    if (!portal && canWrite()) {
      const addPortal = document.createElement('button');
      addPortal.type = 'button';
      addPortal.textContent = '在此设门并建新层';
      addPortal.addEventListener('click', async () => {
        const name = prompt('门通往的新场景名称：');
        if (!name) return;
        const target = await api.createScene({
          name,
          width: 16,
          height: 12,
          parentMapId: scene!.map.id,
          baseTile: 'floor',
        });
        await api.upsertPortal({
          sourceMapId: scene!.map.id,
          x: selectedTile!.x,
          y: selectedTile!.y,
          kind: 'door',
          label: `进入${name}`,
          targetMapId: target.id,
          targetX: Math.floor(target.width / 2),
          targetY: target.height - 2,
          createReturnPortal: true,
        });
        await reload();
        setStatus(`已创建双向门 -> ${name}`);
      });
      row.append(addPortal);
    }
    inspector.append(row);
  }
}

async function reload(forceReloadTiles = false): Promise<void> {
  const [ow, tr, tl] = await Promise.all([
    api.overworld(),
    api.tree(),
    forceReloadTiles || !tileAssetsLoaded ? api.tiles() : Promise.resolve(null),
  ]);
  overworld = ow;
  treeData = tr.tree;
  if (tl) {
    tileAssets = tl.tiles;
    tileAssetMap = new Map(tileAssets.map((t) => [t.id, t]));
    tileGroups = tl.groups;
    tileAssetsLoaded = true;
    syncTileAssets(tileAssets);
  }
  if (mode === 'tilemap' && scene) {
    scene = await api.scene(scene.map.id);
    rebuildSceneChunks();
  }
  renderCrumbs();
  renderSceneInfo();
  renderTree();
  renderPalette();
  renderInspector();
  draw();
}

async function openOverworld(pushHistory: boolean): Promise<void> {
  if (pushHistory && mode === 'tilemap' && scene) {
    backStack.push({ mode: 'tilemap', mapId: scene.map.id });
  }
  mode = 'overworld';
  selectedTile = null;
  hoveredPortal = null;
  activeBrush = null;
  await reload();
  fit();
}

async function openScene(mapId: string, pushHistory: boolean): Promise<void> {
  if (pushHistory) {
    backStack.push({ mode, mapId: scene?.map.id ?? null });
  }
  const [nextScene, tl] = await Promise.all([
    api.scene(mapId),
    !tileAssetsLoaded ? api.tiles() : Promise.resolve(null),
  ]);
  if (tl) {
    tileAssets = tl.tiles;
    tileAssetMap = new Map(tileAssets.map((t) => [t.id, t]));
    tileGroups = tl.groups;
    tileAssetsLoaded = true;
    syncTileAssets(tileAssets);
  }
  scene = nextScene;
  mode = 'tilemap';
  selectedNodeId = null;
  selectedTile = null;
  activeBrush = null;
  brushMode = false;
  rebuildSceneChunks();
  renderCrumbs();
  renderSceneInfo();
  renderTree();
  renderPalette();
  renderInspector();
  fit();
}

function findNodeAt(sx: number, sy: number): OverworldNode | null {
  if (!overworld) return null;
  const { width, height } = viewSize();
  for (let i = overworld.nodes.length - 1; i >= 0; i--) {
    const n = overworld.nodes[i];
    const p = worldToScreen(camera, width, height, n.x, n.y);
    if (Math.hypot(p.x - sx, p.y - sy) <= Math.max(12, n.size + 4)) return n;
  }
  return null;
}

function findTileAt(sx: number, sy: number): { x: number; y: number } | null {
  if (!scene) return null;
  const { width, height } = viewSize();
  const w = screenToWorld(camera, width, height, sx, sy);
  const ts = scene.map.tileSize;
  const x = Math.floor(w.x / ts);
  const y = Math.floor(w.y / ts);
  if (x < 0 || y < 0 || x >= scene.map.width || y >= scene.map.height) return null;
  return { x, y };
}

function findPortalAt(tile: { x: number; y: number } | null): Portal | null {
  if (!scene || !tile) return null;
  return (
    scene.portals.find(
      (pt) => tile.x >= pt.x && tile.x < pt.x + pt.width && tile.y >= pt.y && tile.y < pt.y + pt.height,
    ) ?? null
  );
}

canvas.addEventListener('pointerdown', (e) => {
  const rect = canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left;
  const sy = e.clientY - rect.top;
  activePointers.set(e.pointerId, { x: sx, y: sy });
  canvas.setPointerCapture(e.pointerId);
  if (activePointers.size === 2) {
    const pts = [...activePointers.values()];
    pinchPrevDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    dragging = null;
    return;
  }
  if (mode === 'overworld') {
    const node = findNodeAt(sx, sy);
    if (node && canWrite()) {
      dragging = { type: 'node', startX: sx, startY: sy, nodeId: node.id, moved: false };
    } else {
      dragging = { type: 'pan', startX: sx, startY: sy, moved: false };
    }
  } else {
    dragging = { type: 'pan', startX: sx, startY: sy, moved: false };
  }
});

canvas.addEventListener('pointermove', (e) => {
  const rect = canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left;
  const sy = e.clientY - rect.top;
  const { width, height } = viewSize();

  if (activePointers.has(e.pointerId)) {
    activePointers.set(e.pointerId, { x: sx, y: sy });
  }
  if (activePointers.size === 2) {
    const pts = [...activePointers.values()];
    const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    const midX = (pts[0].x + pts[1].x) / 2;
    const midY = (pts[0].y + pts[1].y) / 2;
    if (pinchPrevDist && dist > 10) {
      const before = screenToWorld(camera, width, height, midX, midY);
      const factor = dist / pinchPrevDist;
      camera.zoom = Math.max(0.005, Math.min(8, camera.zoom * factor));
      const after = screenToWorld(camera, width, height, midX, midY);
      camera.x += before.x - after.x;
      camera.y += before.y - after.y;
      scheduleDraw();
    }
    pinchPrevDist = dist;
    return;
  }

  if (dragging) {
    const dx = sx - dragging.startX;
    const dy = sy - dragging.startY;
    if (Math.abs(dx) + Math.abs(dy) > 3) dragging.moved = true;
    dragging.startX = sx;
    dragging.startY = sy;
    if (dragging.type === 'pan') {
      camera.x -= dx / camera.zoom;
      camera.y -= dy / camera.zoom;
      scheduleDraw();
    } else if (dragging.type === 'node' && dragging.nodeId && overworld) {
      const node = overworld.nodes.find((n) => n.id === dragging!.nodeId);
      if (node) {
        node.x += dx / camera.zoom;
        node.y += dy / camera.zoom;
        scheduleDraw();
      }
    }
    return;
  }

  if (mode === 'overworld') {
    const node = findNodeAt(sx, sy);
    const next = node?.id ?? null;
    if (next !== hoveredNodeId) {
      hoveredNodeId = next;
      canvas.style.cursor = node ? 'pointer' : 'grab';
      draw();
    }
  } else {
    const tile = findTileAt(sx, sy);
    hoveredTile = tile;
    hoveredPortal = findPortalAt(tile);
    canvas.style.cursor = hoveredPortal?.targetMapId ? 'pointer' : activeBrush ? 'crosshair' : 'grab';
    if (width > 0 && height > 0) scheduleDraw();
  }
});

canvas.addEventListener('pointercancel', (e) => {
  activePointers.delete(e.pointerId);
  if (activePointers.size < 2) pinchPrevDist = null;
  dragging = null;
});

canvas.addEventListener('pointerup', async (e) => {
  activePointers.delete(e.pointerId);
  if (activePointers.size < 2) pinchPrevDist = null;
  if (!dragging) return;
  const wasDrag = dragging;
  dragging = null;
  const rect = canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left;
  const sy = e.clientY - rect.top;

  if (wasDrag.type === 'node' && wasDrag.moved && wasDrag.nodeId && overworld) {
    const node = overworld.nodes.find((n) => n.id === wasDrag.nodeId);
    if (node) {
      await api.upsertNode({ ...node, x: Math.round(node.x), y: Math.round(node.y) });
      setStatus(`已移动「${node.name}」`);
    }
    return;
  }

  if (wasDrag.moved) return;

  if (mode === 'overworld') {
    const node = findNodeAt(sx, sy);
    selectedNodeId = node?.id ?? null;
    renderInspector();
    draw();
  } else if (scene) {
    const tile = findTileAt(sx, sy);
    if (!tile) return;
    if (brushMode && activeBrush && canWrite()) {
      await api.patchTiles(scene.map.id, activeLayer, [{ x: tile.x, y: tile.y, tile: activeBrush }]);
      if (activeBrush === 'void') delete scene.layers[activeLayer][tileKey(tile.x, tile.y)];
      else scene.layers[activeLayer][tileKey(tile.x, tile.y)] = activeBrush;
      rebuildSceneChunks();
      draw();
      setStatus(`已写入 (${tile.x},${tile.y}) ${tileById(activeBrush)?.name ?? activeBrush}`);
      return;
    }
    const portal = findPortalAt(tile);
    if (portal?.targetMapId) {
      await openScene(portal.targetMapId, true);
      setStatus(`进入「${scene.map.name}」`);
      return;
    }
    selectedTile = tile;
    renderInspector();
    draw();
  }
});

canvas.addEventListener('dblclick', (e) => {
  if (mode !== 'overworld') return;
  const rect = canvas.getBoundingClientRect();
  const node = findNodeAt(e.clientX - rect.left, e.clientY - rect.top);
  if (node?.targetMapId) {
    void openScene(node.targetMapId, true);
  }
});

canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    const { width, height } = viewSize();
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const before = screenToWorld(camera, width, height, sx, sy);
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    camera.zoom = Math.max(0.005, Math.min(8, camera.zoom * factor));
    const after = screenToWorld(camera, width, height, sx, sy);
    camera.x += before.x - after.x;
    camera.y += before.y - after.y;
    scheduleDraw();
  },
  { passive: false },
);

document.querySelector('#back-btn')!.addEventListener('click', () => {
  const prev = backStack.pop();
  if (!prev || prev.mode === 'overworld') {
    void openOverworld(false);
  } else if (prev.mapId) {
    void openScene(prev.mapId, false);
  }
});

document.querySelector('#refresh-btn')!.addEventListener('click', () => {
  void reload(true).then(() => setStatus('已刷新'));
});

document.querySelector('#fit-btn')!.addEventListener('click', fit);
document.querySelector('#zoom-in')!.addEventListener('click', () => {
  camera.zoom = Math.min(8, camera.zoom * 1.2);
  draw();
});
document.querySelector('#zoom-out')!.addEventListener('click', () => {
  camera.zoom = Math.max(0.005, camera.zoom / 1.2);
  draw();
});
document.querySelector('#grid-btn')!.addEventListener('click', () => {
  gridVisible = !gridVisible;
  draw();
});
document.querySelector('#validate-btn')!.addEventListener('click', async () => {
  const report = await api.validate();
  if (report.ok && report.warnings === 0) {
    setStatus('体检通过：0 错误，0 警告');
  } else {
    const lines = report.issues.slice(0, 8).map((i) => `[${i.severity}] ${i.message}`).join('\n');
    setStatus(`体检：${report.errors} 错误，${report.warnings} 警告\n${lines}`, report.errors > 0);
  }
});

document.querySelector('#prompt-btn')!.addEventListener('click', async () => {
  const res = await api.prompt();
  promptContent.textContent = res.prompt;
  promptDialog.showModal();
});
document.querySelector('#close-prompt-btn')!.addEventListener('click', () => promptDialog.close());
document.querySelector('#copy-prompt-btn')!.addEventListener('click', async () => {
  await navigator.clipboard.writeText(promptContent.textContent ?? '');
  setStatus('已复制制图 AI 提示词');
});

document.querySelector('#panel-toggle-btn')?.addEventListener('click', () => {
  document.body.classList.toggle('panel-open');
});
document.querySelector('#m-close-panel')?.addEventListener('click', () => {
  document.body.classList.remove('panel-open');
});
document.querySelector('#sheet-handle')?.addEventListener('click', () => {
  document.body.classList.remove('panel-open');
});
document.querySelector('#m-zoom-in')?.addEventListener('click', () => {
  camera.zoom = Math.min(8, camera.zoom * 1.25);
  draw();
});
document.querySelector('#m-zoom-out')?.addEventListener('click', () => {
  camera.zoom = Math.max(0.005, camera.zoom / 1.25);
  draw();
});
document.querySelector('#m-fit')?.addEventListener('click', fit);
document.querySelector('#m-mode-pill')?.addEventListener('click', () => {
  if (mode === 'tilemap' && canWrite()) {
    document.body.classList.add('panel-open');
    if (!brushMode) {
      brushMode = true;
      renderPalette();
      draw();
    }
  } else {
    document.body.classList.toggle('panel-open');
  }
});
document.querySelector('#m-refresh')?.addEventListener('click', () => {
  void reload(true).then(() => setStatus('已刷新'));
});
document.querySelector('#m-grid')?.addEventListener('click', () => {
  gridVisible = !gridVisible;
  draw();
});
document.querySelector('#m-validate')?.addEventListener('click', () => {
  document.querySelector<HTMLButtonElement>('#validate-btn')?.click();
});
document.querySelector('#m-prompt')?.addEventListener('click', () => {
  document.querySelector<HTMLButtonElement>('#prompt-btn')?.click();
});
document.querySelector('#m-key')?.addEventListener('click', () => {
  document.querySelector<HTMLButtonElement>('#key-btn')?.click();
});

document.querySelector('#key-btn')!.addEventListener('click', () => {
  keyInput.value = sessionStorage.getItem(KEY_STORAGE) ?? '';
  keyDialog.showModal();
});
document.querySelector('#key-close')!.addEventListener('click', () => keyDialog.close());
document.querySelector('#key-clear')!.addEventListener('click', () => {
  sessionStorage.removeItem(KEY_STORAGE);
  scopes = [];
  keyDialog.close();
  setStatus('已清除访问密码');
});
document.querySelector('#key-form')!.addEventListener('submit', async () => {
  sessionStorage.setItem(KEY_STORAGE, keyInput.value.trim());
  await boot();
});

brushToggleBtn.addEventListener('click', () => {
  brushMode = !brushMode;
  if (!brushMode) activeBrush = null;
  renderPalette();
  draw();
});

tileSearch.addEventListener('input', () => {
  tileSearchQuery = tileSearch.value;
  renderPalette();
});
document.querySelector('#add-tile-btn')!.addEventListener('click', () => openTileDialog());
document.querySelector('#tile-cancel-btn')!.addEventListener('click', () => tileDialog.close());
tileDeleteBtn.addEventListener('click', async () => {
  if (!editingTileId) return;
  if (!confirm(`确认删除/还原砖块「${editingTileId}」？`)) return;
  try {
    await api.deleteTile(editingTileId);
    tileDialog.close();
    await reload(true);
    setStatus(`已处理砖块 ${editingTileId}`);
  } catch (error) {
    setStatus(error instanceof Error ? error.message : '操作失败', true);
  }
});
tileForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    let imageBase64: string | undefined;
    const file = tileFileInput.files?.[0];
    if (file) {
      imageBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('读取图片失败'));
        reader.readAsDataURL(file);
      });
    }
    const tags = tileTagsInput.value
      .split(/[,，]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const saved = await api.upsertTile({
      id: tileIdInput.value.trim().toLowerCase(),
      name: tileNameInput.value.trim(),
      group: tileGroupInput.value.trim(),
      description: tileDescInput.value.trim(),
      tags,
      defaultLayer: tileLayerInput.value as LayerKey,
      color: tileColorInput.value,
      walkable: tileWalkableInput.checked,
      ...(imageBase64 !== undefined ? { imageBase64 } : {}),
    });
    activeBrush = saved.id;
    activeGroup = saved.group;
    tileDialog.close();
    await reload(true);
    setStatus(`已保存砖块「${saved.name}」(${saved.id})`);
  } catch (error) {
    setStatus(error instanceof Error ? error.message : '保存失败', true);
  }
});

window.addEventListener('resize', resize);

async function boot(): Promise<void> {
  const key = sessionStorage.getItem(KEY_STORAGE) ?? '';
  if (!key) {
    scopes = [];
    overworld = null;
    scene = null;
    renderCrumbs();
    renderSceneInfo();
    renderPalette();
    renderInspector();
    keyDialog.showModal();
    setStatus('请先输入访问密码（或粘贴 API Key）。', true);
    return;
  }
  try {
    const me = await api.me();
    scopes = me.scopes;
    who.textContent = `${me.name} · ${scopes.join('/')}`;
    await reload();
    fit();
    setStatus(canWrite() ? '已连接（可查看/编辑）' : '已连接（只读）');
  } catch (error) {
    scopes = [];
    setStatus(error instanceof ApiError ? error.message : '无法连接', true);
    keyDialog.showModal();
  }
}

resize();
void boot();
