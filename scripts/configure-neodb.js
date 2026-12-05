import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { unstable_readConfig } from 'wrangler';

async function configure() {
  const worker = URL.parse(process.argv[2]);
  if (!worker || worker.protocol !== 'https:' || worker.href !== worker.origin + '/') {
    throw Error('参数需要是已部署 Worker 的 HTTPS 根地址。');
  }
  const root = new URL('../', import.meta.url);
  const config = unstable_readConfig({ config: fileURLToPath(new URL('wrangler.jsonc', root)) });
  const health = await fetch(worker, { redirect: 'error' });
  if (!health.ok || (await health.json()).name !== 'NeoDB MCP') throw Error('该地址没有运行本项目的 Worker。');
  const mcp = await fetch(new URL('/mcp', worker), { method: 'POST', redirect: 'error' });
  if (mcp.status === 401) {
    console.log('这个 Worker 已配置 OAuth。MCP 地址为 ' + worker.origin + '/mcp');
    return;
  }
  if (mcp.status !== 503) throw Error('Worker 状态异常，HTTP ' + mcp.status);
  const registered = await fetch(new URL('/api/v1/apps', config.vars.NEODB_ORIGIN), {
    method: 'POST', redirect: 'error', body: new URLSearchParams({
      client_name: 'NeoDB MCP (' + worker.hostname + ')', website: worker.origin,
      redirect_uris: worker.origin + '/callback', scopes: 'read write',
    }),
  });
  if (!registered.ok) throw Error('NeoDB 应用注册失败，HTTP ' + registered.status);
  const { client_id, client_secret } = await registered.json();
  if (!client_id || !client_secret) throw Error('NeoDB 没有返回 OAuth 应用凭据。');
  const cli = fileURLToPath(new URL('node_modules/wrangler/bin/wrangler.js', root));
  const result = spawnSync(process.execPath, [cli, 'secret', 'bulk'], { cwd: root,
    input: JSON.stringify({ PUBLIC_ORIGIN: worker.origin, NEODB_CLIENT_ID: client_id, NEODB_CLIENT_SECRET: client_secret }),
    stdio: ['pipe', 'inherit', 'inherit'],
  });
  if (result.error || result.status !== 0) throw Error('Cloudflare 写入配置失败，请检查 Wrangler 账户和 Worker 名称。');
  console.log('ChatGPT MCP 地址为 ' + worker.origin + '/mcp');
}
configure().catch(error => { console.error(error.message); process.exitCode = 1; });
