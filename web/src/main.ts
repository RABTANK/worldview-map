import './style.css';
import { fitCamera, screenToWorld, worldToScreen, type Camera } from '../../src/shared/camera.js';
import { tileKey } from '../../src/shared/tiles.js';
import {
  LAYER_KEYS,
  type EdgeKind,
  type LayerKey,
  type MapScene,
  type MapTreeNode,
  type OverworldEdge,
  type OverworldNode,
  type OverworldView,
  type Portal,
  type Scope,
  type TileAsset,
  type TileGroupSummary,
} from '../../src/shared/types.js';
import { Api, ApiError } from './api.js';
import { renderMarkdown } from './markdown.js';
import { getTileSprite, setOnTileImageReady, syncTileAssets } from './pixel-sprites.js';

const KEY_STORAGE = 'worldview-map-api-key';

const EDGE_COLORS: Record<EdgeKind, { color: string; dash: number[]; width: number }> = {
  road: { color: '#e5b865', dash: [], width: 3 },
  sea: { color: '#6cb8d6', dash: [8, 6], width: 2.5 },
  trail: { color: '#c49b70', dash: [4, 4], width: 2 },
  rail: { color: '#c8cbd9', dash: [10, 3], width: 2.5 },
  portal: { color: '#b885f2', dash: [3, 5], width: 2 },
};

const canvas = document.querySelector<HTMLCanvasElement>('#map-canvas')!;
const ctx = canvas.getContext('2d')!;
const hint = document.querySelector<HTMLParagraphElement>('#hint')!;
const crumbs = document.querySelector<HTMLElement>('#crumbs')!;
const who = document.querySelector<HTMLElement>('#who')!;
const sidePanel = document.querySelector<HTMLElement>('#side-panel')!;
const sceneInfo = document.querySelector<HTMLElement>('#scene-info')!;
const inspector = document.querySelector<HTMLElement>('#inspector')!;
const portalListSection = document.querySelector<HTMLElement>('#portal-list-section')!;
const portalListEl = document.querySelector<HTMLElement>('#portal-list')!;
const paletteBody = document.querySelector<HTMLElement>('#palette-body')!;
const paletteOffHint = document.querySelector<HTMLElement>('#palette-off-hint')!;
const brushToggleBtn = document.querySelector<HTMLButtonElement>('#brush-toggle-btn')!;
const layerTabs = document.querySelector<HTMLElement>('#layer-tabs')!;
const groupSelect = document.querySelector<HTMLSelectElement>('#group-select')!;
const tileSearch = document.querySelector<HTMLInputElement>('#tile-search')!;
const brushMeta = document.querySelector<HTMLElement>('#brush-meta')!;
const paletteEl = document.querySelector<HTMLElement>('#palette')!;
const treeEl = document.querySelector<HTMLElement>('#tree')!;
const statusEl = document.querySelector<HTMLElement>('#status')!;
const toastRoot = document.querySelector<HTMLElement>('#toast-root')!;
const liveRegion = document.querySelector<HTMLElement>('#live-region')!;
const loadingOverlay = document.querySelector<HTMLElement>('#loading-overlay')!;
const loadingText = document.querySelector<HTMLElement>('#loading-text')!;
const validateBadge = document.querySelector<HTMLElement>('#validate-badge')!;
const panelToggleBtn = document.querySelector<HTMLButtonElement>('#panel-toggle-btn')!;
const gridBtn = document.querySelector<HTMLButtonElement>('#grid-btn')!;
const mGridBtn = document.querySelector<HTMLButtonElement>('#m-grid')!;
const mSegBrowse = document.querySelector<HTMLButtonElement>('#m-seg-browse')!;
const mSegEdit = document.querySelector<HTMLButtonElement>('#m-seg-edit')!;

const keyDialog = document.querySelector<HTMLDialogElement>('#key-dialog')!;
const keyInput = document.querySelector<HTMLInputElement>('#key-input')!;
const promptDialog = document.querySelector<HTMLDialogElement>('#prompt-dialog')!;
const promptContent = document.querySelector<HTMLElement>('#prompt-content')!;
const inputDialog = document.querySelector<HTMLDialogElement>('#input-dialog')!;
const inputForm = document.querySelector<HTMLFormElement>('#input-form')!;
const inputDialogTitle = document.querySelector<HTMLElement>('#input-dialog-title')!;
const inputDialogLabel = document.querySelector<HTMLElement>('#input-dialog-label')!;
const inputDialogField = document.querySelector<HTMLInputElement>('#input-dialog-field')!;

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
const tileColorHex = document.querySelector<HTMLElement>('#tile-color-hex')!;
const tileWalkableInput = document.querySelector<HTMLInputElement>('#tile-walkable')!;
const tileFileInput = document.querySelector<HTMLInputElement>('#tile-file')!;
const tileFileName = document.querySelector<HTMLElement>('#tile-file-name')!;
const tileDeleteBtn = document.querySelector<HTMLButtonElement>('#tile-delete-btn')!;

const tabButtons = {
  inspector: document.querySelector<HTMLButtonElement>('#tab-inspector')!,
  palette: document.querySelector<HTMLButtonElement>('#tab-palette')!,
  tree: document.querySelector<HTMLButtonElement>('#tab-tree')!,
};
const tabPanes = {
  inspector: document.querySelector<HTMLElement>('#pane-inspector')!,
  palette: document.querySelector<HTMLElement>('#pane-palette')!,
  tree: document.querySelector<HTMLElement>('#pane-tree')!,
};

const api = new Api(() => sessionStorage.getItem(KEY_STORAGE) ?? '');

let scopes: Scope[] = [];
let mode: 'overworld' | 'tilemap' = 'overworld';
let overworld: OverworldView | null = null;
let scene: MapScene | null = null;
let treeData: MapTreeNode[] = [];

let camera: Camera = { x: 500, y: 350, zoom: 0.9 };
let gridVisible = true;
let isLoading = false;
let rawPromptMarkdown = '';

let selectedNodeId: string | null = null;
let selectedEdgeId: string | null = null;
let selectedTile: { x: number; y: number } | null = null;
let hoveredNodeId: string | null = null;
let hoveredEdgeId: string | null = null;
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

const CHUNK_SIZE = 64;
type ChunkTile = { x: number; y: number; tile: string };
let sceneChunks: Record<LayerKey, Map<string, ChunkTile[]>> | null = null;
let sceneOverview: HTMLCanvasElement | null = null;
let sceneChunksRev = -1;
let sceneChunksMapId = '';
let drawRafPending = false;

let dragging: { type: 'pan' | 'node'; startX: number; startY: number; nodeId?: string; moved: boolean } | null = null;
const activePointers = new Map<number, { x: number; y: number }>();
let pinchPrevDist: number | null = null;

let inputResolve: ((value: string | null) => void) | null = null;

function canWrite(): boolean {
  return scopes.includes('write') || scopes.includes('admin');
}

function tileById(id: string): TileAsset | undefined {
  return tileAssetMap.get(id);
}

function esc(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
}

function announce(msg: string): void {
  liveRegion.textContent = '';
  requestAnimationFrame(() => {
    liveRegion.textContent = msg;
  });
}

function setStatus(msg: string, error = false): void {
  statusEl.textContent = msg;
  statusEl.classList.toggle('error', error);
}

function showToast(msg: string, kind: 'ok' | 'warn' | 'error' = 'ok', retryFn?: () => void): void {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  const span = document.createElement('span');
  span.className = 'toast-msg';
  span.textContent = msg;
  el.append(span);
  if (retryFn) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = '重试';
    btn.addEventListener('click', () => {
      el.remove();
      retryFn();
    });
    el.append(btn);
  }
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'icon-close';
  close.setAttribute('aria-label', '关闭提示');
  close.textContent = '×';
  close.addEventListener('click', () => el.remove());
  el.append(close);
  toastRoot.append(el);
  if (!retryFn) {
    setTimeout(() => el.remove(), kind === 'error' ? 6000 : 3200);
  }
}

function setLoading(loading: boolean, label = '正在加载地图…'): void {
  isLoading = loading;
  loadingOverlay.hidden = !loading;
  loadingText.textContent = label;
  const backBtn = document.querySelector<HTMLButtonElement>('#back-btn');
  const refreshBtn = document.querySelector<HTMLButtonElement>('#refresh-btn');
  if (backBtn) backBtn.disabled = loading;
  if (refreshBtn) refreshBtn.disabled = loading;
}

function setPanelOpen(open: boolean): void {
  document.body.classList.toggle('panel-open', open);
  panelToggleBtn.setAttribute('aria-expanded', String(open));
  if (open) sidePanel.scrollTop = 0;
}

function switchTab(tab: 'inspector' | 'palette' | 'tree'): void {
  for (const key of ['inspector', 'palette', 'tree'] as const) {
    const active = key === tab;
    tabButtons[key].classList.toggle('active', active);
    tabButtons[key].setAttribute('aria-selected', String(active));
    tabPanes[key].hidden = !active;
  }
}

function askText(title: string, label: string, placeholder = ''): Promise<string | null> {
  return new Promise((resolve) => {
    inputResolve = resolve;
    inputDialogTitle.textContent = title;
    inputDialogLabel.textContent = label;
    inputDialogField.value = '';
    inputDialogField.placeholder = placeholder;
    inputDialog.showModal();
    inputDialogField.focus();
  });
}

function closeInputDialog(val: string | null): void {
  const res = inputResolve;
  inputResolve = null;
  if (inputDialog.open) inputDialog.close();
  res?.(val);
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
  const mobileSheetOpen = window.innerWidth <= 900 && document.body.classList.contains('panel-open');
  const visibleHeight = mobileSheetOpen ? Math.max(160, height - sidePanel.getBoundingClientRect().height) : height;
  if (mode === 'overworld' && overworld) {
    if (overworld.nodes.length === 0) {
      camera = fitCamera({ minX: 0, minY: 0, maxX: overworld.map.width, maxY: overworld.map.height }, width, visibleHeight, 48);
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
      camera = fitCamera({ minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad }, width, visibleHeight, 40);
    }
  } else if (mode === 'tilemap' && scene) {
    const ts = scene.map.tileSize;
    camera = fitCamera({ minX: 0, minY: 0, maxX: scene.map.width * ts, maxY: scene.map.height * ts }, width, visibleHeight, 36);
  }
  if (mobileSheetOpen) {
    camera.y += (height - visibleHeight) / (2 * camera.zoom);
  }
  draw();
}

function draw(): void {
  const { width, height } = viewSize();
  if (width < 2 || height < 2) return;
  const dpr = canvas.width / width;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.imageSmoothingEnabled = false;
  if (mode === 'overworld') drawOverworld(width, height);
  else drawTilemap(width, height);
}

function drawRoundedLabel(text: string, x: number, y: number, font: string, fg: string, bg: string): void {
  ctx.font = font;
  const metrics = ctx.measureText(text);
  const padX = 6;
  const h = 18;
  const w = metrics.width + padX * 2;
  ctx.save();
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - h / 2, w, h, 5);
  ctx.fill();
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y + 0.5);
  ctx.restore();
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
    ctx.fillStyle = '#a2abbd';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '600 18px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText('空白世界总览（0 节点 / 0 地图）', width / 2, height / 2 - 20);
    ctx.font = '13px ui-monospace, monospace';
    ctx.fillStyle = '#8b95ab';
    ctx.fillText('AI 可 GET /api/cartographer/prompt 获取制图规范与实时砖块字典', width / 2, height / 2 + 12);
    hint.textContent = '空白顶层点线图 · 点击「制图规范」查看 AI 接入说明';
    return;
  }

  const nodeById = new Map(overworld.nodes.map((n) => [n.id, n]));

  // Edges
  for (const edge of overworld.edges) {
    const a = nodeById.get(edge.fromNodeId);
    const b = nodeById.get(edge.toNodeId);
    if (!a || !b) continue;
    const style = EDGE_COLORS[edge.kind] ?? EDGE_COLORS.road;
    const isSel = edge.id === selectedEdgeId;
    const isHov = edge.id === hoveredEdgeId;
    ctx.save();
    ctx.strokeStyle = isSel ? '#ffffff' : isHov ? '#fae0a2' : (edge.color ?? style.color);
    ctx.lineWidth = style.width + (isSel ? 2.5 : isHov ? 1.5 : 0);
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
  }

  // Edge labels drawn after lines with rounded opaque backing
  for (const edge of overworld.edges) {
    if (!edge.name) continue;
    const a = nodeById.get(edge.fromNodeId);
    const b = nodeById.get(edge.toNodeId);
    if (!a || !b) continue;
    const mid = worldToScreen(camera, width, height, (a.x + b.x) / 2, (a.y + b.y) / 2);
    const isHov = edge.id === hoveredEdgeId || edge.id === selectedEdgeId;
    drawRoundedLabel(
      edge.name,
      mid.x,
      mid.y,
      isHov ? '600 11px "PingFang SC", sans-serif' : '11px "PingFang SC", sans-serif',
      isHov ? '#fae0a2' : '#d5dbea',
      'rgba(11, 14, 20, 0.88)',
    );
  }

  // Nodes
  for (const node of overworld.nodes) {
    const p = worldToScreen(camera, width, height, node.x, node.y);
    const r = Math.max(9, node.size);
    const selected = node.id === selectedNodeId;
    const hovered = node.id === hoveredNodeId;

    if (node.targetMapId) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, r + 5, 0, Math.PI * 2);
      ctx.strokeStyle = selected || hovered ? '#6fd0b7' : 'rgba(111, 208, 183, 0.42)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fillStyle = node.color;
    ctx.fill();
    ctx.strokeStyle = selected ? '#ffffff' : hovered ? '#e5b865' : '#0b0d14';
    ctx.lineWidth = selected ? 3 : 2;
    ctx.stroke();

    drawRoundedLabel(
      node.name,
      p.x,
      p.y + r + 15,
      'bold 12px "PingFang SC", "Microsoft YaHei", sans-serif',
      '#f1f3f8',
      'rgba(11, 14, 20, 0.86)',
    );
  }

  hint.textContent = '点线图 · 点击节点或连线查看详情 · 双击绿圈节点进入像素地图 · 方向键/WASD 平移，0 适配';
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

  const tl = worldToScreen(camera, width, height, 0, 0);
  const br = worldToScreen(camera, width, height, mapW * ts, mapH * ts);
  ctx.fillStyle = '#141720';
  ctx.fillRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);
  ctx.strokeStyle = '#3c4359';
  ctx.lineWidth = 1;
  ctx.strokeRect(tl.x - 0.5, tl.y - 0.5, br.x - tl.x + 1, br.y - tl.y + 1);

  const worldTL = screenToWorld(camera, width, height, 0, 0);
  const worldBR = screenToWorld(camera, width, height, width, height);
  const minTx = Math.max(0, Math.floor(worldTL.x / ts) - 1);
  const maxTx = Math.min(mapW - 1, Math.ceil(worldBR.x / ts) + 1);
  const minTy = Math.max(0, Math.floor(worldTL.y / ts) - 1);
  const maxTy = Math.min(mapH - 1, Math.ceil(worldBR.y / ts) + 1);

  ctx.imageSmoothingEnabled = false;

  const visibleCells = Math.max(0, maxTx - minTx + 1) * Math.max(0, maxTy - minTy + 1);
  // Keep crisp overview bitmap when zoomed out OR when too many cells are visible (prevents zoom freeze!)
  if ((scaledTs < 8 || visibleCells > 16000) && sceneOverview) {
    ctx.drawImage(
      sceneOverview,
      Math.round(tl.x),
      Math.round(tl.y),
      Math.max(1, Math.ceil(br.x - tl.x)),
      Math.max(1, Math.ceil(br.y - tl.y)),
    );
  } else {
    if (scene.map.baseTile && maxTx >= minTx && maxTy >= minTy) {
      const baseAsset = tileById(scene.map.baseTile);
      if (scaledTs < 6) {
        ctx.fillStyle = baseAsset?.color && baseAsset.color !== 'transparent' ? baseAsset.color : '#2a4a2a';
        ctx.fillRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);
      } else {
        const sprite = getTileSprite(scene.map.baseTile, baseAsset?.color);
        const drawW = Math.ceil(scaledTs);
        const drawH = Math.ceil(scaledTs);
        if (sprite) {
          for (let y = minTy; y <= maxTy; y++) {
            const py = Math.round(worldToScreen(camera, width, height, 0, y * ts).y);
            for (let x = minTx; x <= maxTx; x++) {
              const px = Math.round(worldToScreen(camera, width, height, x * ts, 0).x);
              ctx.drawImage(sprite, px, py, drawW, drawH);
            }
          }
        } else {
          ctx.fillStyle = baseAsset?.color || '#2a4a2a';
          ctx.fillRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);
        }
      }
    }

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
              const sprite = getTileSprite(entry.tile, asset?.color);
              if (sprite) {
                ctx.drawImage(sprite, Math.round(pos.x), Math.round(pos.y), drawW, drawH);
              } else if (asset?.color && asset.color !== 'transparent') {
                ctx.fillStyle = asset.color;
                ctx.fillRect(Math.round(pos.x), Math.round(pos.y), drawW, drawH);
              }
            }
          }
        }
      }
    }
  }

  if (gridVisible && scaledTs >= 8 && maxTx - minTx <= 200 && maxTy - minTy <= 200) {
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

  // Portal highlights + fixed-size pins when zoomed out so doors are always visible!
  for (const portal of scene.portals) {
    const p = worldToScreen(camera, width, height, portal.x * ts, portal.y * ts);
    const pw = portal.width * scaledTs;
    const ph = portal.height * scaledTs;
    const cx = p.x + pw / 2;
    const cy = p.y + ph / 2;
    const active = hoveredPortal?.id === portal.id;
    const color = portal.targetMapId ? (active ? '#ffe88a' : '#6fd0b7') : '#f0886d';

    if (scaledTs < 12) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(cx, cy - 8);
      ctx.lineTo(cx + 8, cy);
      ctx.lineTo(cx, cy + 8);
      ctx.lineTo(cx - 8, cy);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = '#0b0d14';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
      if (portal.label) {
        drawRoundedLabel(portal.label, cx, cy - 16, 'bold 11px "PingFang SC", sans-serif', '#f1f3f8', 'rgba(11,14,20,0.88)');
      }
    } else {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.fillStyle = portal.targetMapId ? 'rgba(111, 208, 183, 0.2)' : 'rgba(240, 136, 109, 0.2)';
      ctx.lineWidth = active ? 3 : 2;
      ctx.fillRect(p.x, p.y, pw, ph);
      ctx.strokeRect(p.x + 1, p.y + 1, pw - 2, ph - 2);
      ctx.restore();
      if (portal.label && (active || scaledTs >= 18)) {
        drawRoundedLabel(portal.label, cx, p.y - 11, 'bold 11px "PingFang SC", sans-serif', '#f1f3f8', 'rgba(11,14,20,0.88)');
      }
    }
  }

  if (hoveredTile) {
    const p = worldToScreen(camera, width, height, hoveredTile.x * ts, hoveredTile.y * ts);
    ctx.strokeStyle = brushMode && activeBrush ? '#e5b865' : '#6fd0b7';
    ctx.lineWidth = 2;
    ctx.strokeRect(p.x, p.y, Math.max(4, scaledTs), Math.max(4, scaledTs));
  }
  if (selectedTile) {
    const p = worldToScreen(camera, width, height, selectedTile.x * ts, selectedTile.y * ts);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.strokeRect(p.x + 1, p.y + 1, Math.max(4, scaledTs - 2), Math.max(4, scaledTs - 2));
  }

  hint.textContent = hoveredPortal
    ? `门：${hoveredPortal.label || hoveredPortal.kind}${hoveredPortal.targetMapId ? '（点击进入）' : '（未连接目标）'}`
    : brushMode && activeBrush
      ? `画笔：${tileById(activeBrush)?.name ?? activeBrush}（${activeLayer} 层） · 点击落子`
      : '像素 RPG 地图 · 点击门或菱形标记进入下一层 · 方向键/WASD 平移，0 适配';
}

function renderCrumbs(): void {
  crumbs.replaceChildren();
  const rootBtn = document.createElement('button');
  rootBtn.type = 'button';
  rootBtn.textContent = overworld?.map.name || '世界总览';
  const rootActive = mode === 'overworld';
  rootBtn.classList.toggle('active', rootActive);
  if (rootActive) rootBtn.setAttribute('aria-current', 'location');
  rootBtn.addEventListener('click', () => {
    void openOverworld();
  });
  crumbs.append(rootBtn);

  if (mode === 'tilemap' && scene) {
    for (const c of scene.breadcrumb) {
      if (c.kind === 'overworld') continue;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = c.name;
      const active = c.id === scene.map.id;
      btn.classList.toggle('active', active);
      if (active) btn.setAttribute('aria-current', 'location');
      btn.addEventListener('click', () => {
        void openScene(c.id);
      });
      crumbs.append(btn);
    }
  }
}

function renderSceneInfo(): void {
  if (mode === 'overworld' && overworld) {
    sceneInfo.innerHTML = `<strong>${esc(overworld.map.name)}</strong>点线总览 · ${overworld.nodes.length} 节点 · ${overworld.edges.length} 连线`;
  } else if (mode === 'tilemap' && scene) {
    sceneInfo.innerHTML = `<strong>${esc(scene.map.name)}</strong>${scene.map.width}×${scene.map.height} 像素格 · ${scene.portals.length} 扇门 · rev ${scene.map.revision}`;
  } else {
    sceneInfo.textContent = '未加载';
  }
}

function renderPortalList(): void {
  if (mode !== 'tilemap' || !scene || scene.portals.length === 0) {
    portalListSection.hidden = true;
    portalListEl.replaceChildren();
    return;
  }
  portalListSection.hidden = false;
  portalListEl.replaceChildren();
  for (const pt of scene.portals) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tree-item';
    btn.innerHTML = `<span>${esc(pt.label || pt.kind)}</span><small>(${pt.x},${pt.y})</small>`;
    btn.addEventListener('click', () => {
      if (pt.targetMapId) {
        void openScene(pt.targetMapId);
      } else {
        camera.x = pt.x * scene!.map.tileSize;
        camera.y = pt.y * scene!.map.tileSize;
        draw();
      }
    });
    portalListEl.append(btn);
  }
}

function renderTree(): void {
  treeEl.replaceChildren();
  const renderNode = (node: MapTreeNode, depth: number) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tree-item';
    btn.style.paddingLeft = `${0.6 + depth * 0.75}rem`;
    const active = (mode === 'overworld' && node.kind === 'overworld') || (mode === 'tilemap' && scene?.map.id === node.id);
    if (active) {
      btn.classList.add('active');
      btn.setAttribute('aria-current', 'page');
    }
    btn.innerHTML = `<span>${esc(node.name)}</span><small>${node.kind === 'overworld' ? '总览' : `${node.width}×${node.height}`}</small>`;
    btn.addEventListener('click', () => {
      if (window.innerWidth <= 900) setPanelOpen(false);
      if (node.kind === 'overworld') void openOverworld();
      else void openScene(node.id);
    });
    treeEl.append(btn);
    for (const child of node.children) renderNode(child, depth + 1);
  };
  for (const r of treeData) renderNode(r, 0);
}

function syncModeControls(): void {
  const editing = mode === 'tilemap' && brushMode;
  mSegBrowse.classList.toggle('active', !editing);
  mSegBrowse.setAttribute('aria-pressed', String(!editing));
  mSegEdit.classList.toggle('active', editing);
  mSegEdit.setAttribute('aria-pressed', String(editing));
  gridBtn.classList.toggle('active', gridVisible);
  gridBtn.setAttribute('aria-pressed', String(gridVisible));
  mGridBtn.classList.toggle('active', gridVisible);
  mGridBtn.setAttribute('aria-pressed', String(gridVisible));
}

function renderPalette(): void {
  syncModeControls();
  const editable = mode === 'tilemap' && canWrite();
  tabButtons.palette.disabled = !editable;
  brushToggleBtn.disabled = !editable;
  brushToggleBtn.textContent = brushMode ? '关闭画笔' : '开启画笔';
  brushToggleBtn.classList.toggle('active', brushMode);
  brushToggleBtn.setAttribute('aria-pressed', String(brushMode));
  paletteBody.hidden = !brushMode || !editable;
  paletteOffHint.hidden = brushMode && editable;
  if (!brushMode || !editable) return;

  layerTabs.replaceChildren();
  for (const l of LAYER_KEYS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = l;
    btn.classList.toggle('active', activeLayer === l);
    btn.setAttribute('aria-pressed', String(activeLayer === l));
    btn.addEventListener('click', () => {
      activeLayer = l;
      renderPalette();
    });
    layerTabs.append(btn);
  }

  // Group dropdown (replaces 24-row wrapping tag soup!)
  groupSelect.replaceChildren();
  const groups = [{ group: '全部', count: tileAssets.length }, ...tileGroups];
  if (activeGroup !== '全部' && !tileGroups.some((g) => g.group === activeGroup)) {
    activeGroup = '全部';
  }
  for (const g of groups) {
    const opt = document.createElement('option');
    opt.value = g.group;
    opt.textContent = `${g.group} (${g.count})`;
    opt.selected = g.group === activeGroup;
    groupSelect.append(opt);
  }

  const selectedAsset = activeBrush ? tileById(activeBrush) : undefined;
  if (selectedAsset) {
    brushMeta.hidden = false;
    const tagsHtml = selectedAsset.tags.map((t) => `<span class="tag-chip">#${esc(t)}</span>`).join('');
    brushMeta.innerHTML = `<div class="row" style="justify-content:space-between;margin:0 0 0.2rem;"><strong>${esc(selectedAsset.name)}</strong><button type="button" id="edit-brush-btn" style="padding:0.15rem 0.45rem;font-size:0.72rem;">编辑</button></div><div style="font-size:0.74rem;">ID: <code>${esc(selectedAsset.id)}</code> · ${esc(selectedAsset.group)} · ${selectedAsset.walkable ? '可通行' : '阻挡'}</div><div>${esc(selectedAsset.description || '无描述')}</div><div>${tagsHtml}</div>`;
    brushMeta.querySelector('#edit-brush-btn')?.addEventListener('click', () => openTileDialog(selectedAsset));
  } else {
    brushMeta.hidden = true;
    brushMeta.innerHTML = '';
  }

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
  const MAX_VISIBLE = activeGroup === '全部' && !q ? 90 : 500;
  const shown = filtered.slice(0, MAX_VISIBLE);
  for (const asset of shown) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'swatch';
    btn.title = `${asset.name} (${asset.id})\n分组：${asset.group}\n${asset.description || ''}${asset.tags.length ? '\n标签：' + asset.tags.join(', ') : ''}`;
    if (activeBrush === asset.id) btn.classList.add('active');
    const icon = document.createElement('canvas');
    icon.width = 16;
    icon.height = 16;
    const ictx = icon.getContext('2d')!;
    const sp = getTileSprite(asset.id, asset.color);
    if (sp) ictx.drawImage(sp, 0, 0, 16, 16);
    else {
      ictx.fillStyle = asset.color && asset.color !== 'transparent' ? asset.color : '#666';
      ictx.fillRect(0, 0, 16, 16);
    }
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
    note.textContent = `显示前 ${shown.length} / ${filtered.length} 个砖块，请切换分组或输入关键词筛选。`;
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
  const colorVal = asset?.color && /^#[0-9a-fA-F]{6}$/.test(asset.color) ? asset.color : '#6b7280';
  tileColorInput.value = colorVal;
  tileColorHex.textContent = colorVal;
  tileWalkableInput.checked = asset?.walkable ?? true;
  tileFileInput.value = '';
  tileFileName.textContent = asset?.hasImage ? '保留当前图片（可重新选择替换）' : '未选择新文件';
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
    const edge = overworld?.edges.find((e) => e.id === selectedEdgeId) ?? null;
    if (edge && overworld) {
      const from = overworld.nodes.find((n) => n.id === edge.fromNodeId);
      const to = overworld.nodes.find((n) => n.id === edge.toNodeId);
      const box = document.createElement('div');
      box.className = 'info-box';
      box.innerHTML = `<strong>${esc(edge.name || '未命名连线')}</strong>${esc(from?.name ?? edge.fromNodeId)} ${edge.bidirectional ? '↔' : '→'} ${esc(to?.name ?? edge.toNodeId)}<br/>类型：${esc(edge.kind)}<br/>${esc(edge.description || '无描述')}`;
      inspector.append(box);
      return;
    }

    const node = overworld?.nodes.find((n) => n.id === selectedNodeId) ?? null;
    if (!node) {
      const p = document.createElement('p');
      p.className = 'muted';
      p.textContent = '点击节点或连线查看详情；双击绿圈节点进入像素 RPG 地图。';
      inspector.append(p);
      if (canWrite()) {
        const addBtn = document.createElement('button');
        addBtn.type = 'button';
        addBtn.className = 'primary';
        addBtn.textContent = '+ 新建顶层节点';
        addBtn.addEventListener('click', async () => {
          const name = await askText('新建顶层节点', '节点名称', '例如：森牙集落');
          if (!name) return;
          try {
            const created = await api.upsertNode({ name, x: Math.round(camera.x), y: Math.round(camera.y), kind: 'city' });
            selectedNodeId = created.id;
            await reload();
            showToast(`已创建节点「${name}」`, 'ok');
          } catch (error) {
            showToast(error instanceof Error ? error.message : '创建失败', 'error');
          }
        });
        inspector.append(addBtn);
      }
      return;
    }

    const box = document.createElement('div');
    box.className = 'info-box';
    box.innerHTML = `<strong>${esc(node.name)}</strong>类型：${esc(node.kind)} · 坐标：(${Math.round(node.x)}, ${Math.round(node.y)})<br/>${esc(node.description || '无描述')}`;
    inspector.append(box);

    const row = document.createElement('div');
    row.className = 'row';
    if (node.targetMapId) {
      const enterBtn = document.createElement('button');
      enterBtn.type = 'button';
      enterBtn.className = 'primary';
      enterBtn.textContent = '进入像素地图';
      enterBtn.addEventListener('click', () => void openScene(node.targetMapId!));
      row.append(enterBtn);
    } else if (canWrite()) {
      const mkBtn = document.createElement('button');
      mkBtn.type = 'button';
      mkBtn.className = 'primary';
      mkBtn.textContent = '创建并绑定地图';
      mkBtn.addEventListener('click', async () => {
        try {
          const created = await api.createScene({
            name: node.name,
            width: 24,
            height: 18,
            parentMapId: overworld!.map.id,
            baseTile: 'grass',
          });
          await api.upsertNode({ ...node, targetMapId: created.id });
          await openScene(created.id);
          showToast(`已创建并进入「${node.name}」`, 'ok');
        } catch (error) {
          showToast(error instanceof Error ? error.message : '创建失败', 'error');
        }
      });
      row.append(mkBtn);
    }
    if (canWrite()) {
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.textContent = '删除节点';
      delBtn.addEventListener('click', async () => {
        if (!confirm(`确认删除节点「${node.name}」？`)) return;
        try {
          await api.deleteNode(node.id);
          selectedNodeId = null;
          await reload();
          showToast('已删除节点', 'ok');
        } catch (error) {
          showToast(error instanceof Error ? error.message : '删除失败', 'error');
        }
      });
      row.append(delBtn);
    }
    inspector.append(row);
  } else if (mode === 'tilemap' && scene) {
    if (!selectedTile) {
      const p = document.createElement('p');
      p.className = 'muted';
      p.textContent = '点击格子查看图层详情，或点击下方「场景传送门」直接跳转。';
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
      enter.addEventListener('click', () => void openScene(portal.targetMapId!));
      row.append(enter);
    }
    if (portal && canWrite()) {
      const del = document.createElement('button');
      del.type = 'button';
      del.textContent = '删门';
      del.addEventListener('click', async () => {
        try {
          await api.deletePortal(portal.id);
          await reload();
          showToast('已删除门', 'ok');
        } catch (error) {
          showToast(error instanceof Error ? error.message : '删门失败', 'error');
        }
      });
      row.append(del);
    }
    if (!portal && canWrite()) {
      const addPortal = document.createElement('button');
      addPortal.type = 'button';
      addPortal.textContent = '在此设门并建新层';
      addPortal.addEventListener('click', async () => {
        const name = await askText('在此设门并建新层', '新场景名称', '例如：酒馆二楼');
        if (!name) return;
        try {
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
          showToast(`已创建双向门 → ${name}`, 'ok');
        } catch (error) {
          showToast(error instanceof Error ? error.message : '创建门失败', 'error');
        }
      });
      row.append(addPortal);
    }
    inspector.append(row);
  }
}

async function reload(forceReloadTiles = false): Promise<void> {
  try {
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
    renderPortalList();
    renderTree();
    renderPalette();
    renderInspector();
    draw();
  } catch (error) {
    const msg = error instanceof ApiError ? error.message : '加载失败';
    setStatus(msg, true);
    showToast(msg, 'error', () => void reload(forceReloadTiles));
  }
}

async function openOverworld(): Promise<void> {
  if (isLoading) return;
  setLoading(true, '正在返回世界总览…');
  try {
    mode = 'overworld';
    selectedTile = null;
    selectedEdgeId = null;
    hoveredPortal = null;
    activeBrush = null;
    brushMode = false;
    switchTab('inspector');
    if (window.innerWidth <= 900) setPanelOpen(false);
    await reload();
    fit();
    announce('已回到世界总览点线图');
  } finally {
    setLoading(false);
  }
}

async function openScene(mapId: string): Promise<void> {
  if (isLoading) return;
  setLoading(true, `正在加载地图 ${mapId}…`);
  try {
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
    selectedEdgeId = null;
    selectedTile = null;
    activeBrush = null;
    brushMode = false;
    rebuildSceneChunks();
    if (window.innerWidth <= 900) setPanelOpen(false);
    switchTab('inspector');
    renderCrumbs();
    renderSceneInfo();
    renderPortalList();
    renderTree();
    renderPalette();
    renderInspector();
    fit();
    announce(`已进入地图 ${nextScene.map.name}`);
  } catch (error) {
    const msg = error instanceof ApiError ? error.message : '加载地图失败';
    setStatus(msg, true);
    showToast(msg, 'error', () => void openScene(mapId));
  } finally {
    setLoading(false);
  }
}

function goParent(): void {
  if (mode === 'overworld') return;
  const parentId = scene?.map.parentMapId;
  if (!parentId || parentId === overworld?.map.id) {
    void openOverworld();
  } else {
    void openScene(parentId);
  }
}

function findNodeAt(sx: number, sy: number): OverworldNode | null {
  if (!overworld) return null;
  const { width, height } = viewSize();
  for (let i = overworld.nodes.length - 1; i >= 0; i--) {
    const n = overworld.nodes[i];
    const p = worldToScreen(camera, width, height, n.x, n.y);
    if (Math.hypot(p.x - sx, p.y - sy) <= Math.max(13, n.size + 4)) return n;
  }
  return null;
}

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 0.001) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function findEdgeAt(sx: number, sy: number): OverworldEdge | null {
  if (!overworld) return null;
  const { width, height } = viewSize();
  const nodeById = new Map(overworld.nodes.map((n) => [n.id, n]));
  for (let i = overworld.edges.length - 1; i >= 0; i--) {
    const e = overworld.edges[i];
    const a = nodeById.get(e.fromNodeId);
    const b = nodeById.get(e.toNodeId);
    if (!a || !b) continue;
    const pts = [a, ...e.waypoints, b].map((pt) => worldToScreen(camera, width, height, pt.x, pt.y));
    for (let j = 0; j < pts.length - 1; j++) {
      if (distToSegment(sx, sy, pts[j].x, pts[j].y, pts[j + 1].x, pts[j + 1].y) <= 8) return e;
    }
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

function findPortalAt(sx: number, sy: number, tile: { x: number; y: number } | null): Portal | null {
  if (!scene) return null;
  const ts = scene.map.tileSize;
  const scaledTs = ts * camera.zoom;
  if (scaledTs < 12) {
    const { width, height } = viewSize();
    for (const pt of scene.portals) {
      const p = worldToScreen(camera, width, height, (pt.x + pt.width / 2) * ts, (pt.y + pt.height / 2) * ts);
      if (Math.hypot(p.x - sx, p.y - sy) <= 12) return pt;
    }
  }
  if (!tile) return null;
  return scene.portals.find((pt) => tile.x >= pt.x && tile.x < pt.x + pt.width && tile.y >= pt.y && tile.y < pt.y + pt.height) ?? null;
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
    dragging = node && canWrite() ? { type: 'node', startX: sx, startY: sy, nodeId: node.id, moved: false } : { type: 'pan', startX: sx, startY: sy, moved: false };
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
      camera.zoom = Math.max(0.005, Math.min(8, camera.zoom * (dist / pinchPrevDist)));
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
    const edge = node ? null : findEdgeAt(sx, sy);
    const nextNode = node?.id ?? null;
    const nextEdge = edge?.id ?? null;
    if (nextNode !== hoveredNodeId || nextEdge !== hoveredEdgeId) {
      hoveredNodeId = nextNode;
      hoveredEdgeId = nextEdge;
      canvas.style.cursor = node || edge ? 'pointer' : 'grab';
      scheduleDraw();
    }
  } else {
    const tile = findTileAt(sx, sy);
    hoveredTile = tile;
    hoveredPortal = findPortalAt(sx, sy, tile);
    canvas.style.cursor = hoveredPortal?.targetMapId ? 'pointer' : brushMode && activeBrush ? 'crosshair' : 'grab';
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
      try {
        await api.upsertNode({ ...node, x: Math.round(node.x), y: Math.round(node.y) });
        showToast(`已移动「${node.name}」`, 'ok');
      } catch (error) {
        showToast(error instanceof Error ? error.message : '移动失败', 'error');
      }
    }
    return;
  }

  if (wasDrag.moved) return;

  if (mode === 'overworld') {
    const node = findNodeAt(sx, sy);
    if (node) {
      selectedNodeId = node.id;
      selectedEdgeId = null;
      switchTab('inspector');
      announce(`已选中节点 ${node.name}`);
      renderInspector();
      draw();
      return;
    }
    const edge = findEdgeAt(sx, sy);
    selectedNodeId = null;
    selectedEdgeId = edge?.id ?? null;
    if (edge) {
      switchTab('inspector');
      announce(`已选中连线 ${edge.name || edge.kind}`);
    }
    renderInspector();
    draw();
  } else if (scene) {
    const tile = findTileAt(sx, sy);
    const portal = findPortalAt(sx, sy, tile);
    if (portal?.targetMapId && !brushMode) {
      await openScene(portal.targetMapId);
      return;
    }
    if (!tile) return;
    if (brushMode && activeBrush && canWrite()) {
      try {
        await api.patchTiles(scene.map.id, activeLayer, [{ x: tile.x, y: tile.y, tile: activeBrush }]);
        if (activeBrush === 'void') delete scene.layers[activeLayer][tileKey(tile.x, tile.y)];
        else scene.layers[activeLayer][tileKey(tile.x, tile.y)] = activeBrush;
        rebuildSceneChunks();
        draw();
        setStatus(`已写入 (${tile.x},${tile.y}) ${tileById(activeBrush)?.name ?? activeBrush}`);
      } catch (error) {
        showToast(error instanceof Error ? error.message : '写入失败', 'error');
      }
      return;
    }
    selectedTile = tile;
    switchTab('inspector');
    announce(`已选中格子 ${tile.x}, ${tile.y}`);
    renderInspector();
    draw();
  }
});

canvas.addEventListener('dblclick', (e) => {
  if (mode !== 'overworld') return;
  const rect = canvas.getBoundingClientRect();
  const node = findNodeAt(e.clientX - rect.left, e.clientY - rect.top);
  if (node?.targetMapId) void openScene(node.targetMapId);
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
    camera.zoom = Math.max(0.005, Math.min(8, camera.zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    const after = screenToWorld(camera, width, height, sx, sy);
    camera.x += before.x - after.x;
    camera.y += before.y - after.y;
    scheduleDraw();
  },
  { passive: false },
);

// Keyboard navigation on focused canvas (WCAG)
canvas.addEventListener('keydown', (e) => {
  const step = 64 / Math.max(camera.zoom, 0.05);
  if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
    e.preventDefault();
    camera.x -= step;
    scheduleDraw();
  } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
    e.preventDefault();
    camera.x += step;
    scheduleDraw();
  } else if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
    e.preventDefault();
    camera.y -= step;
    scheduleDraw();
  } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
    e.preventDefault();
    camera.y += step;
    scheduleDraw();
  } else if (e.key === '+' || e.key === '=') {
    e.preventDefault();
    camera.zoom = Math.min(8, camera.zoom * 1.2);
    scheduleDraw();
  } else if (e.key === '-') {
    e.preventDefault();
    camera.zoom = Math.max(0.005, camera.zoom / 1.2);
    scheduleDraw();
  } else if (e.key === '0') {
    e.preventDefault();
    fit();
  }
});

// Tab switching
tabButtons.inspector.addEventListener('click', () => switchTab('inspector'));
tabButtons.palette.addEventListener('click', () => switchTab('palette'));
tabButtons.tree.addEventListener('click', () => switchTab('tree'));

// Top & mobile controls
document.querySelector('#back-btn')!.addEventListener('click', goParent);
document.querySelector('#refresh-btn')!.addEventListener('click', () => void reload(true).then(() => showToast('已刷新数据', 'ok')));
document.querySelector('#fit-btn')!.addEventListener('click', fit);
document.querySelector('#zoom-in')!.addEventListener('click', () => {
  camera.zoom = Math.min(8, camera.zoom * 1.25);
  draw();
});
document.querySelector('#zoom-out')!.addEventListener('click', () => {
  camera.zoom = Math.max(0.005, camera.zoom / 1.25);
  draw();
});
const toggleGrid = () => {
  gridVisible = !gridVisible;
  syncModeControls();
  draw();
};
gridBtn.addEventListener('click', toggleGrid);
mGridBtn.addEventListener('click', toggleGrid);

const runValidate = async () => {
  try {
    const report = await api.validate();
    if (report.errors > 0) {
      validateBadge.textContent = String(report.errors);
      validateBadge.hidden = false;
    } else {
      validateBadge.hidden = true;
    }
    if (report.ok && report.warnings === 0) {
      showToast('体检通过：0 错误，0 警告', 'ok');
      setStatus('体检通过：0 错误，0 警告');
    } else {
      const lines = report.issues.slice(0, 6).map((i) => `[${i.severity}] ${i.message}`).join('\n');
      showToast(`体检：${report.errors} 错误，${report.warnings} 警告\n${lines}`, report.errors > 0 ? 'error' : 'warn');
      setStatus(`体检：${report.errors} 错误，${report.warnings} 警告`, report.errors > 0);
    }
  } catch (error) {
    showToast(error instanceof Error ? error.message : '体检失败', 'error');
  }
};
document.querySelector('#validate-btn')!.addEventListener('click', () => void runValidate());
document.querySelector('#m-validate')?.addEventListener('click', () => void runValidate());

const openPromptModal = async () => {
  try {
    const res = await api.prompt();
    rawPromptMarkdown = res.prompt;
    promptContent.innerHTML = renderMarkdown(res.prompt);
    promptDialog.showModal();
  } catch (error) {
    showToast(error instanceof Error ? error.message : '读取规范失败', 'error');
  }
};
document.querySelector('#prompt-btn')!.addEventListener('click', () => void openPromptModal());
document.querySelector('#m-prompt')?.addEventListener('click', () => void openPromptModal());
document.querySelector('#close-prompt-btn')!.addEventListener('click', () => promptDialog.close());
document.querySelector('#copy-prompt-btn')!.addEventListener('click', async () => {
  await navigator.clipboard.writeText(rawPromptMarkdown);
  showToast('已复制制图 AI 提示词原文', 'ok');
});

panelToggleBtn.addEventListener('click', () => setPanelOpen(!document.body.classList.contains('panel-open')));
document.querySelector('#m-close-panel')?.addEventListener('click', () => setPanelOpen(false));
document.querySelector('#sheet-handle')?.addEventListener('click', () => setPanelOpen(false));
document.querySelector('#m-zoom-in')?.addEventListener('click', () => {
  camera.zoom = Math.min(8, camera.zoom * 1.25);
  draw();
});
document.querySelector('#m-zoom-out')?.addEventListener('click', () => {
  camera.zoom = Math.max(0.005, camera.zoom / 1.25);
  draw();
});
document.querySelector('#m-fit')?.addEventListener('click', fit);
document.querySelector('#m-refresh')?.addEventListener('click', () => void reload(true).then(() => showToast('已刷新数据', 'ok')));
document.querySelector('#m-key')?.addEventListener('click', () => {
  keyInput.value = '';
  keyDialog.showModal();
});

mSegBrowse.addEventListener('click', () => {
  brushMode = false;
  activeBrush = null;
  renderPalette();
  draw();
});
mSegEdit.addEventListener('click', () => {
  if (mode !== 'tilemap') {
    showToast('请先进入一张像素 RPG 地图后再编辑', 'warn');
    return;
  }
  if (!canWrite()) {
    showToast('当前身份为只读，无法编辑', 'warn');
    return;
  }
  brushMode = true;
  switchTab('palette');
  setPanelOpen(true);
  renderPalette();
  draw();
});

// Password dialog (never pre-fill stored password mask back!)
document.querySelector('#key-btn')!.addEventListener('click', () => {
  keyInput.value = '';
  keyDialog.showModal();
});
document.querySelector('#key-close')!.addEventListener('click', () => keyDialog.close());
document.querySelector('#key-clear')!.addEventListener('click', () => {
  sessionStorage.removeItem(KEY_STORAGE);
  scopes = [];
  who.textContent = '未登录';
  who.title = '未登录';
  who.classList.add('readonly');
  keyDialog.close();
  showToast('已清除当前标签页凭证', 'ok');
});
document.querySelector('#key-form')!.addEventListener('submit', async () => {
  sessionStorage.setItem(KEY_STORAGE, keyInput.value.trim());
  keyInput.value = '';
  await boot();
});

// Custom input dialog (replaces native prompt())
inputForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const val = inputDialogField.value.trim();
  closeInputDialog(val || null);
});
document.querySelector('#input-cancel-btn')!.addEventListener('click', () => closeInputDialog(null));
document.querySelector('#input-cancel-x')!.addEventListener('click', () => closeInputDialog(null));
inputDialog.addEventListener('cancel', (e) => {
  e.preventDefault();
  closeInputDialog(null);
});

// Brush & Tile upload controls
brushToggleBtn.addEventListener('click', () => {
  brushMode = !brushMode;
  if (!brushMode) activeBrush = null;
  renderPalette();
  draw();
});
groupSelect.addEventListener('change', () => {
  activeGroup = groupSelect.value;
  renderPalette();
});
tileSearch.addEventListener('input', () => {
  tileSearchQuery = tileSearch.value;
  renderPalette();
});
document.querySelector('#add-tile-btn')!.addEventListener('click', () => openTileDialog());
document.querySelector('#tile-cancel-btn')!.addEventListener('click', () => tileDialog.close());
document.querySelector('#tile-cancel-x')!.addEventListener('click', () => tileDialog.close());
tileColorInput.addEventListener('input', () => {
  tileColorHex.textContent = tileColorInput.value;
});
document.querySelector('#tile-file-btn')!.addEventListener('click', () => tileFileInput.click());
tileFileInput.addEventListener('change', () => {
  const f = tileFileInput.files?.[0];
  tileFileName.textContent = f ? `${f.name} (${Math.round(f.size / 1024)} KB)` : '未选择新文件';
});
tileDeleteBtn.addEventListener('click', async () => {
  if (!editingTileId) return;
  if (!confirm(`确认删除/还原砖块「${editingTileId}」？`)) return;
  try {
    await api.deleteTile(editingTileId);
    tileDialog.close();
    await reload(true);
    showToast(`已处理砖块 ${editingTileId}`, 'ok');
  } catch (error) {
    showToast(error instanceof Error ? error.message : '操作失败', 'error');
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
    showToast(`已保存砖块「${saved.name}」`, 'ok');
  } catch (error) {
    showToast(error instanceof Error ? error.message : '保存失败', 'error');
  }
});

window.addEventListener('resize', resize);

async function boot(): Promise<void> {
  const key = sessionStorage.getItem(KEY_STORAGE) ?? '';
  if (!key) {
    scopes = [];
    overworld = null;
    scene = null;
    who.textContent = '未登录';
    who.title = '未登录';
    who.classList.add('readonly');
    renderCrumbs();
    renderSceneInfo();
    renderPortalList();
    renderPalette();
    renderInspector();
    keyDialog.showModal();
    setStatus('请先输入访问密码（或粘贴 API Key）。', true);
    return;
  }
  setLoading(true, '正在验证身份并加载世界…');
  try {
    const me = await api.me();
    scopes = me.scopes;
    who.textContent = canWrite() ? '已登录 · 可编辑' : '已登录 · 只读';
    who.title = `身份：${me.name} | 权限：${scopes.join(' / ')}`;
    who.classList.toggle('readonly', !canWrite());
    await reload();
    fit();
    setStatus(canWrite() ? '已连接（可查看/编辑）' : '已连接（只读）');
  } catch (error) {
    scopes = [];
    who.textContent = '未登录';
    who.classList.add('readonly');
    const msg = error instanceof ApiError ? error.message : '无法连接';
    setStatus(msg, true);
    showToast(msg, 'error', () => void boot());
    keyDialog.showModal();
  } finally {
    setLoading(false);
  }
}

resize();
void boot();
