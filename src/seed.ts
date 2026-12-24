import { eq } from 'drizzle-orm';
import { apiKeys, maps } from './db/schema.js';
import { hashKey } from './domain/auth.js';
import { createRuntime } from './runtime.js';
import type { Actor } from './shared/types.js';

const resetKeys = process.argv.includes('--reset-keys');
const runtime = createRuntime();
const system: Actor = { keyId: null, name: 'seed', scopes: ['admin'] };

const existingKeys = runtime.db.select().from(apiKeys).all().filter((k) => !k.revokedAt);
if (resetKeys) {
  for (const key of existingKeys) runtime.keys.revoke(key.id);
}

if (resetKeys || existingKeys.length === 0) {
  const viewer = runtime.keys.create({ name: 'viewer', scopes: ['read'] });
  const editor = runtime.keys.create({ name: 'editor', scopes: ['read', 'write', 'delete'] });
  const admin = runtime.keys.create({ name: 'admin', scopes: ['read', 'write', 'delete', 'admin'] });
  console.log('已创建 API Key。明文只出现这一次，请立刻复制。数据库不保存明文：');
  console.log(`  viewer\tread\t${viewer.token}`);
  console.log(`  editor\tread,write,delete\t${editor.token}`);
  console.log(`  admin\tread,write,delete,admin\t${admin.token}`);
} else {
  console.log('数据库里已有有效钥匙；如需重置请执行 npm run seed -- --reset-keys。');
}

const defaultPwd = process.env.DEFAULT_ACCESS_PASSWORD;
if (defaultPwd) {
  const digest = hashKey(defaultPwd);
  const existing = runtime.db.select().from(apiKeys).where(eq(apiKeys.keyHash, digest)).get();
  if (!existing) {
    runtime.db
      .insert(apiKeys)
      .values({
        id: 'default-password-key',
        name: 'default-password',
        keyPrefix: 'pwd_default',
        keyHash: digest,
        scopes: JSON.stringify(['read', 'write', 'delete']),
        createdAt: new Date().toISOString(),
        revokedAt: null,
      })
      .run();
    console.log('已配置 DEFAULT_ACCESS_PASSWORD 默认访问密码（仅保存 SHA-256 哈希）。');
  }
}

const existingRoot = runtime.db.select().from(maps).where(eq(maps.kind, 'overworld')).get();
if (!existingRoot) {
  runtime.world.createOverworld(
    {
      id: 'world_root',
      name: '世界总览',
      description: '空的顶层点线图。等待制图 AI 通过 /api/cartographer/prompt 获取规范后开始绘制。',
      width: 1000,
      height: 700,
    },
    system,
  );
  console.log('已初始化空白顶层点线图 world_root（0 节点，0 连线，0 场景）。');
} else {
  console.log(`顶层点线图已存在：${existingRoot.id}（${existingRoot.name}）。`);
}
