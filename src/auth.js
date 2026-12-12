import { AuthorizationError, authorizationErrorRedirect } from '@cloudflare/workers-oauth-provider';

const escape = value => String(value).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');

async function handle(request, env) {
  const url = new URL(request.url);
  const oauth = env.OAUTH_PROVIDER;
  if (url.pathname === '/authorize' && request.method === 'GET') {
    const auth = await oauth.parseAuthRequest(request);
    if (auth.scope.some(s => !['read', 'write', 'offline_access'].includes(s))) {
      return Response.redirect(authorizationErrorRedirect(auth, 'invalid_scope'), 302);
    }
    if (!auth.scope.some(s => s === 'read' || s === 'write')) auth.scope.push('read', 'write');
    const details = await oauth.describeConsent(auth);
    const { handle, headers } = await oauth.beginConsent(auth);
    const canWrite = auth.scope.includes('write');
    headers.set('Content-Type', 'text/html; charset=utf-8');
    const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>连接 NeoDB</title>
<main><h1>授权连接 NeoDB</h1><p>应用 <strong>${escape(details.clientName)}</strong> 请求通过此服务访问你的 NeoDB 账户。
授权将返回 <strong>${escape(details.redirectHost)}</strong>。</p>
<p>允许后，可搜索作品、查看详情并读取你的书架。${canWrite ? '同时允许修改标记、评分和短评，以及从链接导入公共条目。' : ''}</p>
${details.redirectIsLoopback ? '<p><strong>请注意：</strong>授权码会回到你这台电脑。占用该地址的任何本机程序都可能收到它，请确认是你刚刚打开的客户端。</p>' : ''}
<form method="post" action="/authorize"><input type="hidden" name="handle" value="${escape(handle)}">
<button name="decision" value="approve">继续到 NeoDB 授权</button> <button name="decision" value="deny">取消</button></form></main></html>`;
    return new Response(html, { headers });
  }
  if (url.pathname === '/authorize' && request.method === 'POST') {
    const form = await request.formData();
    const handle = String(form.get('handle'));
    if (form.get('decision') !== 'approve') {
      const denial = await oauth.denyConsent(request, handle);
      return new Response(null, { status: 302, headers: denial.headers });
    }
    const approved = await oauth.approveConsent(request, handle);
    const { state, headers } = await oauth.beginUpstream(approved.request, { headers: approved.headers });
    const dest = new URL('/oauth/authorize', env.NEODB_ORIGIN);
    dest.search = new URLSearchParams({ response_type: 'code', client_id: env.NEODB_CLIENT_ID,
      redirect_uri: url.origin + '/callback', state,
      scope: approved.request.scope.includes('write') ? 'read write' : 'read' });
    headers.set('Location', dest.href);
    return new Response(null, { status: 302, headers });
  }
  if (url.pathname === '/callback' && request.method === 'GET') {
    const { request: auth, headers } = await oauth.finishUpstream(request);
    const redirect = location => {
      headers.set('Location', location);
      return new Response(null, { status: 302, headers });
    };
    const code = url.searchParams.get('code');
    if (!code || url.searchParams.has('error')) return redirect(authorizationErrorRedirect(auth, 'access_denied'));
    const tokens = await fetch(new URL('/oauth/token', env.NEODB_ORIGIN), {
      method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(12000),
      body: new URLSearchParams({ grant_type: 'authorization_code', code,
        redirect_uri: url.origin + '/callback', client_id: env.NEODB_CLIENT_ID, client_secret: env.NEODB_CLIENT_SECRET }),
    });
    if (!tokens.ok) return redirect(authorizationErrorRedirect(auth, 'access_denied'));
    const { access_token, scope } = await tokens.json();
    if (!access_token) return redirect(authorizationErrorRedirect(auth, 'access_denied'));
    const me = await fetch(new URL('/api/me', env.NEODB_ORIGIN), {
      headers: { Authorization: 'Bearer ' + access_token }, redirect: 'manual', signal: AbortSignal.timeout(12000),
    });
    if (!me.ok) return redirect(authorizationErrorRedirect(auth, 'access_denied'));
    const { username } = await me.json();
    if (!username) return redirect(authorizationErrorRedirect(auth, 'access_denied'));
    const granted = auth.scope.filter(s => s === 'offline_access' || (scope ?? 'read').split(' ').includes(s));
    const { redirectTo } = await oauth.completeAuthorization({ request: auth,
      userId: encodeURIComponent(username), metadata: {}, scope: granted, props: { token: access_token, username } });
    return redirect(redirectTo);
  }
  return new Response('Not found', { status: 404 });
}

export const authHandler = {
  async fetch(request, env) {
    try { return await handle(request, env); }
    catch (error) {
      if (!(error instanceof AuthorizationError)) throw error;
      if (error.redirectTo) return Response.redirect(error.redirectTo, 302);
      return new Response('授权请求无效或已过期，请在客户端中重新连接。', { status: 400 });
    }
  },
};
