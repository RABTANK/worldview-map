export const openapi = {
  openapi: '3.1.0',
  info: {
    title: '世界观地图 v4 API',
    version: '4.0.0',
    description: '顶层点线图 + 任意深度像素 RPG 瓦片地图 + 制图 AI 规范接口。',
  },
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'API Key / Access Password' },
    },
  },
  security: [{ bearerAuth: [] }],
  paths: {
    '/health': { get: { summary: '健康检查', security: [] } },
    '/api/cartographer/prompt': {
      get: {
        summary: '获取制图 AI 完整提示词、规范、瓦片字典与接口清单（公开）',
        security: [],
      },
    },
    '/api/cartographer/tiles': { get: { summary: '获取当前实时全部语义瓦片字典与分组（公开）', security: [] } },
    '/api/tiles': {
      get: { summary: '列出/筛选像素砖块（支持 ?group=&tag=&q=，公开）', security: [] },
      post: { summary: '创建/上传自定义像素砖块（支持 imageBase64/分组/描述/标签）' },
    },
    '/api/tiles/groups': { get: { summary: '获取砖块分组统计（公开）', security: [] } },
    '/api/tiles/{id}': {
      get: { summary: '获取单个砖块详情（公开）', security: [] },
      patch: { summary: '修改砖块元数据或替换图片' },
      delete: { summary: '删除自定义砖块（内置则还原默认，需 confirm=true）' },
    },
    '/api/tiles/{id}/image': { get: { summary: '获取自定义砖块图片（公开）', security: [] } },
    '/api/me': { get: { summary: '当前鉴权身份与权限' } },
    '/api/overworld': { get: { summary: '获取顶层点线图（节点与连线）' } },
    '/api/overworld/nodes': { post: { summary: '创建或更新顶层节点（upsert）' } },
    '/api/overworld/nodes/{id}': { delete: { summary: '删除顶层节点（需 confirm=true）' } },
    '/api/overworld/edges': { post: { summary: '创建或更新顶层连线（upsert）' } },
    '/api/overworld/edges/{id}': { delete: { summary: '删除顶层连线（需 confirm=true）' } },
    '/api/maps': {
      get: { summary: '列出所有地图' },
      post: { summary: '创建像素 RPG 瓦片地图' },
    },
    '/api/maps/tree': { get: { summary: '获取地图层级树' } },
    '/api/maps/{id}': {
      get: { summary: '获取指定像素地图（含 4 图层与 portals）' },
      patch: { summary: '更新地图元数据' },
      delete: { summary: '删除地图（需 confirm=true，自动快照）' },
    },
    '/api/maps/{id}/paint': { post: { summary: '原子批量绘图原语（fill_rect/stroke_rect/draw_line/set_tiles/clear_rect）' } },
    '/api/maps/{id}/tiles': { patch: { summary: '增量修改单图层瓦片' } },
    '/api/portals': { post: { summary: '创建或更新门/传送门（支持 createReturnPortal）' } },
    '/api/portals/{id}': { delete: { summary: '删除门（需 confirm=true）' } },
    '/api/validate': { get: { summary: '地图完整性体检（越界/死门/孤立地图）' } },
    '/api/search': { get: { summary: '搜索地图/节点/门' } },
    '/api/snapshots': {
      get: { summary: '列出快照' },
      post: { summary: '创建手动快照' },
    },
    '/api/snapshots/{id}/rollback': { post: { summary: '回滚快照（需 admin + confirm=true）' } },
    '/api/logs': { get: { summary: '查看审计日志' } },
    '/api/keys': {
      get: { summary: '列出 API Key（需 admin）' },
      post: { summary: '签发 API Key（需 admin）' },
    },
    '/api/keys/{id}': { delete: { summary: '吊销 API Key（需 admin）' } },
  },
};
