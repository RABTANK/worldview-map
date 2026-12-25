import type {
  LayerKey,
  MapMeta,
  MapScene,
  MapTreeNode,
  OverworldEdge,
  OverworldNode,
  OverworldView,
  Portal,
  Scope,
  TileAsset,
  TileGroupSummary,
  ValidationReport,
} from '../../src/shared/types.js';

export class ApiError extends Error {
  constructor(
    message: string,
    public code: string,
    public status: number,
  ) {
    super(message);
  }
}

export class Api {
  constructor(private getKey: () => string) {}

  async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = {};
    const key = this.getKey();
    if (key) headers.authorization = `Bearer ${key}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const url = path.startsWith('/') ? `.${path}` : path;

    let response: Response;
    try {
      response = await fetch(url, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: 'no-store',
      });
    } catch {
      throw new ApiError('网络连接失败，请稍后重试', 'NETWORK', 0);
    }

    const contentType = response.headers.get('content-type') ?? '';
    const isJson = contentType.includes('application/json');
    const text = await response.text();
    let data: any = null;
    if (text && isJson) {
      try {
        data = JSON.parse(text);
      } catch {
        throw new ApiError(`服务端返回了无效 JSON（HTTP ${response.status}）`, 'INVALID_JSON', response.status);
      }
    }

    if (!response.ok) {
      const msg =
        data?.error?.message ??
        (text && !isJson ? `服务暂时不可用（HTTP ${response.status}）` : response.statusText || `HTTP ${response.status}`);
      throw new ApiError(msg, data?.error?.code ?? 'HTTP', response.status);
    }

    if (text && !isJson) {
      throw new ApiError(`服务端返回了非 JSON 内容（HTTP ${response.status}）`, 'INVALID_CONTENT_TYPE', response.status);
    }

    return data as T;
  }

  me(): Promise<{ id: string; name: string; scopes: Scope[] }> {
    return this.request('GET', '/api/me');
  }

  prompt(): Promise<{ version: string; prompt: string }> {
    return this.request('GET', '/api/cartographer/prompt');
  }

  overworld(): Promise<OverworldView> {
    return this.request('GET', '/api/overworld');
  }

  tree(): Promise<{ tree: MapTreeNode[] }> {
    return this.request('GET', '/api/maps/tree');
  }

  scene(mapId: string): Promise<MapScene> {
    return this.request('GET', `/api/maps/${encodeURIComponent(mapId)}`);
  }

  upsertNode(body: Partial<OverworldNode> & { name: string; x: number; y: number }): Promise<OverworldNode> {
    return this.request('POST', '/api/overworld/nodes', body);
  }

  deleteNode(id: string): Promise<{ deleted: string }> {
    return this.request('DELETE', `/api/overworld/nodes/${encodeURIComponent(id)}?confirm=true`);
  }

  upsertEdge(body: Partial<OverworldEdge> & { fromNodeId: string; toNodeId: string }): Promise<OverworldEdge> {
    return this.request('POST', '/api/overworld/edges', body);
  }

  createScene(body: { name: string; width?: number; height?: number; parentMapId?: string | null; baseTile?: string }): Promise<MapMeta> {
    return this.request('POST', '/api/maps', body);
  }

  patchTiles(mapId: string, layer: LayerKey, tiles: { x: number; y: number; tile: string }[]): Promise<{ applied: number; revision: number }> {
    return this.request('PATCH', `/api/maps/${encodeURIComponent(mapId)}/tiles`, { layer, tiles });
  }

  upsertPortal(body: Partial<Portal> & { sourceMapId: string; x: number; y: number; createReturnPortal?: boolean }): Promise<{ portal: Portal; returnPortal: Portal | null }> {
    return this.request('POST', '/api/portals', body);
  }

  deletePortal(id: string): Promise<{ deleted: string }> {
    return this.request('DELETE', `/api/portals/${encodeURIComponent(id)}?confirm=true`);
  }

  validate(): Promise<ValidationReport> {
    return this.request('GET', '/api/validate');
  }

  tiles(filter?: { group?: string; tag?: string; q?: string }): Promise<{ groups: TileGroupSummary[]; tiles: TileAsset[] }> {
    const params = new URLSearchParams();
    if (filter?.group) params.set('group', filter.group);
    if (filter?.tag) params.set('tag', filter.tag);
    if (filter?.q) params.set('q', filter.q);
    const qs = params.toString();
    return this.request('GET', `/api/tiles${qs ? `?${qs}` : ''}`);
  }

  upsertTile(body: {
    id: string;
    name?: string;
    group?: string;
    description?: string;
    tags?: string[];
    walkable?: boolean;
    defaultLayer?: LayerKey;
    color?: string;
    imageBase64?: string | null;
    imageMime?: string | null;
  }): Promise<TileAsset> {
    return this.request('POST', '/api/tiles', body);
  }

  deleteTile(id: string): Promise<{ deleted: string; revertedToBuiltin: boolean }> {
    return this.request('DELETE', `/api/tiles/${encodeURIComponent(id)}?confirm=true`);
  }
}
