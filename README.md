# NeoDB MCP

[English](README.en.md)

在自己的助手里搜索和管理 NeoDB 书影音。服务运行在你自己的 Cloudflare Worker 上，个人使用可以从免费套餐开始。用 OAuth 时，每个人用自己的 NeoDB 账号登录。

| 你想做什么 | 可以对助手说 |
| --- | --- |
| 搜索作品、比较版本、看详情 | “搜《尼罗河上的惨案》这本书，列出译者和出版社。” |
| 查看书架、批量查标记 | “列出我看完的电影。”或“这几部里哪些我已经看过？” |
| 加入待看、评分、写短评 | “把前两部加入待看。”或“把这部标为看过，打 8 分，短评写‘结尾很精彩’。” |
| 获得推荐、导入条目 | “根据我的观影记录推荐 5 部电影。”或“从这个豆瓣链接导入条目。” |

批量操作每次最多 20 项。新标记默认仅自己可见，批量加入待看会保留已有状态。从链接导入会向 NeoDB 公共目录添加作品。

## 开始之前

准备一个 NeoDB 账号，和一个可以创建 Worker、并已启用 `workers.dev` 子域名的 Cloudflare 账号。个人使用可以放在 [Workers 免费额度](https://developers.cloudflare.com/workers/platform/limits/)里。部署完成后，可以把同一个地址接给 ChatGPT、Claude、Grok、Codex、Cursor，或其他支持远程 MCP 的助手。

## 用助手安装

安装步骤只写在 [SKILL.md](SKILL.md) 里。助手会按这份说明检查环境、部署、确认地址，并帮你接到正在用的助手。令牌只在你自己的终端里输入，不要贴到聊天里。

在 macOS 或 Linux 的终端运行这一条。它会把同一份文件装进 Codex 和 Claude Code：

```sh
mkdir -p ~/.agents/skills/neodb-mcp ~/.claude/skills/neodb-mcp && curl -fsSL https://raw.githubusercontent.com/DayuGuo/NeoDB-MCP/v0.3.0/SKILL.md | tee ~/.agents/skills/neodb-mcp/SKILL.md > ~/.claude/skills/neodb-mcp/SKILL.md && test -s ~/.claude/skills/neodb-mcp/SKILL.md
```

这条命令要等仓库打上 `v0.3.0` 标签之后才能下载到文件。然后新开一轮对话，说：「请按 NeoDB MCP 的 skill，帮我部署并接到我正在用的助手。」

不想装文件的话，打开 [v0.3.0 的 SKILL.md](https://github.com/DayuGuo/NeoDB-MCP/blob/v0.3.0/SKILL.md)，全选复制，粘贴到任意助手的新对话里，并加上上面那句话。Windows 上也用这个办法。

代码固定在发布标签 `v0.3.0`，不要直接部署 `main`。自己动手时，打开 `SKILL.md`，按同样的顺序做。以前的 Codex Skill 目录只保留跳转，不再另写一套步骤。
