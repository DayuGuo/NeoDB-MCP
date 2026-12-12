import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { unstable_readConfig } from 'wrangler';

// Replace the longer value first so a client id that is also part of the secret cannot leave the rest visible.
export function redactSecrets(text, secrets) {
  const ordered = secrets.filter(secret => typeof secret === 'string' && secret.length > 0).sort((a, b) => b.length - a.length);
  return ordered.reduce((out, secret) => out.split(secret).join('[redacted]'), text ?? '');
}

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
  const payload = JSON.stringify({ PUBLIC_ORIGIN: worker.origin, NEODB_CLIENT_ID: client_id, NEODB_CLIENT_SECRET: client_secret });
  const result = spawnSync(process.execPath, [cli, 'secret', 'bulk'], {
    cwd: root, input: payload, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'],
  });
  // Wrangler's error text can echo the request. Strip the credentials before they reach a terminal or an agent transcript.
  if (result.stdout) process.stdout.write(redactSecrets(result.stdout, [client_id, client_secret]));
  if (result.stderr) process.stderr.write(redactSecrets(result.stderr, [client_id, client_secret]));
  if (result.error || result.status !== 0) throw Error('Cloudflare 写入配置失败，请检查 Wrangler 账户和 Worker 名称。');
  console.log('MCP 地址为 ' + worker.origin + '/mcp');
  console.log('已写入的密钥名称：PUBLIC_ORIGIN、NEODB_CLIENT_ID、NEODB_CLIENT_SECRET。值未打印。');
}
const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(entry).href) {
  configure().catch(error => { console.error(error.message); process.exitCode = 1; });
}
