---
name: install-neodb-mcp
description: Deploy or reconnect the NeoDB MCP server on a user's Cloudflare Workers account and set up its OAuth connection in ChatGPT web. Use for installing or configuring the server, including requests in Chinese.
---

# Install NeoDB MCP

Use the user's language. If the current checkout contains the `neodb-remote-mcp` package and `scripts/configure-neodb.js`, work there. Otherwise clone `https://github.com/DayuGuo/NeoDB-MCP.git` into a new project directory. Use that checkout's README.md (Chinese) or README.en.md (English) for the manual procedure. The globally installed skill directory contains instructions only.

1. For a new deployment, check Git, Node.js and the pnpm version pinned in package.json. The documented combination uses Node.js 24. Run `pnpm install --frozen-lockfile` and `pnpm test` in the checkout.
2. Check `pnpm exec wrangler whoami`. If sign-in is needed, start `pnpm exec wrangler login` and let the user finish authorization in their browser. Confirm the target from the user's deployment request and the account Wrangler reports. Use the configured NeoDB instance and Worker name. For a new installation, choose an unused name if the default belongs to another project. For an existing installation, use its name and account.
3. Run `pnpm run deploy` and capture the actual HTTPS root URL from its output. Pass that URL to `pnpm run configure:neodb <root-url>` in the same checkout. The script manages NeoDB registration and Cloudflare Secrets. Keep passwords and tokens in the providers' sign-in pages. For a connection-only request with an existing URL, go directly to verification.
4. Verify the public endpoint. GET the root and check the JSON name is `NeoDB MCP`. GET `/.well-known/oauth-protected-resource/mcp` and confirm its `resource` is that origin plus `/mcp`. An unauthenticated POST to `/mcp` should return 401. A 503 indicates missing configuration.
5. Use the ChatGPT plugin setup in the checkout README. Reuse an existing NeoDB plugin for the same URL if present. If browser interaction is available, help set up the connection and let the user approve the official sign-in prompts. Otherwise provide the verified URL and the short connection steps. Test through the connected tool by reading one shelf if accessible. Report separately whether the endpoint and the signed-in connection were verified.
