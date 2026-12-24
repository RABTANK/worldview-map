import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createRuntime } from '../runtime.js';
import { createMcpServer } from './server.js';

const token = process.env.WORLDVIEW_API_KEY?.trim();
if (!token) {
  console.error('缺少环境变量 WORLDVIEW_API_KEY。明文不要写入仓库，只在启动 MCP 时注入。');
  process.exit(1);
}

const runtime = createRuntime();
const server = createMcpServer(runtime, token);

const transport = new StdioServerTransport();
await server.connect(transport);
console.error('worldview-map v4 MCP 已连接（stdio）');
