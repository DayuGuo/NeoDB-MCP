import { DurableObject } from 'cloudflare:workers';
import OAuthProvider from '@cloudflare/workers-oauth-provider';
import { authHandler } from './auth.js';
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
    const callerOrigin = request.headers.get('Origin');
    if (callerOrigin && callerOrigin !== url.origin && callerOrigin !== 'https://chatgpt.com') {
      return new Response(null, { status: 403 });
    }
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
export default {
  fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === '/') return Response.json({ name: 'NeoDB MCP', endpoint: '/mcp', auth: 'OAuth' });
    if (!env.PUBLIC_ORIGIN || !env.NEODB_CLIENT_ID || !env.NEODB_CLIENT_SECRET) {
      return new Response('NeoDB OAuth setup required.', { status: 503 });
    }
    if (url.origin !== env.PUBLIC_ORIGIN) return new Response(null, { status: 404 });
    let provider = providers.get(url.origin);
    if (!provider) {
      provider = new OAuthProvider({
        apiRoute: '/mcp', apiHandler: mcpHandler, defaultHandler: authHandler,
        authorizeEndpoint: '/authorize', tokenEndpoint: '/token', clientRegistrationEndpoint: '/register',
        clientIdMetadataDocumentEnabled: false, scopesSupported: ['read', 'write'], requiredScopes: ['read', 'write'],
        resourceMetadata: { resource: url.origin + '/mcp', resource_name: 'NeoDB' },
        clientRegistrationCallback({ clientMetadata }) {
          // This deployment is intended for ChatGPT web. Accept both documented callback forms.
          const uris = clientMetadata.redirect_uris;
          if (!Array.isArray(uris) || !uris.length || !uris.every(uri =>
            typeof uri === 'string' && /^https:\/\/chatgpt\.com\/(?:connector_platform_oauth_redirect|connector\/oauth\/[A-Za-z0-9_-]+)$/.test(uri))) {
            return { code: 'invalid_redirect_uri', description: 'Use the ChatGPT web OAuth callback.' };
          }
        },
      });
      providers.set(url.origin, provider);
    }
    return provider.fetch(request, env, ctx);
  },
};
