---
name: neodb-mcp
description: Install, deploy, and connect a self-hosted NeoDB MCP server on the user's Cloudflare account, then attach it to ChatGPT, Claude, Claude Desktop, Claude Code, Grok, Codex, Cursor, or another remote MCP client. Use for setup and for Chinese requests such as 部署、安装、连接 NeoDB MCP.
---

# NeoDB MCP

Use the person's language. This file is the only install procedure. If a checkout or an older skill disagrees with it, follow this file. It is valid as `~/.claude/skills/neodb-mcp/SKILL.md`, as `~/.agents/skills/neodb-mcp/SKILL.md`, or pasted into a chat.

The server is a Cloudflare Worker. It lets an agent search NeoDB and manage that person's books, films, and music. Each OAuth login uses that person's own NeoDB account. The optional bearer token is different: it acts only as the account of the person who deployed the Worker.

## Secrets

Follow these rules for the whole task.

- Never ask for a token, client secret, password, or authorization code in the chat. Never repeat one if it appears.
- Never put a secret in a command argument, a shell history, a commit, `wrangler.jsonc` `vars`, `.dev.vars`, or `.env`.
- Never read `~/.wrangler`, `.dev.vars`, or shell history to recover a secret.
- The person sets `ACCESS_TOKEN`, `NEODB_TOKEN`, and `EXTRA_REDIRECT_URIS` by running `pnpm exec wrangler secret put NAME` in their own terminal. Wrangler prompts. They type the value there.
- `pnpm run configure:neodb` writes `PUBLIC_ORIGIN`, `NEODB_CLIENT_ID`, and `NEODB_CLIENT_SECRET` itself. Those values are not shown. Run that script as-is. Do not reimplement it, trace it, or log its stdin.
- `pnpm exec wrangler secret list` prints names only. Use it to confirm names. Do not look for a command that prints values.
- If a command fails, quote the error sentence only. If the output contains a long random credential, do not copy it. Tell the person a credential may have been printed and that they should revoke the NeoDB application whose name starts with `NeoDB MCP`, then run the configure script again.

## Pinned release

Deploy tag `v0.3.0` of https://github.com/DayuGuo/NeoDB-MCP. Do not deploy `main`. The repository owner creates that tag on the merge commit after the install skill lands. If the tag is missing, stop and say so. Do not fall back to another branch.

```sh
git clone --branch v0.3.0 --depth 1 https://github.com/DayuGuo/NeoDB-MCP.git
cd NeoDB-MCP
```

If this conversation is already inside that tag's checkout, use it. Confirm `package.json` version is `0.3.0`.

## 1. Prerequisites

Check and stop on the first real gap. Say what is missing and how to fix it. Do not install system packages without asking.

- Git.
- Node.js `>=22.12`, from the `engines` field. Node.js 24 is fine. Older docs that required Node.js 24 were stricter than the package. Check with `node -v`. Point the person at https://nodejs.org/ if Node is missing or too old.
- pnpm `11.25.0`, from the `packageManager` field. Enable it with `corepack enable` and `corepack prepare pnpm@11.25.0 --activate`, or `npm install -g pnpm@11.25.0` when Corepack is unavailable.
- A Cloudflare account that can create a Worker and a `workers.dev` subdomain. Personal use fits the Workers Free plan within its quotas: https://developers.cloudflare.com/workers/platform/limits/
- A NeoDB account on the instance in `wrangler.jsonc`. The default is `https://neodb.social`.

## 2. Install and test

```sh
pnpm install --frozen-lockfile
pnpm test
```

`pnpm test` builds with `wrangler deploy --dry-run` and runs the tests. Fix a failure in this checkout only when the error is local to the machine (a missing Node version, an incomplete install). Do not weaken tests to make them pass.

## 3. Instance and Worker name

- Another NeoDB instance: change `NEODB_ORIGIN` in `wrangler.jsonc` before the first deploy. The configure script reads that file, and the running Worker only sees the value from the last deploy. If you change it later, deploy again before `configure:neodb`.
- The Worker name is `neodb-mcp`. If the signed-in account already has a Worker with that name and the person does not want to replace it, change `name` in `wrangler.jsonc` before the first deploy. Confirm the account and the name with the person.

## 4. Sign in and deploy

```sh
pnpm exec wrangler whoami
```

A non-zero exit here means Wrangler is not logged in yet. That is the cue to log in, not a broken checkout. If that is not the right account, or it asks for login:

```sh
pnpm exec wrangler login
```

The person finishes Cloudflare's browser login. Do not ask for their password.

```sh
pnpm run deploy
```

On a fresh account Wrangler asks to create the `OAUTH_KV` namespace. Create a new one. It may write an account-specific `id` back into `wrangler.jsonc`. That id is not a secret. Do not commit it.

If the terminal cannot answer that prompt, create the namespace and let Wrangler fill in the existing binding. Do not add a second `OAUTH_KV` entry. Then deploy again. Do not commit the id.

```sh
pnpm exec wrangler kv namespace create OAUTH_KV --binding OAUTH_KV --update-config
```

There is no `wrangler subdomain` command. If the account has no `workers.dev` subdomain, `wrangler deploy` asks whether to register one and what to name it. Answer those prompts. If it cannot ask, it prints a Cloudflare dashboard link. The person opens that link, registers the subdomain, and you deploy again. Do not copy an account id into the chat.

From the deploy output, keep the HTTPS origin, such as `https://neodb-mcp.SUBDOMAIN.workers.dev`. Do not invent the subdomain.

## 5. Register the NeoDB OAuth app

Pass the origin only, with no path. A trailing slash is optional.

```sh
pnpm run configure:neodb https://neodb-mcp.SUBDOMAIN.workers.dev
```

The script checks the Worker, registers an application at the instance's `/api/v1/apps`, and pipes `PUBLIC_ORIGIN`, `NEODB_CLIENT_ID`, and `NEODB_CLIENT_SECRET` to `wrangler secret bulk` on stdin. Success prints the MCP URL and those three names. It does not print the values. A second run that already sees HTTP 401 on `/mcp` leaves the existing secrets in place and prints the MCP URL.

The MCP URL is the origin plus `/mcp`.

## 6. Owner bearer, only when a client cannot use OAuth

OAuth is the right connection for ChatGPT, Claude, Claude Code, Codex, and Cursor. Add the bearer when the client only has a static token. Grok's API is that case. The bearer uses the deployer's NeoDB account for everyone who has the token. Do not share it.

The person generates the Worker token on their machine and stores it in a password manager. They do not paste it here.

```sh
openssl rand -base64 32
```

They then run these in the project directory and type each value at Wrangler's prompt:

```sh
pnpm exec wrangler secret put ACCESS_TOKEN
```

For `NEODB_TOKEN`, they sign in to the instance and open `/developer/` (for the default instance, https://neodb.social/developer/). Under **Test Access Token**, they choose **Generate**. The token is shown once. Generating a new one revokes the previous test token, including one they already use somewhere else. They then run:

```sh
pnpm exec wrangler secret put NEODB_TOKEN
```

`ACCESS_TOKEN` must be at least 32 characters. The server accepts `Authorization: Bearer <ACCESS_TOKEN>`, the raw token as the whole header value, or a doubled `Bearer` prefix. Shorter values are ignored.

Confirm with `pnpm exec wrangler secret list`. Expect `PUBLIC_ORIGIN`, `NEODB_CLIENT_ID`, `NEODB_CLIENT_SECRET`, and, when this step was used, `ACCESS_TOKEN` and `NEODB_TOKEN`.

To allow one extra OAuth callback the server does not already know, the person runs `pnpm exec wrangler secret put EXTRA_REDIRECT_URIS` and enters the exact URI from the client's error. Several URIs can be separated by commas or spaces. Each one must be `https`, or `http` on `localhost`, `127.0.0.0/8`, or `::1`. A secret change does not need another deploy. Retry the connection once if the first request still uses the old value.

## 7. Verify the deployment

Replace the host with the deployed origin.

```sh
curl -fsS https://HOST/
curl -fsS https://HOST/.well-known/oauth-protected-resource/mcp
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://HOST/mcp
```

The first body has `"name": "NeoDB MCP"`. The metadata `resource` is `https://HOST/mcp`. The POST returns `401`. These three requests send no bearer token. `503` means the OAuth secrets from step 5 are not in place yet. `404` means this host is not the `PUBLIC_ORIGIN` that was saved. A matching owner bearer with no `NEODB_TOKEN` also returns `503`, but only on a request that actually sends that bearer. If a check fails because the connection is refused, wait briefly and run the same three commands once more.

Tell the person two facts separately: whether these checks passed, and whether a later signed-in tool call passed.

## 8. Connect the client

The URL is always `https://HOST/mcp`. The transport is Streamable HTTP: the client POSTs JSON. `GET` and `DELETE` return `405`. This server does not speak the legacy SSE-only transport. If a client offers a transport menu, choose HTTP or Streamable HTTP, not SSE.

OAuth is authorization-code with PKCE. Dynamic client registration is `POST /register`. The server does not advertise Client ID Metadata Documents, so choose dynamic registration when a dialog asks. Leave the client id and secret empty. Scopes are `read` and `write`. The consent page is in Chinese. It shows the redirect host. The person chooses **继续到 NeoDB 授权**, signs in to NeoDB, and approves. A loopback callback warns that any local program could receive the code. That warning is expected for Claude Code, Codex, and the Cursor desktop app.

Allowed callbacks without extra configuration:

- ChatGPT: `https://chatgpt.com/connector_platform_oauth_redirect` and `https://chatgpt.com/connector/oauth/<id>`
- Claude on the web, Desktop, mobile, and Cowork: `https://claude.ai/api/mcp/auth_callback`
- Cursor on the web and in cloud agents: `https://www.cursor.com/agents/mcp/oauth/callback`
- Loopback for Claude Code, Codex, and Cursor desktop: `http://localhost`, `http://127.0.0.0/8`, or `http://[::1]`, any port and path

Paths below were checked against the vendor docs on 2026-12-12. Follow the labels on the screen when a plan uses different words. Do not invent a menu.

### ChatGPT

Docs: https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt and https://developers.openai.com/api/docs/guides/custom-mcp-server

Custom MCP servers are available to ChatGPT Business and Enterprise/Edu on the web, subject to workspace permissions. Business: admins and owners create them. Enterprise/Edu: admins can grant creation with RBAC. You do not turn on a Developer Mode switch. The current path is Plugins. Mobile cannot add one. ChatGPT's dialog offers OAuth, not a static bearer; use OAuth.

1. Open ChatGPT on the web. Go to **Plugins**.
2. Select the plus button, then **Add custom MCP server**.
3. Name it `NeoDB`. Under **Connection**, paste `https://HOST/mcp`.
4. Choose **OAuth**. If it asks how to register the client, choose **Dynamic Client Registration (DCR)** and leave the client id and secret blank.
5. Acknowledge the risk warning and select **Create as a plugin**.
6. Finish NeoDB's sign-in. In a new chat, type `@` and select NeoDB. Ask it to list the films you have finished. Your records, or an empty shelf, mean the account is connected.

A workspace still on the legacy app form uses **Workspace settings → Apps → Create**, or **Settings → Apps → Create**, then **Scan Tools**. The same URL and OAuth choice apply.

### Claude on the web and in Claude Desktop

Docs: https://claude.com/docs/connectors/custom/add-unlisted, https://claude.com/docs/connectors/building/authentication, and https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp

Claude calls the Worker from Anthropic's network. That includes claude.ai, Claude Desktop, and Cowork. In Claude Desktop, open the same account connectors. Do not add this Worker under Settings → Extensions. That page is for a local desktop extension. The URL must be public HTTPS on port 443.

Individual Free, Pro, Max, and Ultra plans: open the Connectors directory (**Customize → Connectors** in the Help Center wording). Select **Add**, then **Add custom connector**. Free accounts can add one custom connector. Team and Enterprise: an Owner adds it in organization connectors, chooses **Web** if asked, and each member then selects **Connect**.

1. Paste `https://HOST/mcp`. Continue.
2. Keep the name, or set `NeoDB`. Keep a sign-in choice marked **Detected** when it is OAuth or dynamic registration.
3. If the dialog makes you choose: use **OAuth** or **Sign in now**, and **Automatic registration (DCR)** or **Register automatically**. Do not choose Claude's hosted Client ID Metadata Document client. This server does not advertise that method.
4. Select **Add**, then **Connect**, and approve NeoDB.

To use the owner bearer instead, choose **API key**. Where the dialog says **Send as** `Authorization: Bearer`, the person types the token alone, because Claude adds `Bearer`. Where **Request headers** says the value is sent exactly, they type `Bearer`, a space, and the token. They type it in Claude's dialog, not in this chat. Claude stores the header and does not show it again.

### Claude Code

Docs: https://code.claude.com/docs/en/mcp

OAuth, preferred:

```sh
claude mcp add --transport http neodb https://HOST/mcp
```

If it does not open a browser, use `/mcp` inside Claude Code and sign in there. The callback is loopback. Approve the consent warning, then NeoDB.

Bearer, only when they already created `ACCESS_TOKEN`. They run this themselves. The single quotes keep the shell from expanding the variable. They set `NEODB_MCP_TOKEN` in the environment Claude Code reads. Do not substitute the token.

```sh
claude mcp add --transport http neodb 'https://HOST/mcp' --header 'Authorization: Bearer ${NEODB_MCP_TOKEN}'
```

Claude Code tries Streamable HTTP first. Do not pass `--transport sse`.

### Grok

Docs: https://docs.grok.com/grok/connectors (page dated 2026-10-10), https://docs.grok.com/grok/connector-management (page dated 2026-11-23), and https://docs.grok.com/developers/tools/remote-mcp (page dated 2026-12-09).

On https://grok.com/connectors choose **New Connector**, then **Custom**, paste `https://HOST/mcp`, and complete whatever authentication the dialog asks for. The server must be on the public internet. Those pages do not publish an OAuth redirect URI and do not describe the custom-connector fields. If OAuth fails with `invalid_redirect_uri`, the person allows that exact URI with `EXTRA_REDIRECT_URIS` (step 6) and tries again. If the dialog has a token or header field, they enter the owner token there, not in this chat.

Grok Business and Enterprise: a team admin opens the cloud console, selects the team, goes to **Grok Business → Connectors**, chooses **+ Add Connector**, then **Other**, and enters the same URL.

The API is the path those docs actually specify. `authorization` is copied into the `Authorization` header. The docs do not say whether the client also adds `Bearer`. Put the token alone in `authorization`. This server accepts that, a single `Bearer` prefix, and a doubled prefix. Read the token from the environment. Do not write it into source.

```js
mcp({
  server_url: 'https://HOST/mcp',
  server_label: 'neodb',
  authorization: process.env.NEODB_MCP_TOKEN,
})
```

`server_url` must be Streaming HTTP. Grok also accepts legacy SSE. This Worker does not. Use the `/mcp` URL, not an `/sse` URL. `allowed_tools` can limit tools; omitting it exposes all eight.

### Codex CLI

Docs: https://learn.chatgpt.com/docs/extend/mcp

The ChatGPT desktop app, the Codex CLI, and the IDE extension share `~/.codex/config.toml`. A trusted project can use `.codex/config.toml` instead. Do not commit a secret there.

OAuth:

```toml
[mcp_servers.neodb]
url = "https://HOST/mcp"
```

Then the person runs `codex mcp login neodb`. On a machine with no browser, they run `codex mcp login neodb --no-browser`, open the printed URL, and paste the callback URL back into that terminal. The callback URL contains an authorization code. They must not paste it into this chat. Do not set `auth = "chatgpt"`. That mode is for a first-party ChatGPT origin. The default `oauth` mode is the one this server uses. If login does not request scopes, run `codex mcp login neodb --scopes read,write`.

In the Codex TUI, `/mcp` lists the server. In the IDE extension: gear menu, **MCP servers**, **Add server**, choose Streamable HTTP, paste the URL, save, and select **Authenticate** if it asks.

Bearer:

```toml
[mcp_servers.neodb]
url = "https://HOST/mcp"
bearer_token_env_var = "NEODB_MCP_TOKEN"
```

The file names the variable. The person exports `NEODB_MCP_TOKEN` in their own environment.

### Cursor and other remote clients

Cursor's MCP docs (https://cursor.com/docs/mcp, fetched 2026-12-12) put a remote server in `~/.cursor/mcp.json`, or in a project's `.cursor/mcp.json`. A project file is often committed, so it must not contain a token.

```json
{
  "mcpServers": {
    "neodb": {
      "url": "https://HOST/mcp"
    }
  }
}
```

Leave out `headers` and `auth` so Cursor uses dynamic registration. Its documented redirects, both allowed here, are `https://www.cursor.com/agents/mcp/oauth/callback` and `http://localhost:8787/callback`. With dynamic registration the desktop app may register both. Sign in when Cursor asks.

For a bearer, keep the token in the environment:

```json
"headers": {
  "Authorization": "Bearer ${env:NEODB_MCP_TOKEN}"
}
```

Any other client that speaks remote MCP can use the same URL.

- Streamable HTTP: POST JSON to `https://HOST/mcp`. Do not point it at an SSE-only path.
- OAuth: send the unauthenticated request, read `WWW-Authenticate` and `/.well-known/oauth-protected-resource/mcp`, register at `/register` with a callback on the allowlist, then complete the browser login. Public client, PKCE `S256`, scopes `read write`.
- Bearer: send `Authorization: Bearer <ACCESS_TOKEN>` after step 6. This calls NeoDB as the deployer, not as the person sitting at the client.
- A client whose redirect is rejected can be allowed with `EXTRA_REDIRECT_URIS`. Do not open registration to every HTTPS URI. The allowlist is what keeps a stranger's website from receiving an authorization code.

## 9. Finish

Ask the connected client to list the films the person has finished. An empty shelf is a successful connection. Say whether the public checks in step 7 passed, and whether this signed-in call passed. If only the checks passed, the remaining step is the client's sign-in, not another deploy.
