# NeoDB MCP

[简体中文](README.md)

Search NeoDB and manage your books, films and music from your own agent. The server runs on your own Cloudflare Worker and fits the Workers Free plan for personal use within its quotas. With OAuth, each person signs in with their own NeoDB account.

| What you can do | Try asking your agent |
| --- | --- |
| Search, compare editions and see item details | “Find the book *Death on the Nile* and compare publishers and translators.” |
| Browse your shelves and check several items | “List the films I’ve finished.” or “Which of these have I already seen?” |
| Save to a wishlist, rate and review | “Add the first two to my watchlist.” or “Mark this as watched, rate it 8/10 and write ‘Great ending.’” |
| Get recommendations and import items | “Recommend five films based on my viewing history.” or “Import this book from its Open Library link.” |

Batch tools accept up to 20 items. New marks are private by default. Adding to the wishlist preserves existing marks. Importing a source link adds an item to the public NeoDB catalog.

## Before you start

You need a NeoDB account and a Cloudflare account that can create a Worker and already has a `workers.dev` subdomain. Personal use fits the [Workers Free plan](https://developers.cloudflare.com/workers/platform/limits/) within its quotas. After it is deployed, the same URL can be connected to ChatGPT, Claude, Grok, Codex, Cursor, or another agent that speaks remote MCP.

## Install with an agent

The steps live only in [SKILL.md](SKILL.md). The agent checks your machine, deploys the Worker, checks the URL, and connects the agent you actually use. You type tokens in your own terminal. Do not paste them into the chat.

On macOS or Linux, this one command installs the same file for Codex and Claude Code:

```sh
mkdir -p ~/.agents/skills/neodb-mcp ~/.claude/skills/neodb-mcp && curl -fsSL https://raw.githubusercontent.com/DayuGuo/NeoDB-MCP/v0.3.0/SKILL.md | tee ~/.agents/skills/neodb-mcp/SKILL.md > ~/.claude/skills/neodb-mcp/SKILL.md && test -s ~/.claude/skills/neodb-mcp/SKILL.md
```

The download works once the `v0.3.0` tag exists. Start a new chat and say: “Follow the NeoDB MCP skill. Deploy it and connect it to the agent I use.”

To skip the file, open [SKILL.md at v0.3.0](https://github.com/DayuGuo/NeoDB-MCP/blob/v0.3.0/SKILL.md), copy the whole page, paste it into a new chat, and add the same sentence. Use that on Windows too.

The code is pinned to release tag `v0.3.0`. Do not deploy `main`. To do it yourself, follow `SKILL.md` in the same order. The old Codex skill directory is only a pointer, so the steps cannot drift.
