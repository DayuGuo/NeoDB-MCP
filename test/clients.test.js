import test from 'node:test';
import assert from 'node:assert/strict';
import { extraRedirects, presentedOwnerTokens, redirectAllowed, sameSecret } from '../src/clients.js';

const extra = extraRedirects('https://hooks.example.com/oauth/callback, http://evil.example/no javascript:alert(1)');

test('OAuth redirects stay on known MCP clients and loopback', () => {
  assert.equal(redirectAllowed('https://chatgpt.com/connector_platform_oauth_redirect'), true);
  assert.equal(redirectAllowed('https://chatgpt.com/connector/oauth/Callback_1'), true);
  assert.equal(redirectAllowed('https://chatgpt.com/connector/oauth/Callback_1/extra'), false);
  assert.equal(redirectAllowed('https://claude.ai/api/mcp/auth_callback'), true);
  assert.equal(redirectAllowed('https://claude.ai/api/mcp/auth_callback/'), false);
  assert.equal(redirectAllowed('https://www.cursor.com/agents/mcp/oauth/callback'), true);
  assert.equal(redirectAllowed('http://127.0.0.1:8787/callback'), true);
  assert.equal(redirectAllowed('http://localhost/callback/abc'), true);
  assert.equal(redirectAllowed('http://[::1]:9/callback'), true);
  assert.equal(redirectAllowed('https://evil.example/callback'), false);
  assert.equal(redirectAllowed('http://127.0.0.1.evil.com/callback'), false);
  assert.equal(redirectAllowed('http://localhost.evil.com/callback'), false);
  assert.equal(redirectAllowed('https://user:pass@claude.ai/api/mcp/auth_callback'), false);
  assert.equal(redirectAllowed('https://hooks.example.com/oauth/callback', extra), true);
  assert.equal(redirectAllowed('https://hooks.example.com/oauth/callback'), false);
  assert.deepEqual(extra, ['https://hooks.example.com/oauth/callback']);
});

test('owner token parsing accepts a raw token or a Bearer scheme', async () => {
  const token = 'a'.repeat(43);
  assert.deepEqual(presentedOwnerTokens('Bearer ' + token), [token]);
  assert.deepEqual(presentedOwnerTokens(token), [token]);
  assert.deepEqual(presentedOwnerTokens('Bearer Bearer ' + token), [token]);
  assert.deepEqual(presentedOwnerTokens('Bearer short'), []);
  assert.equal(await sameSecret(token, token), true);
  assert.equal(await sameSecret(token, 'b'.repeat(43)), false);
  assert.equal(await sameSecret('short', 'short'), false);
  assert.equal(await sameSecret('', ''), false);
  assert.equal(await sameSecret(' '.repeat(40), ''), false);
});
