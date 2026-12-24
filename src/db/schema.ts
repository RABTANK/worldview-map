import { type AnySQLiteColumn, index, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const apiKeys = sqliteTable('api_keys', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  keyPrefix: text('key_prefix').notNull(),
  keyHash: text('key_hash').notNull().unique(),
  scopes: text('scopes').notNull(),
  createdAt: text('created_at').notNull(),
  revokedAt: text('revoked_at'),
});

export const maps = sqliteTable(
  'maps',
  {
    id: text('id').primaryKey(),
    kind: text('kind').notNull(), // 'overworld' | 'tilemap'
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    tags: text('tags').notNull().default('[]'),
    parentMapId: text('parent_map_id').references((): AnySQLiteColumn => maps.id, { onDelete: 'set null' }),
    width: integer('width').notNull().default(1000),
    height: integer('height').notNull().default(700),
    tileSize: integer('tile_size').notNull().default(16),
    tilesetId: text('tileset_id').notNull().default('old-procedural-16'),
    ambient: text('ambient').notNull().default('day'),
    baseTile: text('base_tile'),
    revision: integer('revision').notNull().default(1),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('maps_kind_idx').on(table.kind),
    index('maps_parent_idx').on(table.parentMapId),
  ],
);

export const overworldNodes = sqliteTable(
  'overworld_nodes',
  {
    id: text('id').primaryKey(),
    mapId: text('map_id')
      .notNull()
      .references(() => maps.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    kind: text('kind').notNull().default('city'),
    x: real('x').notNull(),
    y: real('y').notNull(),
    icon: text('icon').notNull().default('●'),
    color: text('color').notNull().default('#e0b15a'),
    size: integer('size').notNull().default(10),
    description: text('description').notNull().default(''),
    tags: text('tags').notNull().default('[]'),
    targetMapId: text('target_map_id').references(() => maps.id, { onDelete: 'set null' }),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [index('overworld_nodes_map_idx').on(table.mapId)],
);

export const overworldEdges = sqliteTable(
  'overworld_edges',
  {
    id: text('id').primaryKey(),
    mapId: text('map_id')
      .notNull()
      .references(() => maps.id, { onDelete: 'cascade' }),
    fromNodeId: text('from_node_id')
      .notNull()
      .references(() => overworldNodes.id, { onDelete: 'cascade' }),
    toNodeId: text('to_node_id')
      .notNull()
      .references(() => overworldNodes.id, { onDelete: 'cascade' }),
    name: text('name').notNull().default(''),
    kind: text('kind').notNull().default('road'),
    waypoints: text('waypoints').notNull().default('[]'),
    bidirectional: integer('bidirectional').notNull().default(1),
    color: text('color'),
    description: text('description').notNull().default(''),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [index('overworld_edges_map_idx').on(table.mapId)],
);

export const mapLayers = sqliteTable(
  'map_layers',
  {
    id: text('id').primaryKey(),
    mapId: text('map_id')
      .notNull()
      .references(() => maps.id, { onDelete: 'cascade' }),
    layerKey: text('layer_key').notNull(), // 'ground' | 'decal' | 'object' | 'overhead'
    data: text('data').notNull().default('{}'), // sparse JSON: {"x,y": "tileType"}
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('map_layers_map_key_uq').on(table.mapId, table.layerKey),
    index('map_layers_map_idx').on(table.mapId),
  ],
);

export const portals = sqliteTable(
  'portals',
  {
    id: text('id').primaryKey(),
    sourceMapId: text('source_map_id')
      .notNull()
      .references(() => maps.id, { onDelete: 'cascade' }),
    x: integer('x').notNull(),
    y: integer('y').notNull(),
    width: integer('width').notNull().default(1),
    height: integer('height').notNull().default(1),
    kind: text('kind').notNull().default('door'),
    label: text('label').notNull().default(''),
    targetMapId: text('target_map_id').references(() => maps.id, { onDelete: 'set null' }),
    targetX: integer('target_x').notNull().default(0),
    targetY: integer('target_y').notNull().default(0),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('portals_source_idx').on(table.sourceMapId),
    index('portals_target_idx').on(table.targetMapId),
  ],
);

export const snapshots = sqliteTable(
  'snapshots',
  {
    id: text('id').primaryKey(),
    label: text('label').notNull(),
    reason: text('reason').notNull(),
    actorKeyId: text('actor_key_id'),
    payload: text('payload').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('snapshots_created_idx').on(table.createdAt)],
);

export const customTiles = sqliteTable(
  'custom_tiles',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    groupName: text('group_name').notNull().default('custom'),
    description: text('description').notNull().default(''),
    tags: text('tags').notNull().default('[]'),
    walkable: integer('walkable').notNull().default(1),
    defaultLayer: text('default_layer').notNull().default('object'),
    color: text('color').notNull().default('#888888'),
    imageMime: text('image_mime'),
    imageBase64: text('image_base64'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [index('custom_tiles_group_idx').on(table.groupName)],
);

export const auditLogs = sqliteTable(
  'audit_logs',
  {
    id: text('id').primaryKey(),
    actorKeyId: text('actor_key_id'),
    actorName: text('actor_name').notNull(),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id'),
    detail: text('detail').notNull().default('{}'),
    snapshotId: text('snapshot_id'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('audit_created_idx').on(table.createdAt)],
);
