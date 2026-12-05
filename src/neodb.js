// Only the configured instance receives the user's bearer token.
export const uuidPattern = '[A-Za-z0-9-]{1,64}';
export const itemPath = new RegExp('^/api/(?:book|movie|tv(?:/season|/episode)?|album|game|podcast(?:/episode)?|performance(?:/production)?)/' + uuidPattern + '$');
const markPath = new RegExp('^/api/me/shelf/item/' + uuidPattern + '$');

export class NeoError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function redirectPath(response, origin, allowed) {
  const location = response.headers.get('location') ?? (await response.json()).url;
  const next = new URL(location, origin);
  if (next.origin !== origin || next.username || next.password || next.search || next.hash || !allowed.test(next.pathname)) {
    throw new NeoError('NeoDB 返回了无法识别的条目跳转地址。', 502);
  }
  return next.pathname;
}

function summarizeMark({ item, shelf_type, visibility, rating_grade, comment_text, tags, created_time }) {
  return { item: summarize(item, true), shelf_type, visibility, rating_grade, comment_text, tags, created_time };
}

export function neoClient(origin, token, send = fetch) {
  async function request(path, { body, allowedRedirect, query } = {}) {
    let url = new URL(path, origin);
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined) url.searchParams.set(key, value);
    }
    for (let i = 0; i < 4; i++) {
      const headers = { Accept: 'application/json' };
      if (token) headers.Authorization = 'Bearer ' + token;
      if (body) headers['Content-Type'] = 'application/json';
      const response = await send(url, {
        method: body ? 'POST' : 'GET', headers, redirect: 'manual',
        body: body && JSON.stringify(body), signal: AbortSignal.timeout(12000),
      });
      // NeoDB emits redirects for merged editions as well as catalog imports.
      if (allowedRedirect && response.status === (body ? 307 : 302)) {
        url = new URL(await redirectPath(response, origin, allowedRedirect), origin);
        continue;
      }
      return response;
    }
    throw new NeoError('条目重定向次数过多，请重新搜索。', 502);
  }

  async function checked(response) {
    if (!response.ok) {
      const messages = {
        401: 'NeoDB 授权已失效，请重新连接。', 403: 'NeoDB 未授予这项权限。',
        404: '在 NeoDB 中未找到记录。', 422: 'NeoDB 无法处理这个链接或参数。',
        429: 'NeoDB 请求过于频繁，请稍后再试。',
      };
      throw new NeoError(messages[response.status] ?? ('NeoDB 返回 HTTP ' + response.status), response.status);
    }
    return response.json();
  }

  return {
    async search({ query, category, page = 1, edition_uuid }) {
      const path = edition_uuid ? '/api/book/' + edition_uuid + '/sibling/' : '/api/catalog/search';
      const result = await checked(await request(path, { query: edition_uuid ? { page } : { query, category, page } }));
      const chinese = !query || /\p{Script=Han}/u.test(query);
      const items = result.data.map(item => summarize(item, chinese));
      // Keep search ranking and a usable result even when an optional detail lookup fails.
      const occurrences = new Map();
      for (const item of items) occurrences.set(item.title, (occurrences.get(item.title) ?? 0) + 1);
      const enrich = items.map((item, index) => ({ item, index })).filter(({ item }) =>
        itemPath.test(item.api_url) && needsDetail(item) &&
        (items.length <= 4 || occurrences.get(item.title) > 1 || item.title === query)).slice(0, 4);
      await Promise.all(enrich.map(async ({ item, index }) => {
        try { items[index] = summarize({ ...result.data[index], ...await this.detail(item.api_url) }, chinese); }
        catch { /* The search summary is still valid. */ }
      }));
      return { page, pages: result.pages, count: result.count, items };
    },
    async detail(path) {
      if (!itemPath.test(path)) throw new NeoError('需要搜索结果中的条目 api_url。', 400);
      return checked(await request(path, { allowedRedirect: itemPath }));
    },
    async shelf({ shelf_type, ...params }) {
      const page = await checked(await request('/api/me/shelf/' + shelf_type, { query: params }));
      return { page: params.page ?? 1, pages: page.pages, count: page.count,
        marks: page.data.map(summarizeMark) };
    },
    async personalCandidates() {
      const result = await checked(await request('/api/me/recommendations', { query: { source: 'self', limit: 50 } }));
      return { items: result.data.map(i => summarize(i, true)), seeds: result.seeds ?? {} };
    },
    async similar(id) {
      const result = await checked(await request('/api/catalog/item/' + id + '/similar', { query: { limit: 15 } }));
      return result.data.map(i => summarize(i, true));
    },
    async trending(category) {
      const result = await checked(await request('/api/trending/' + category + '/'));
      return result.map(i => summarize(i, true));
    },
    async marks(ids) {
      const unique = [...new Set(ids)];
      const rows = await checked(await request('/api/me/shelf/items/' + unique.join(',')));
      const byId = new Map(rows.map(row => [row.item.uuid, row]));
      return unique.map(item_uuid => {
        const row = byId.get(item_uuid);
        if (!row) return { item_uuid, status: 'not_returned' };
        return { item_uuid, status: 'marked', ...summarizeMark(row) };
      });
    },
    async ensureWishlist(item_uuid) {
      const path = '/api/me/shelf/item/' + item_uuid;
      const current = await request(path);
      const redirect = async response => {
        const target = await redirectPath(response, origin, markPath);
        return { redirect: target.split('/').pop() };
      };
      if (current.status === 302) return redirect(current);
      if (current.status !== 404) {
        const { shelf_type } = await checked(current);
        return { item_uuid, shelf_type, status: shelf_type === 'wishlist' ? 'already_wishlist' : 'kept_existing' };
      }
      const saved = await request(path, { body: { shelf_type: 'wishlist', visibility: 2, post_to_fediverse: false } });
      if (saved.status === 307) return redirect(saved);
      await checked(saved);
      return { item_uuid, shelf_type: 'wishlist', status: 'added', visibility: 2 };
    },
    async mark({ item_uuid, shelf_type, visibility, rating_grade, comment_text }) {
      const path = '/api/me/shelf/item/' + item_uuid;
      const response = await request(path, { allowedRedirect: markPath });
      const prior = response.status === 404 ? null : await checked(response);
      if (!prior && !shelf_type) throw new NeoError('首次标记需要指定状态。', 400);
      const body = {
        shelf_type: shelf_type ?? prior.shelf_type, visibility: visibility ?? prior?.visibility ?? 2,
        rating_grade: rating_grade ?? prior?.rating_grade ?? 0,
        comment_text: comment_text ?? prior?.comment_text ?? '', tags: prior?.tags ?? [],
        ...(prior?.created_time && { created_time: prior.created_time }), post_to_fediverse: false,
      };
      await checked(await request(path, { body, allowedRedirect: markPath }));
      return { item_uuid: prior?.item?.uuid ?? item_uuid, ...body };
    },
    async importUrl(url) {
      const response = await request('/api/catalog/fetch', { query: { url } });
      if (response.status === 202) return { status: 'pending', source_url: url, retry_after_seconds: 15, stop_after_seconds: 120 };
      if (response.status === 302) {
        const path = await redirectPath(response, origin, itemPath);
        return { status: 'available', api_url: path, item: summarize(await this.detail(path)) };
      }
      await checked(response);
      throw new NeoError('NeoDB 未返回可确认的导入状态。', 502);
    },
  };
}

function needsDetail(item) {
  if (item.category === 'book') return !item.publisher?.length || !item.pub_year || !item.binding || !item.translator?.length;
  if (item.category === 'movie' || item.category === 'tv') return !item.year || !item.director?.length;
  return item.category === 'music' && (!item.artist?.length || !item.year);
}

function summarize(item, chinese = false) {
  const labels = item.localized_title ?? [];
  const display = item.display_title || item.title;
  const zh = labels.filter(label => /^zh(?:-|$)/i.test(label.lang) && label.text);
  const preferred = zh.find(label => label.text === display) ?? zh.find(label => /^zh-(cn|hans)$/i.test(label.lang)) ?? zh[0];
  const title = (chinese && preferred?.text) || display;
  const original = item.orig_title || (item.title !== title ? item.title : undefined);
  const result = { uuid: item.uuid, api_url: item.api_url, category: item.category, type: item.type,
    title, original_title: original, url: item.id, rating: item.rating, author: item.author,
    director: item.director, artist: item.artist, tags: item.tags?.slice(0, 8), pub_date: item.pub_date, year: item.year };
  if (item.category === 'book') Object.assign(result, {
    translator: item.translator, publisher: item.publisher?.length ? item.publisher : item.pub_house,
    pub_year: item.pub_year, isbn: item.isbn, binding: item.binding || item.format, pages: item.pages,
    edition_note: /图像小说|圖像小說|漫画版|漫畫版/u.exec(item.description || item.brief || '')?.[0],
    parent_uuid: item.parent_uuid,
  });
  if (['movie', 'tv', 'music'].includes(item.category)) {
    result.year ??= /^(\d{4})/.exec(item.release_date ?? '')?.[1];
    result.genre = item.genre;
  }
  if (item.category === 'music') result.album_type = item.album_type;
  return result;
}
