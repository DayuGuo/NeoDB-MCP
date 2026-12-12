// Personal-server allowlist. OAuth clients must use a known MCP callback or a
// loopback redirect (RFC 8252). Anything else needs an exact URI the owner set.
const CHATGPT = /^https:\/\/chatgpt\.com\/(?:connector_platform_oauth_redirect|connector\/oauth\/[A-Za-z0-9_-]+)$/;
const EXACT = new Set([
  'https://claude.ai/api/mcp/auth_callback',
  'https://www.cursor.com/agents/mcp/oauth/callback',
]);

function loopback(hostname) {
  const host = hostname.toLowerCase();
  if (host === 'localhost' || host === '::1' || host === '[::1]') return true;
  const ipv4 = /^127\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  return ipv4 !== null && ipv4.slice(1).every(octet => Number(octet) <= 255);
}

function parsable(uri) {
  if (typeof uri !== 'string' || uri.length === 0 || uri.length > 2000) return null;
  let url;
  try { url = new URL(uri); }
  catch { return null; }
  if (url.username || url.password || url.hash) return null;
  return url;
}

export function extraRedirects(value) {
  if (typeof value !== 'string') return [];
  const out = [];
  for (const part of value.split(/[\s,]+/)) {
    const url = parsable(part);
    if (!url || out.includes(part)) continue;
    const allowed = url.protocol === 'https:' || (url.protocol === 'http:' && loopback(url.hostname));
    if (allowed) out.push(part);
  }
  return out;
}

export function redirectAllowed(uri, extra = []) {
  const url = parsable(uri);
  if (!url) return false;
  if (url.protocol === 'http:' && loopback(url.hostname)) return true;
  if (url.protocol !== 'https:') return false;
  if (CHATGPT.test(uri)) return true;
  if (!url.search && EXACT.has(url.origin + url.pathname)) return true;
  return extra.includes(uri);
}

// Grok's API docs put `authorization` into the Authorization header without
// saying whether they add a Bearer scheme. Accept the raw token, one Bearer
// prefix, or a doubled prefix. Ignore anything shorter than 32 characters.
export function presentedOwnerTokens(header) {
  if (typeof header !== 'string') return [];
  const tokens = [];
  const push = value => {
    if (value.length >= 32 && !tokens.includes(value)) tokens.push(value);
  };
  const trimmed = header.trim();
  if (/^\S+$/.test(trimmed)) push(trimmed);
  let rest = trimmed;
  while (/^bearer\s+/i.test(rest)) {
    rest = rest.replace(/^bearer\s+/i, '');
    if (/^\S+$/.test(rest)) push(rest);
  }
  return tokens;
}

export async function sameSecret(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string' || left.length < 32 || right.length < 32) return false;
  const encode = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest('SHA-256', encode.encode(left)),
    crypto.subtle.digest('SHA-256', encode.encode(right)),
  ]);
  const leftBytes = new Uint8Array(a);
  const rightBytes = new Uint8Array(b);
  let diff = leftBytes.length ^ rightBytes.length;
  for (let i = 0; i < leftBytes.length; i++) diff |= leftBytes[i] ^ rightBytes[i];
  return diff === 0;
}
