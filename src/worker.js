import { DurableObject } from 'cloudflare:workers';
import OAuthProvider from '@cloudflare/workers-oauth-provider';
import { authHandler } from './auth.js';
import { extraRedirects, presentedOwnerTokens, redirectAllowed, sameSecret } from './clients.js';
import { serveMcp } from './mcp.js';
import { neoClient, NeoError } from './neodb.js';

// One object per account and item serializes partial updates across Worker isolates.
export class MarkWriter extends DurableObject {
  queue = Promise.resolve();
  async save(token, mark, onlyIfUnmarked = false) {
    const update = this.queue.then(async () => {
      try {
        const client = neoClient(this.env.NEODB_ORIGIN, token);
        const value = onlyIfUnmarked ? await client.ensureWishlist(mark.item_uuid) : await client.mark(mark);
        return { value };
      }
      catch (error) {
        if (error instanceof NeoError) return { error: error.message, status: error.status };
        throw error;
      }
    });
    this.queue = update.catch(() => {});
    return update;
  }
}

const mcpHandler = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname !== '/mcp') return new Response(null, { status: 404 });
    // /mcp authorizes with a bearer token, not a cookie, so browser Origin is not an access check.
    if (request.method === 'GET' || request.method === 'DELETE') {
      return new Response(null, { status: 405, headers: { Allow: 'POST' } });
    }
    const { token, username } = ctx.props;
    const client = neoClient(env.NEODB_ORIGIN, token);
    return serveMcp(request, { client, account: [env.NEODB_ORIGIN, username], scopes: ctx.auth.scope,
      resource: url.origin + '/.well-known/oauth-protected-resource/mcp',
      saveMark: async (mark, onlyIfUnmarked = false) => {
        for (let i = 0; i < 4; i++) {
          const stub = env.MARK_WRITER.getByName(JSON.stringify([username, mark.item_uuid]));
          const result = await stub.save(token, mark, onlyIfUnmarked);
          if (result.error) throw new NeoError(result.error, result.status);
          if (!result.value.redirect) return result.value;
          mark = { ...mark, item_uuid: result.value.redirect };
        }
        throw new NeoError('条目发生多次合并，请重新搜索。', 502);
      },
    });
  },
};

const providers = new Map();
const ownerNames = new Map();
let registrationExtras = [];

function registrationDecision(clientMetadata) {
  const uris = clientMetadata?.redirect_uris;
  if (!Array.isArray(uris) || !uris.length || uris.some(uri => !redirectAllowed(uri, registrationExtras))) {
    return { code: 'invalid_redirect_uri', description: 'Use a supported MCP client callback, or allow this exact redirect.' };
  }
}

async function ownerUsername(env) {
  const token = env.NEODB_TOKEN;
  if (ownerNames.has(token)) return ownerNames.get(token);
  const me = await fetch(new URL('/api/me', env.NEODB_ORIGIN), {
    headers: { Authorization: 'Bearer ' + token }, redirect: 'manual', signal: AbortSignal.timeout(12000),
  });
  if (!me.ok) return '';
  const { username } = await me.json();
  if (!username) return '';
  ownerNames.set(token, username);
  return username;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === '/') return Response.json({ name: 'NeoDB MCP', endpoint: '/mcp', auth: 'OAuth' });
    const ownerToken = typeof env.ACCESS_TOKEN === 'string' && env.ACCESS_TOKEN.length >= 32 ? env.ACCESS_TOKEN : '';
    if (url.pathname === '/mcp' && ownerToken) {
      let matched = false;
      for (const candidate of presentedOwnerTokens(request.headers.get('Authorization'))) {
        if (await sameSecret(candidate, ownerToken)) { matched = true; break; }
      }
      if (matched) {
        if (!env.NEODB_TOKEN || !env.PUBLIC_ORIGIN) return new Response('Owner token setup required.', { status: 503 });
        if (url.origin !== env.PUBLIC_ORIGIN) return new Response(null, { status: 404 });
        try {
          const username = await ownerUsername(env);
          if (!username) return new Response('NeoDB 拒绝了部署者令牌。请在自己的终端重新运行 wrangler secret put NEODB_TOKEN，不要把令牌发给助手。', { status: 401 });
          return mcpHandler.fetch(request, env, { props: { token: env.NEODB_TOKEN, username }, auth: { scope: ['read', 'write'] } });
        }
        catch (error) {
          if (error instanceof NeoError) return new Response(error.message, { status: error.status });
          return new Response('暂时无法核对 NeoDB 账户。', { status: 502 });
        }
      }
    }
    if (!env.PUBLIC_ORIGIN || !env.NEODB_CLIENT_ID || !env.NEODB_CLIENT_SECRET) {
      return new Response('NeoDB OAuth setup required.', { status: 503 });
    }
    if (url.origin !== env.PUBLIC_ORIGIN) return new Response(null, { status: 404 });
    registrationExtras = extraRedirects(env.EXTRA_REDIRECT_URIS);
    let provider = providers.get(url.origin);
    if (!provider) {
      provider = new OAuthProvider({
        apiRoute: '/mcp', apiHandler: mcpHandler, defaultHandler: authHandler,
        authorizeEndpoint: '/authorize', tokenEndpoint: '/token', clientRegistrationEndpoint: '/register',
        clientIdMetadataDocumentEnabled: false,
        scopesSupported: ['read', 'write', 'offline_access'], requiredScopes: ['read', 'write'],
        resourceMetadata: { resource: url.origin + '/mcp', resource_name: 'NeoDB' },
        clientRegistrationCallback: ({ clientMetadata }) => registrationDecision(clientMetadata),
      });
      providers.set(url.origin, provider);
    }
    return provider.fetch(request, env, ctx);
  },
};
