import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

test('OAuth linking and all eight MCP tools on workerd', async t => {
  const origin = 'https://neodb-mcp.example.org';
  const callback = 'https://chatgpt.com/connector_platform_oauth_redirect';
  const item = { uuid: 'Book1', api_url: '/api/book/Book1', title: '沙丘', category: 'book', author: ['Frank Herbert'] };
  let mark = { shelf_type: 'progress', visibility: 1, tags: ['科幻'], rating_grade: 6,
    comment_text: '读到第二章', created_time: '2023-04-01T09:00:00Z', item };
  let importing = true;
  let added;
  let writes = 0;
  const fresh = { ...item, uuid: 'New', title: 'New Book', api_url: '/api/book/New' };
  const other = { ...fresh, uuid: 'Other', api_url: '/api/book/Other' };
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: true, scriptPath: 'dist/worker.js', compatibilityDate: '2026-05-01', compatibilityFlags: ['nodejs_compat'],
    bindings: { PUBLIC_ORIGIN: origin, NEODB_ORIGIN: 'https://neo.example', NEODB_CLIENT_ID: 'upstream-client', NEODB_CLIENT_SECRET: 'test-secret',
      EXTRA_REDIRECT_URIS: 'https://hooks.example.com/oauth/callback' },
    kvNamespaces: ['OAUTH_KV'], durableObjects: { MARK_WRITER: { className: 'MarkWriter', useSQLite: true } },
    outboundService: async req => {
      const u = new URL(req.url);
      assert.equal(u.origin, 'https://neo.example');
      if (u.pathname === '/oauth/token') {
        assert.equal((await req.formData()).get('redirect_uri'), origin + '/callback');
        return Response.json({ access_token: 'upstream-token', scope: 'read write' });
      }
      assert.equal(req.headers.get('Authorization'), 'Bearer upstream-token');
      if (u.pathname.startsWith('/api/me/shelf/items/')) {
        const ids = u.pathname.split('/').pop().split(',');
        return Response.json([added, mark].filter(m => m && ids.includes(m.item.uuid)));
      }
      switch (u.pathname) {
        case '/api/me': return Response.json({ username: 'reader' });
        case '/api/catalog/search':
          assert.equal(u.searchParams.get('query'), 'Dune & 沙丘');
          assert.equal(u.searchParams.get('category'), 'book');
          return Response.json({ data: [item], count: 1, pages: 1 });
        case '/api/me/shelf/progress': return Response.json({ data: [mark], count: 1, pages: 1 });
        case '/api/me/shelf/item/Book1':
          if (req.method === 'GET') return Response.json(mark);
          mark = { ...await req.json(), item };
          return Response.json({ message: 'ok' });
        case '/api/book/Book1': return Response.json({ ...item, pub_year: 2006, publisher: ['人民文学出版社'], translator: ['宫英海'], binding: '平装', isbn: '12345' });
        case '/api/book/Book1/sibling/': return Response.json({ data: [other], count: 1, pages: 1 });
        case '/api/book/Other': return Response.json(other);
        case '/api/me/shelf/item/Bad': return Response.json({}, { status: 403 });
        case '/api/me/shelf/item/New':
          if (req.method === 'GET') return added ? Response.json(added) : Response.json({}, { status: 404 });
          writes++;
          added = { ...await req.json(), item: fresh };
          return Response.json({ message: 'OK' });
        case '/api/me/shelf/complete': return Response.json({ data: [{ ...mark, shelf_type: 'complete' }], count: 1, pages: 1 });
        case '/api/me/shelf/wishlist': return Response.json({ data: [added], count: 1, pages: 1 });
        case '/api/me/recommendations':
          assert.equal(u.searchParams.get('source'), 'self');
          return Response.json({ data: [item, fresh, other], seeds: { New: ['Book1'], Other: ['Book1'] } });
        case '/api/catalog/item/Book1/similar': return Response.json({ data: [other] });
        case '/api/trending/book/': return Response.json([]);

        case '/api/catalog/fetch':
          if (importing) { importing = false; return Response.json({}, { status: 202 }); }
          return new Response(null, { status: 302, headers: { Location: item.api_url } });
        default: throw Error('Unexpected upstream request ' + u.pathname);
      }
    },
  }));
  t.after(() => mf.dispose());
  const send = (path, init) => mf.dispatchFetch(new URL(path, origin).href, { ...init, redirect: 'manual' });
  const response = await send('/mcp', { method: 'POST' });
  assert.equal(response.status, 401);
  const resource = await (await send('/.well-known/oauth-protected-resource/mcp')).json();
  assert.equal(resource.resource, origin + '/mcp');
  const register = (name, uris) => send('/register', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_name: name, redirect_uris: uris, token_endpoint_auth_method: 'none' }) });
  const registered = await register('Test ChatGPT client', [callback]);
  assert.equal(registered.status, 201);
  assert.equal((await register('Claude', ['https://claude.ai/api/mcp/auth_callback'])).status, 201);
  assert.equal((await register('Cursor', ['https://www.cursor.com/agents/mcp/oauth/callback', 'http://localhost:8787/callback'])).status, 201);
  assert.equal((await register('Codex', ['http://127.0.0.1:9/callback/XuuuHAzzHOni'])).status, 201);
  assert.equal((await register('Owner extra', ['https://hooks.example.com/oauth/callback'])).status, 201);
  const deniedRegistration = await register('Evil', ['https://evil.example/callback']);
  assert.equal(deniedRegistration.status, 400);
  assert.equal((await deniedRegistration.json()).error, 'invalid_redirect_uri');
  assert.equal((await register('Mixed', ['https://claude.ai/api/mcp/auth_callback', 'https://evil.example/callback'])).status, 400);
  assert.equal((await register('Lookalike', ['http://127.0.0.1.evil.com/callback'])).status, 400);
  const { client_id } = await registered.json();
  const verifier = 'test-verifier-for-neodb-authorization-code-flow-1234567';
  const parameters = new URLSearchParams({ client_id, redirect_uri: callback, response_type: 'code',
    resource: resource.resource, scope: 'read write', state: 'test-client-state', code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(verifier).digest('base64url') });
  const local = await register('Loopback warning', ['http://127.0.0.1:8787/callback']);
  assert.equal(local.status, 201);
  const localPage = await send('/authorize?' + new URLSearchParams({ ...Object.fromEntries(parameters), client_id: (await local.json()).client_id,
    redirect_uri: 'http://127.0.0.1:8787/callback', state: 'local' }));
  assert.equal(localPage.status, 200);
  assert.match(await localPage.text(), /请注意/);
  const unsupported = new URLSearchParams(parameters);
  unsupported.set('scope', 'unknown');
  const denied = await send('/authorize?' + unsupported);
  assert.equal(denied.status, 302);
  assert.equal(new URL(denied.headers.get('location')).searchParams.get('error'), 'invalid_scope');
  const authorize = await send('/authorize?' + parameters);
  assert.equal(authorize.status, 200);
  const handle = (await authorize.text()).match(/name="handle" value="([^"]+)"/)[1];
  const cookies = r => r.headers.getSetCookie().map(s => s.split(';')[0]).join('; ');
  const accepted = await send('/authorize', { method: 'POST', headers: { Cookie: cookies(authorize), Origin: origin },
    body: new URLSearchParams({ handle, decision: 'approve' }) });
  assert.equal(accepted.status, 302, await accepted.text());
  const upstream = new URL(accepted.headers.get('location'));
  assert.equal(upstream.origin, 'https://neo.example');
  const linked = await send('/callback?' + new URLSearchParams({ code: 'neo-code', state: upstream.searchParams.get('state') }),
    { headers: { Cookie: cookies(accepted) } });
  assert.equal(linked.status, 302, await linked.text());
  const back = new URL(linked.headers.get('location'));
  assert.equal(back.origin, 'https://chatgpt.com');
  assert.equal(back.searchParams.get('state'), 'test-client-state');
  const exchange = await send('/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'authorization_code', client_id,
    code: back.searchParams.get('code'), code_verifier: verifier, redirect_uri: callback, resource: resource.resource }) });
  const tokens = await exchange.json();
  assert.ok(tokens.access_token);
  const transport = new StreamableHTTPClientTransport(new URL(resource.resource), {
    requestInit: { headers: { Authorization: 'Bearer ' + tokens.access_token } },
    fetch: (url, init) => send(String(url), init),
  });
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(transport);
  t.after(() => client.close());
  const crossTransport = new StreamableHTTPClientTransport(new URL(resource.resource), {
    requestInit: { headers: { Authorization: 'Bearer ' + tokens.access_token, Origin: 'https://claude.ai' } },
    fetch: (url, init) => send(String(url), init),
  });
  const cross = new Client({ name: 'claude-origin', version: '1' });
  await cross.connect(crossTransport);
  t.after(() => cross.close());
  assert.equal((await cross.listTools()).tools.length, 8);
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map(tool => tool.name).sort(), ['add_to_wishlist', 'get_item', 'get_my_marks', 'import_item', 'list_shelf', 'mark_item', 'recommend_items', 'search_items']);
  const call = async (name, args) => {
    const result = await client.callTool({ name, arguments: args });
    assert.ok(!result.isError, result.content[0].text);
    return JSON.parse(result.content[0].text);
  };
  const found = await call('search_items', { query: 'Dune & 沙丘', category: 'book' });
  assert.equal((await call('get_item', { api_url: found.items[0].api_url })).title, '沙丘');
  assert.equal(found.items[0].isbn, '12345');
  assert.deepEqual(found.items[0].translator, ['宫英海']);
  assert.equal((await call('search_items', { edition_uuid: 'Book1' })).items[0].uuid, 'Other');
  assert.equal((await call('list_shelf', { shelf_type: 'progress' })).marks[0].rating_grade, 6);
  await Promise.all([call('mark_item', { item_uuid: 'Book1', rating_grade: 9 }), call('mark_item', { item_uuid: 'Book1', comment_text: '读完了' })]);
  assert.deepEqual([mark.rating_grade, mark.comment_text, mark.tags, mark.visibility, mark.created_time], [9, '读完了', ['科幻'], 1, '2023-04-01T09:00:00Z']);
  const marks = await call('get_my_marks', { item_uuids: ['Missing', 'Book1', 'Missing'] });
  assert.deepEqual(marks.results.map(m => m.status), ['not_returned', 'marked']);
  const insert = () => call('add_to_wishlist', { item_uuids: ['New', 'Book1', 'Bad', 'New'] });
  const inserted = await Promise.all([insert(), insert()]);
  assert.equal(writes, 1);
  assert.deepEqual(inserted.map(r => r.results[0].status).sort(), ['added', 'already_wishlist']);
  assert.ok(inserted.every(r => r.results[1].status === 'kept_existing' && r.results[2].status === 'failed'));
  assert.equal(added.visibility, 2);
  const lookup = await call('get_my_marks', { item_uuids: ['Book1', 'New'] });
  assert.deepEqual(lookup.results.map(m => m.shelf_type), ['progress', 'wishlist']);
  for (const [mode, expected] of [['all', ['New', 'Other']], ['new', ['Other']], ['wishlist', ['New']]]) {
    const rec = await call('recommend_items', { category: 'book', mode });
    assert.deepEqual(rec.items.map(c => c.item.uuid).sort(), expected);
    assert.ok(rec.items.every(c => c.evidence[0].rating_grade === 9 && c.evidence[0].comment_text === '读完了'));
  }
  const source = { url: 'https://book.douban.com/subject/123/' };
  for (const url of ['no link', 'ftp://example.org/file', 'https://user:pass@example.org/']) {
    const rejected = await client.callTool({ name: 'import_item', arguments: { url } });
    assert.ok(rejected.isError);
  }
  assert.equal((await call('import_item', source)).status, 'pending');
  assert.equal((await call('import_item', source)).item.uuid, item.uuid);
});

test('the owner bearer acts as the deployer and ignores browser Origin', async t => {
  const origin = 'https://neodb-mcp.example.org';
  const access = 'a'.repeat(43);
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: true, scriptPath: 'dist/worker.js', compatibilityDate: '2026-05-01', compatibilityFlags: ['nodejs_compat'],
    bindings: { PUBLIC_ORIGIN: origin, NEODB_ORIGIN: 'https://neo.example', NEODB_CLIENT_ID: 'upstream-client', NEODB_CLIENT_SECRET: 'test-secret',
      ACCESS_TOKEN: access, NEODB_TOKEN: 'neo-owner' },
    kvNamespaces: ['OAUTH_KV'], durableObjects: { MARK_WRITER: { className: 'MarkWriter', useSQLite: true } },
    outboundService: async req => {
      const u = new URL(req.url);
      assert.equal(u.origin, 'https://neo.example');
      assert.equal(req.headers.get('Authorization'), 'Bearer neo-owner');
      if (u.pathname === '/api/me') return Response.json({ username: 'owner' });
      if (u.pathname === '/api/me/shelf/complete') return Response.json({ data: [], count: 0, pages: 0 });
      throw Error('Unexpected upstream request ' + u.pathname);
    },
  }));
  t.after(() => mf.dispose());
  const send = (url, init) => mf.dispatchFetch(String(url), init);
  async function connect(authorization) {
    const transport = new StreamableHTTPClientTransport(new URL(origin + '/mcp'), {
      requestInit: { headers: { Authorization: authorization, Origin: 'https://grok.com' } },
      fetch: send,
    });
    const client = new Client({ name: 'owner', version: '1' });
    await client.connect(transport);
    t.after(() => client.close());
    return client;
  }
  const owner = await connect('Bearer ' + access);
  const shelf = await owner.callTool({ name: 'list_shelf', arguments: { shelf_type: 'complete' } });
  assert.ok(!shelf.isError, shelf.content?.[0]?.text);
  await connect(access);
  await connect('Bearer Bearer ' + access);
  await assert.rejects(connect('Bearer ' + 'b'.repeat(43)));
  const missing = new Miniflare(convertV4MiniflareOptions({
    modules: true, scriptPath: 'dist/worker.js', compatibilityDate: '2026-05-01', compatibilityFlags: ['nodejs_compat'],
    bindings: { PUBLIC_ORIGIN: origin, NEODB_ORIGIN: 'https://neo.example', ACCESS_TOKEN: access },
    kvNamespaces: ['OAUTH_KV'], durableObjects: { MARK_WRITER: { className: 'MarkWriter', useSQLite: true } },
  }));
  t.after(() => missing.dispose());
  const unfinished = await missing.dispatchFetch(origin + '/mcp', { method: 'POST', headers: { Authorization: 'Bearer ' + access } });
  assert.equal(unfinished.status, 503);
  const neoToken = 'n'.repeat(43);
  const wrongBearer = await mf.dispatchFetch(origin + '/mcp', { method: 'POST', headers: { Authorization: 'Bearer ' + neoToken } });
  assert.equal(wrongBearer.status, 401);
});

test('a missing, empty, blank, or short owner token never authorizes', async () => {
  const origin = 'https://neodb-mcp.example.org';
  const presented = 'p'.repeat(43);
  const base = { PUBLIC_ORIGIN: origin, NEODB_ORIGIN: 'https://neo.example', NEODB_CLIENT_ID: 'upstream-client', NEODB_CLIENT_SECRET: 'test-secret' };
  async function status(bindings, authorization) {
    const mf = new Miniflare(convertV4MiniflareOptions({
      modules: true, scriptPath: 'dist/worker.js', compatibilityDate: '2026-05-01', compatibilityFlags: ['nodejs_compat'],
      bindings, kvNamespaces: ['OAUTH_KV'], durableObjects: { MARK_WRITER: { className: 'MarkWriter', useSQLite: true } },
    }));
    const response = await mf.dispatchFetch(origin + '/mcp', { method: 'POST', headers: { Authorization: authorization } });
    await mf.dispose();
    return response.status;
  }
  assert.equal(await status(base, 'Bearer ' + presented), 401);
  assert.equal(await status({ ...base, ACCESS_TOKEN: '' }, 'Bearer ' + presented), 401);
  assert.equal(await status({ ...base, ACCESS_TOKEN: 'short' }, 'Bearer short'), 401);
  assert.equal(await status({ ...base, ACCESS_TOKEN: ' '.repeat(40) }, 'Bearer ' + ' '.repeat(40)), 401);
  assert.equal(await status({ ...base, ACCESS_TOKEN: presented, NEODB_TOKEN: 'n'.repeat(43) }, 'Bearer ' + 'n'.repeat(43)), 401);
});
