# NeoDB MCP

[简体中文](README.md)

Search NeoDB and manage your books, films and music from ChatGPT. The server runs on your own Cloudflare Worker and fits the Workers Free plan for personal use within its quotas. Each person signs in with their own NeoDB account.

| What you can do | Try asking ChatGPT |
| --- | --- |
| Search, compare editions and see item details | “Find the book *Death on the Nile* and compare publishers and translators.” |
| Browse your shelves and check several items | “List the films I’ve finished.” or “Which of these have I already seen?” |
| Save to a wishlist, rate and review | “Add the first two to my watchlist.” or “Mark this as watched, rate it 8/10 and write ‘Great ending.’” |
| Get recommendations and import items | “Recommend five films based on my viewing history.” or “Import this book from its Open Library link.” |

Batch tools accept up to 20 items. New marks are private by default. Adding to the wishlist preserves existing marks. Importing a source link adds an item to the public NeoDB catalog.

## Before you start

You need a NeoDB account, a Cloudflare account with a `workers.dev` subdomain, and access to custom MCP servers in ChatGPT web. Read and write access depends on your ChatGPT plan and workspace permissions. [ChatGPT access and setup](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt) · [Cloudflare free limits](https://developers.cloudflare.com/workers/platform/limits/)

## Option 1 · Install with a Codex skill

1. In Codex, ask it to install the deployment skill.

   ```text
   $skill-installer install https://github.com/DayuGuo/NeoDB-MCP/tree/main/skills/install-neodb-mcp
   ```

2. On the next turn, ask Codex to deploy it.

   ```text
   $install-neodb-mcp Deploy NeoDB MCP to my Cloudflare account and connect it to ChatGPT web.
   ```

3. Codex checks prerequisites, tests the project, deploys it and returns your MCP URL. Complete the Cloudflare and NeoDB sign-in prompts in your browser. If you need to enter the connection details yourself, follow “Connect ChatGPT” below.

## Option 2 · Install manually

1. Install Git, Node.js 24 and pnpm 11.25.0. If Node.js and npm are already installed, run `npm install -g pnpm@11.25.0` to get pnpm. Download the project and run the local tests.

   ```sh
   git clone https://github.com/DayuGuo/NeoDB-MCP.git
   cd NeoDB-MCP
   pnpm install --frozen-lockfile
   pnpm test
   ```

2. The default instance is `neodb.social`. To use another compatible instance, edit `NEODB_ORIGIN` in [wrangler.jsonc](wrangler.jsonc) first. For a first-time install, change the Worker name there if another project in your account already uses `neodb-mcp`. Sign in and deploy.

   ```sh
   pnpm exec wrangler login
   pnpm run deploy
   ```

3. Replace the example below with the **Worker root URL** printed by Wrangler. Run the command from the same project using the same Cloudflare account. It registers the NeoDB OAuth app, stores its credentials in Cloudflare Secrets and prints your connection URL ending in `/mcp`.

   ```sh
   pnpm run configure:neodb https://neodb-mcp.YOUR-SUBDOMAIN.workers.dev
   ```

## Connect ChatGPT

1. In ChatGPT web, open **Plugins → + → Add custom MCP server**. Name it `NeoDB` and paste the full `https://…/mcp` URL printed above.
2. Select **OAuth**. If asked how to register the client, choose **Dynamic Client Registration (DCR)** and leave the client ID and secret blank.
3. Create and connect the plugin, then sign in to NeoDB and approve access. Back in ChatGPT, select `@NeoDB` and ask “List the films I’ve finished.” Seeing your records or an empty shelf confirms the account is connected.
