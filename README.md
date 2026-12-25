# 世界观地图 v4

**顶层点线超缩略图 + 任意非顶层像素 RPG 瓦片地图 + 可扩展门/传送门嵌套层级**。

专为 **AI 制图** 设计：默认是**空白世界总览（0 节点 / 0 地图）**，暴露公开的制图规范接口供 AI 直接获取提示词、动态砖块字典与接口清单后开始绘制定稿。

- **旧实现**：v2（ECharts）在 `old` 分支；内置基础像素瓦片语义与风格迁移自 `old/public/js/tile-config.js`，并支持通过 API 动态扩展、覆盖、改名、分组与上传图片。
- **渲染**：纯 **Canvas 2D** 双模式（顶层点线图 + 16×16 像素精灵图缓存，`imageSmoothingEnabled = false`），不依赖 WebGL2。
- **共享 SQLite**：HTTP API 与 MCP stdio 共用同一个 SQLite（WAL）和 `WorldService`。

## 快速启动

需要 Node.js >= 22。

```bash
npm install
npm run seed          # 创建空白顶层点线图 world_root 并打印 API Key
npm start
```

可选环境变量：
- `DEFAULT_ACCESS_PASSWORD`：在 `npm run seed` 时把该密码的 SHA-256 哈希写入 `api_keys`（`read,write,delete`），方便浏览器直接输入密码登录，不存明文。
- `PORT`（默认 `3780`）、`HOST`（默认 `0.0.0.0`）、`WORLDVIEW_DB`（默认 `data/worldview.sqlite`）。

## 制图 AI 接入

- 规范文档：[docs/CARTOGRAPHER.md](docs/CARTOGRAPHER.md)
- **公开 HTTP 接口**（无需鉴权）：
  - `GET /api/cartographer/prompt`：完整制图规范 Markdown + 实时动态砖块字典 + 绘图原语 + 全部接口清单
  - `GET /api/cartographer/tiles` / `GET /api/tiles`：当前实时全部像素砖块列表与分组（支持 `?group=&tag=&q=`）
- **MCP（stdio）**：
  ```bash
  WORLDVIEW_API_KEY='wm_...' npm run mcp
  ```
  含 `map_get_cartographer_prompt`、`map_get_overworld`、`map_get_tree`、`map_get_scene`、`overworld_upsert_node`、`overworld_upsert_edge`、`map_create_scene`、`map_paint_ops`、`map_set_tile_patch`、`portal_upsert`、`map_validate`、`map_create_snapshot` 等工具。

## 测试与类型检查

```bash
npm run typecheck
npm test
```
