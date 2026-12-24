export const SCOPES = ['read', 'write', 'delete', 'admin'] as const;
export type Scope = (typeof SCOPES)[number];

export const MAP_KINDS = ['overworld', 'tilemap'] as const;
export type MapKind = (typeof MAP_KINDS)[number];

export const LAYER_KEYS = ['ground', 'decal', 'object', 'overhead'] as const;
export type LayerKey = (typeof LAYER_KEYS)[number];

export const NODE_KINDS = ['city', 'town', 'port', 'dungeon', 'landmark', 'wild'] as const;
export type NodeKind = (typeof NODE_KINDS)[number];

export const EDGE_KINDS = ['road', 'sea', 'trail', 'rail', 'portal'] as const;
export type EdgeKind = (typeof EDGE_KINDS)[number];

export const PORTAL_KINDS = ['door', 'stairs_up', 'stairs_down', 'gate', 'exit', 'warp'] as const;
export type PortalKind = (typeof PORTAL_KINDS)[number];

export type Point = { x: number; y: number };

export type Actor = {
  keyId: string | null;
  name: string;
  scopes: Scope[];
};

export type PublicKey = {
  id: string;
  name: string;
  keyPrefix: string;
  scopes: Scope[];
  createdAt: string;
  revokedAt: string | null;
};

export type MapMeta = {
  id: string;
  kind: MapKind;
  name: string;
  description: string;
  tags: string[];
  parentMapId: string | null;
  width: number;
  height: number;
  tileSize: number;
  tilesetId: string;
  ambient: string;
  baseTile: string | null;
  revision: number;
  createdAt: string;
  updatedAt: string;
};

export type OverworldNode = {
  id: string;
  mapId: string;
  name: string;
  kind: NodeKind;
  x: number;
  y: number;
  icon: string;
  color: string;
  size: number;
  description: string;
  tags: string[];
  targetMapId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type OverworldEdge = {
  id: string;
  mapId: string;
  fromNodeId: string;
  toNodeId: string;
  name: string;
  kind: EdgeKind;
  waypoints: Point[];
  bidirectional: boolean;
  color: string | null;
  description: string;
  createdAt: string;
  updatedAt: string;
};

export type Portal = {
  id: string;
  sourceMapId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  kind: PortalKind;
  label: string;
  targetMapId: string | null;
  targetX: number;
  targetY: number;
  createdAt: string;
  updatedAt: string;
};

export type LayerMap = Record<LayerKey, Record<string, string>>;

export type OverworldView = {
  map: MapMeta;
  nodes: OverworldNode[];
  edges: OverworldEdge[];
};

export type MapScene = {
  map: MapMeta;
  breadcrumb: { id: string; name: string; kind: MapKind }[];
  layers: LayerMap;
  portals: Portal[];
};

export type MapTreeNode = {
  id: string;
  name: string;
  kind: MapKind;
  parentMapId: string | null;
  width: number;
  height: number;
  portalCount: number;
  children: MapTreeNode[];
};

export type PaintOp =
  | { op: 'fill_rect'; layer: LayerKey; x: number; y: number; width: number; height: number; tile: string }
  | { op: 'stroke_rect'; layer: LayerKey; x: number; y: number; width: number; height: number; tile: string }
  | { op: 'draw_line'; layer: LayerKey; x1: number; y1: number; x2: number; y2: number; tile: string; width?: number }
  | { op: 'set_tiles'; layer: LayerKey; tiles: { x: number; y: number; tile: string }[] }
  | { op: 'clear_rect'; layer: LayerKey; x: number; y: number; width: number; height: number };

export type ValidationIssue = {
  severity: 'error' | 'warning';
  code: string;
  mapId: string;
  message: string;
  entityId?: string;
};

export type ValidationReport = {
  ok: boolean;
  errors: number;
  warnings: number;
  issues: ValidationIssue[];
};

export type SnapshotMeta = {
  id: string;
  label: string;
  reason: string;
  actorKeyId: string | null;
  createdAt: string;
};

export type AuditLog = {
  id: string;
  actorKeyId: string | null;
  actorName: string;
  action: string;
  entityType: string;
  entityId: string | null;
  detail: Record<string, unknown>;
  snapshotId: string | null;
  createdAt: string;
};

export type TileAsset = {
  id: string;
  name: string;
  group: string;
  description: string;
  tags: string[];
  walkable: boolean;
  defaultLayer: LayerKey;
  color: string;
  hasImage: boolean;
  imageUrl: string | null;
  builtin: boolean;
  overridden: boolean;
  updatedAt: string | null;
};

export type TileGroupSummary = {
  group: string;
  count: number;
};
