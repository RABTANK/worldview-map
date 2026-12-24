import type Database from 'better-sqlite3';

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS api_keys (
  id text PRIMARY KEY NOT NULL,
  name text NOT NULL,
  key_prefix text NOT NULL,
  key_hash text NOT NULL UNIQUE,
  scopes text NOT NULL,
  created_at text NOT NULL,
  revoked_at text
);

CREATE TABLE IF NOT EXISTS maps (
  id text PRIMARY KEY NOT NULL,
  kind text NOT NULL,
  name text NOT NULL,
  description text DEFAULT '' NOT NULL,
  tags text DEFAULT '[]' NOT NULL,
  parent_map_id text REFERENCES maps(id) ON DELETE SET NULL,
  width integer DEFAULT 1000 NOT NULL,
  height integer DEFAULT 700 NOT NULL,
  tile_size integer DEFAULT 16 NOT NULL,
  tileset_id text DEFAULT 'old-procedural-16' NOT NULL,
  ambient text DEFAULT 'day' NOT NULL,
  revision integer DEFAULT 1 NOT NULL,
  created_at text NOT NULL,
  updated_at text NOT NULL
);
CREATE INDEX IF NOT EXISTS maps_kind_idx ON maps(kind);
CREATE INDEX IF NOT EXISTS maps_parent_idx ON maps(parent_map_id);

CREATE TABLE IF NOT EXISTS overworld_nodes (
  id text PRIMARY KEY NOT NULL,
  map_id text NOT NULL REFERENCES maps(id) ON DELETE CASCADE,
  name text NOT NULL,
  kind text DEFAULT 'city' NOT NULL,
  x real NOT NULL,
  y real NOT NULL,
  icon text DEFAULT '●' NOT NULL,
  color text DEFAULT '#e0b15a' NOT NULL,
  size integer DEFAULT 10 NOT NULL,
  description text DEFAULT '' NOT NULL,
  tags text DEFAULT '[]' NOT NULL,
  target_map_id text REFERENCES maps(id) ON DELETE SET NULL,
  created_at text NOT NULL,
  updated_at text NOT NULL
);
CREATE INDEX IF NOT EXISTS overworld_nodes_map_idx ON overworld_nodes(map_id);

CREATE TABLE IF NOT EXISTS overworld_edges (
  id text PRIMARY KEY NOT NULL,
  map_id text NOT NULL REFERENCES maps(id) ON DELETE CASCADE,
  from_node_id text NOT NULL REFERENCES overworld_nodes(id) ON DELETE CASCADE,
  to_node_id text NOT NULL REFERENCES overworld_nodes(id) ON DELETE CASCADE,
  name text DEFAULT '' NOT NULL,
  kind text DEFAULT 'road' NOT NULL,
  waypoints text DEFAULT '[]' NOT NULL,
  bidirectional integer DEFAULT 1 NOT NULL,
  color text,
  description text DEFAULT '' NOT NULL,
  created_at text NOT NULL,
  updated_at text NOT NULL
);
CREATE INDEX IF NOT EXISTS overworld_edges_map_idx ON overworld_edges(map_id);

CREATE TABLE IF NOT EXISTS map_layers (
  id text PRIMARY KEY NOT NULL,
  map_id text NOT NULL REFERENCES maps(id) ON DELETE CASCADE,
  layer_key text NOT NULL,
  data text DEFAULT '{}' NOT NULL,
  updated_at text NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS map_layers_map_key_uq ON map_layers(map_id, layer_key);
CREATE INDEX IF NOT EXISTS map_layers_map_idx ON map_layers(map_id);

CREATE TABLE IF NOT EXISTS portals (
  id text PRIMARY KEY NOT NULL,
  source_map_id text NOT NULL REFERENCES maps(id) ON DELETE CASCADE,
  x integer NOT NULL,
  y integer NOT NULL,
  width integer DEFAULT 1 NOT NULL,
  height integer DEFAULT 1 NOT NULL,
  kind text DEFAULT 'door' NOT NULL,
  label text DEFAULT '' NOT NULL,
  target_map_id text REFERENCES maps(id) ON DELETE SET NULL,
  target_x integer DEFAULT 0 NOT NULL,
  target_y integer DEFAULT 0 NOT NULL,
  created_at text NOT NULL,
  updated_at text NOT NULL
);
CREATE INDEX IF NOT EXISTS portals_source_idx ON portals(source_map_id);
CREATE INDEX IF NOT EXISTS portals_target_idx ON portals(target_map_id);

CREATE TABLE IF NOT EXISTS snapshots (
  id text PRIMARY KEY NOT NULL,
  label text NOT NULL,
  reason text NOT NULL,
  actor_key_id text,
  payload text NOT NULL,
  created_at text NOT NULL
);
CREATE INDEX IF NOT EXISTS snapshots_created_idx ON snapshots(created_at);

CREATE TABLE IF NOT EXISTS custom_tiles (
  id text PRIMARY KEY NOT NULL,
  name text NOT NULL,
  group_name text DEFAULT 'custom' NOT NULL,
  description text DEFAULT '' NOT NULL,
  tags text DEFAULT '[]' NOT NULL,
  walkable integer DEFAULT 1 NOT NULL,
  default_layer text DEFAULT 'object' NOT NULL,
  color text DEFAULT '#888888' NOT NULL,
  image_mime text,
  image_base64 text,
  created_at text NOT NULL,
  updated_at text NOT NULL
);
CREATE INDEX IF NOT EXISTS custom_tiles_group_idx ON custom_tiles(group_name);

CREATE TABLE IF NOT EXISTS audit_logs (
  id text PRIMARY KEY NOT NULL,
  actor_key_id text,
  actor_name text NOT NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text,
  detail text DEFAULT '{}' NOT NULL,
  snapshot_id text,
  created_at text NOT NULL
);
CREATE INDEX IF NOT EXISTS audit_created_idx ON audit_logs(created_at);
`;

export function runMigrations(sqlite: Database.Database): void {
  sqlite.exec(SCHEMA_SQL);
  // Safe additive migration for existing databases (never alters existing rows)
  try {
    sqlite.exec('ALTER TABLE maps ADD COLUMN base_tile text');
  } catch {
    // Column already exists
  }
}
