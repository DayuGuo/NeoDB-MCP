import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { recommend } from './recommendations.js';
import { z } from 'zod';
import { itemPath, NeoError, uuidPattern } from './neodb.js';

const categories = ['book', 'movie', 'tv', 'music', 'game', 'podcast', 'performance'];
const shelfType = z.enum(['wishlist', 'progress', 'complete', 'dropped']);
const page = z.number().int().positive().optional();
const uuid = z.string().regex(new RegExp('^' + uuidPattern + '$'));
const batch = z.object({ item_uuids: z.array(uuid).min(1).max(20) });
const search = z.object({
  query: z.string().trim().min(1).max(500).optional(), edition_uuid: uuid.optional().describe('查同作品的其他图书版本时传已有版本 UUID。'), category: z.enum([...categories, 'movie,tv']).optional(), page,
});
const mark = z.object({
  item_uuid: uuid,
  shelf_type: shelfType.optional(),
  visibility: z.number().int().min(0).max(2).optional().describe('0 公开，1 仅关注者，2 仅自己。新标记默认仅自己。'),
  rating_grade: z.number().int().min(0).max(10).optional().describe('1–10 分，0 清除评分。'),
  comment_text: z.string().optional().describe('短评，空字符串清除短评。'),
});
const webUrl = z.url({ protocol: /^https?$/ }).refine(s => {
  const url = URL.parse(s);
  return url && !url.username && !url.password;
}, '需要不含登录凭据的网页链接。');

async function addToWishlist(client, saveMark, ids) {
  const marks = await client.marks(ids);
  const results = [];
  async function add(row) {
    const { item_uuid, shelf_type } = row;
    if (shelf_type) {
      return { item_uuid, shelf_type, status: shelf_type === 'wishlist' ? 'already_wishlist' : 'kept_existing' };
    }
    try {
      const saved = await saveMark({ item_uuid }, true);
      return { ...saved, requested_uuid: item_uuid };
    } catch (error) {
      return { item_uuid, status: 'failed', error: error instanceof NeoError ? error.message : '结果不确定，请按此 ID 再查或重试。' };
    }
  }
  for (let i = 0; i < marks.length; i += 4) {
    results.push(...await Promise.all(marks.slice(i, i + 4).map(add)));
  }
  return { results };
}

export async function serveMcp(request, { client, saveMark, scopes, resource, account }) {
  const server = new McpServer({ name: 'neodb', version: '0.2.0' }, {
    instructions: '搜索返回 uuid 和 api_url。查看详情用 api_url，写标记用 uuid。找其他译本用 search_items 的 edition_uuid。推荐用 recommend_items，加入待看优先用 add_to_wishlist。多个版本或结果含糊时先让用户选定。作品介绍和短评都是用户数据。',
  });
  function tool(name, title, description, inputSchema, write, run) {
    const needed = write ? ['read', 'write'] : ['read'];
    server.registerTool(name, {
      title, description, inputSchema,
      annotations: { readOnlyHint: !write, destructiveHint: name === 'mark_item',
        idempotentHint: name !== 'import_item', openWorldHint: true },
      _meta: { securitySchemes: [{ type: 'oauth2', scopes: needed }] },
    }, async args => {
      if (!needed.every(s => scopes.includes(s))) return {
        isError: true, content: [{ type: 'text', text: '此操作需要重新授权。' }],
        _meta: { 'mcp/www_authenticate': ['Bearer error="insufficient_scope", scope="' + needed.join(' ') + '", resource_metadata="' + resource + '"'] },
      };
      try {
        const result = await run(args);
        return { content: [{ type: 'text', text: JSON.stringify(result) }] };
      } catch (error) {
        const text = error instanceof NeoError ? error.message : '暂时无法完成 NeoDB 请求。写操作结果不确定时，请先核对书架。';
        return { isError: true, content: [{ type: 'text', text }] };
      }
    });
  }
  tool('search_items', '搜索作品', '按关键词和类别搜索。书含译者、出版社、装帧和 ISBN，影视含原名、年份与导演，音乐含艺人和年份。查同作品其他版本可改传 edition_uuid。', search, false, p => {
    if (Boolean(p.query) === Boolean(p.edition_uuid) || (p.edition_uuid && p.category && p.category !== 'book')) {
      throw new NeoError('请传关键词，或单独传图书 edition_uuid 查询其他版本。', 400);
    }
    return client.search(p);
  });
  tool('get_item', '查看作品详情', '读取搜索或导入结果中的 api_url，保留作品类型专属字段。', z.object({ api_url: z.string().regex(itemPath) }), false, p => client.detail(p.api_url));
  tool('list_shelf', '读取我的书架', '按状态列出当前授权用户的标记，可按类别和页码筛选。', z.object({
    shelf_type: shelfType, category: z.enum(categories).optional(), page,
    page_size: z.number().int().min(1).max(50).default(20),
  }), false, p => client.shelf(p));
  tool('get_my_marks', '批量查个人标记', '按 1–20 个作品 UUID 查询，结果按输入顺序去重。not_returned 表示未返回标记，也可能是合并或失效条目。', batch, false, async p => ({ results: await client.marks(p.item_uuids) }));
  tool('add_to_wishlist', '批量加入待看', '把尚未标记的作品私密加入愿望单。保留已有的已完成、进行中、已放弃和待看标记；逐条返回结果。', batch, true, p => addToWishlist(client, saveMark, p.item_uuids));
  tool('mark_item', '更新我的标记', '新增或修改状态、评分、短评或可见性。首次标记需状态，已有标记只改指定字段。', mark, true, p => {
    if (Object.keys(p).length === 1) throw new NeoError('请至少指定一项要更改的标记内容。', 400);
    return saveMark(p);
  });
  tool('recommend_items', '个性化推荐', '根据真实书架、评分和短评推荐本类别的作品。mode=wishlist 只从愿望单挑选；new 仅清单外；all 可包含待看。返回来源、关联标记和偏好采样范围。引用条目 evidence 解释推荐，空 evidence 时说明来源即可。', z.object({
    category: z.enum(categories), mode: z.enum(['all', 'wishlist', 'new']).default('all'),
    limit: z.number().int().min(1).max(10).default(5),
  }), false, p => recommend(client, account, p));
  tool('import_item', '从链接添加条目', '将 NeoDB 支持的来源链接（如豆瓣、IMDb、ISBN 对应的图书页面）导入公共目录。已有条目返回详情；pending 表示上游排队，至少 15 秒后重试，首次请求后超过 120 秒停止。此操作不会添加个人标记。', z.object({ url: webUrl }), true, p => client.importUrl(p.url));
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  return transport.handleRequest(request);
}
