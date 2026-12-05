# NeoDB MCP

[English](README.en.md)

在 ChatGPT 里搜索和管理自己的 NeoDB 书影音。每位用户用自己的 NeoDB 账号登录。服务运行在你自己的 Cloudflare Worker 上，个人使用可以从免费套餐开始。

| 你想做什么 | 可以对 ChatGPT 说 |
| --- | --- |
| 搜索作品、比较版本、看详情 | “搜《尼罗河上的惨案》这本书，列出译者和出版社。” |
| 查看书架、批量查标记 | “列出我看完的电影。”或“这几部里哪些我已经看过？” |
| 加入待看、评分、写短评 | “把前两部加入待看。”或“把这部标为看过，打 8 分，短评写‘结尾很精彩’。” |
| 获得推荐、导入条目 | “根据我的观影记录推荐 5 部电影。”或“从这个豆瓣链接导入条目。” |

批量操作每次最多 20 项。新标记默认仅自己可见，批量加入待看会保留已有状态。从链接导入会向 NeoDB 公共目录添加作品。

## 开始之前

准备一个 NeoDB 账号、一个启用了 `workers.dev` 子域名的 Cloudflare 账号，以及允许添加自定义 MCP 的 ChatGPT 网页版账号。可用的读写功能取决于 ChatGPT 套餐和工作区权限。[ChatGPT 接入和权限](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt) · [Cloudflare 免费额度](https://developers.cloudflare.com/workers/platform/limits/)

## 方式一 · 用 Codex Skill 安装

1. 在 Codex 中输入下面这句话，安装部署 Skill。

   ```text
   $skill-installer 安装 https://github.com/DayuGuo/NeoDB-MCP/tree/main/skills/install-neodb-mcp
   ```

2. 在下一轮对话中输入：

   ```text
   $install-neodb-mcp 把 NeoDB MCP 部署到我的 Cloudflare 账户，并连接 ChatGPT 网页版。
   ```

3. Codex 会检查环境、测试、部署并给出 MCP 地址。在官方页面完成 Cloudflare 登录和 NeoDB 授权即可。如果需要手动填写插件信息，按下文“连接 ChatGPT”的步骤操作。

## 方式二 · 手动安装

1. 安装 Git、Node.js 24 和 pnpm 11.25.0。已有 Node.js 和 npm 时，可用 `npm install -g pnpm@11.25.0` 安装 pnpm。下载项目并运行本地测试。

   ```sh
   git clone https://github.com/DayuGuo/NeoDB-MCP.git
   cd NeoDB-MCP
   pnpm install --frozen-lockfile
   pnpm test
   ```

2. 默认使用 `neodb.social`。如需其他兼容实例，先改 [wrangler.jsonc](wrangler.jsonc) 中的 `NEODB_ORIGIN`。首次部署时，若账户里已有其他项目叫 `neodb-mcp`，也在这个文件中为新 Worker 改一个名字。然后登录并部署。

   ```sh
   pnpm exec wrangler login
   pnpm run deploy
   ```

3. 将示例地址换成上一步输出的 **Worker 根地址**，在同一项目、同一 Cloudflare 账户下运行以下命令。脚本会向 NeoDB 注册应用，把凭据写入 Cloudflare Secrets，并输出以 `/mcp` 结尾的连接地址。

   ```sh
   pnpm run configure:neodb https://neodb-mcp.YOUR-SUBDOMAIN.workers.dev
   ```

## 连接 ChatGPT

1. 打开 ChatGPT 网页版的 **Plugins → + → Add custom MCP server**，名称填 `NeoDB`，地址粘贴上一步输出的完整 `https://…/mcp`。
2. 认证选 **OAuth**。如需选择注册方式，选 **Dynamic Client Registration（DCR）**，客户端 ID 和密钥留空。
3. 创建并连接插件，登录 NeoDB 并授权。返回 ChatGPT 后选择 `@NeoDB`，试一句“列出我最近看完的电影”。能看到自己的记录或空书架，就说明账户已接通。
