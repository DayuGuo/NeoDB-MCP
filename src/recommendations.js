// Per-isolate, short-lived summaries. No tokens are retained; shelf membership is always checked live.
const profiles = new Map();
const ttl = 10 * 60 * 1000;
const pageSize = 25;

async function sampleShelf(client, shelf_type, category) {
  const fetchPage = page => client.shelf({ shelf_type, category, page, page_size: pageSize });
  const first = await fetchPage(1);
  const last = Math.max(1, first.pages);
  const pages = new Set([1, Math.round(1 + (last - 1) / 3), Math.round(1 + 2 * (last - 1) / 3), last]);
  pages.delete(1);
  const rest = await Promise.all([...pages].map(fetchPage));
  const rows = [first, ...rest].flatMap(p => p.marks);
  return { rows, total: first.count, sampled: rows.length };
}

// Specials and sequels can carry separate UUIDs but express the same preference.
function titleGroup(title) {
  return (title ?? '').normalize('NFKC').toLowerCase().split(/[:：]|\s[-–—]\s|[（(]/u)[0]
    .replace(/(?:第[一二三四五六七八九十0-9]+[季部]|\s+(?:part\s+)?[0-9]+)$/iu, '').trim();
}

function distinctFirst(entries, keyFor) {
  const keys = new Set();
  const first = [];
  const repeats = [];
  for (const entry of entries) {
    const key = keyFor(entry);
    (keys.has(key) ? repeats : first).push(entry);
    keys.add(key);
  }
  return [...first, ...repeats];
}

function evidence(mark) {
  return { item_uuid: mark.item.uuid, title: mark.item.title, rating_grade: mark.rating_grade,
    comment_text: mark.comment_text?.slice(0, 240) || undefined };
}

async function tasteProfile(client, key, category) {
  const cached = profiles.get(key);
  if (cached && Date.now() - cached.time < ttl) return cached;
  const { rows, total, sampled } = await sampleShelf(client, 'complete', category);
  const positive = rows.filter(m => m.rating_grade >= 7).sort((a, b) =>
    Number(Boolean(b.comment_text)) - Number(Boolean(a.comment_text)) || b.rating_grade - a.rating_grade);
  const profile = { time: Date.now(), total, sampled, anchors: distinctFirst(positive, m => titleGroup(m.item.original_title || m.item.title)).slice(0, 18) };
  if (profiles.size >= 24) profiles.delete(profiles.keys().next().value);
  profiles.set(key, profile);
  return profile;
}

function sharedTraits(a, b) {
  const shared = new Set();
  for (const key of ['director', 'author', 'artist', 'genre', 'tags']) {
    for (const v of a[key] ?? []) if (b[key]?.includes(v)) shared.add(v);
  }
  return [...shared].slice(0, 3);
}

export async function recommend(client, account, { category, mode, limit }) {
  const profile = await tasteProfile(client, JSON.stringify([account, category]), category);
  const bySeed = new Map(profile.anchors.map(m => [m.item.uuid, m]));
  const candidates = new Map();
  const warnings = [];
  function add(item, source, seedIds = []) {
    if (item.category !== category || !item.uuid) return;
    let candidate = candidates.get(item.uuid);
    if (!candidate) {
      candidate = { item, sources: new Set(), seedIds: new Set() };
      candidates.set(item.uuid, candidate);
    }
    candidate.sources.add(source);
    for (const id of seedIds) candidate.seedIds.add(id);
  }
  async function optional(name, fn) {
    try { await fn(); }
    catch (e) {
      if ([401, 403, 429].includes(e.status)) throw e;
      warnings.push(name + '暂不可用');
    }
  }
  let wishlistIds;
  if (mode === 'wishlist') {
    const shelf = await sampleShelf(client, 'wishlist', category);
    wishlistIds = new Set(shelf.rows.map(m => m.item.uuid));
    for (const mark of shelf.rows) add(mark.item, 'wishlist');
  }
  await optional('个人推荐', async () => {
    const personal = await client.personalCandidates();
    for (const item of personal.items) add(item, 'personal', personal.seeds[item.uuid]);
  });
  await Promise.all(profile.anchors.slice(0, 3).map(mark => optional('相似作品', async () => {
    for (const item of await client.similar(mark.item.uuid)) add(item, 'similar', [mark.item.uuid]);
  })));
  // Fetch real marks for recommendation seeds outside the sampled history.
  const missing = [...new Set([...candidates.values()].flatMap(c => [...c.seedIds]))].filter(id => !bySeed.has(id)).slice(0, 20);
  if (missing.length) {
    for (const row of await client.marks(missing)) {
      if (row.status === 'marked' && row.shelf_type === 'complete' && row.rating_grade >= 7) bySeed.set(row.item_uuid, row);
    }
  }
  function rank(candidate) {
    const linked = [...candidate.seedIds].map(id => bySeed.get(id)).filter(Boolean);
    let match;
    if (!linked.length) {
      for (const mark of profile.anchors) {
        const traits = sharedTraits(candidate.item, mark.item);
        if (traits.length && (!match || traits.length > match.traits.length)) match = { mark, traits };
      }
    }
    const reasons = linked.slice(0, 2).map(mark => ({ basis: 'upstream_seed', ...evidence(mark) }));
    if (match) reasons.push({ basis: 'shared_metadata', shared: match.traits, ...evidence(match.mark) });
    const score = linked.length * 5 + (match?.traits.length ?? 0) + Number(candidate.sources.has('personal')) * 2;
    return { ...candidate, score, evidence: reasons };
  }
  const results = [];
  const checkedIds = new Set();
  async function select() {
    const ranked = [...candidates.values()].filter(c => !checkedIds.has(c.item.uuid)).map(rank).sort((a, b) =>
      b.score - a.score || Number(wishlistIds?.has(b.item.uuid) ?? false) - Number(wishlistIds?.has(a.item.uuid) ?? false));
    // Give distinct taste signals a chance before choosing another title for the same seed.
    const linked = ranked.filter(c => c.evidence[0]?.item_uuid);
    const unlinked = ranked.filter(c => !c.evidence[0]?.item_uuid);
    const byTaste = distinctFirst(linked, c => titleGroup(c.evidence[0].title) || c.evidence[0].item_uuid);
    const ordered = distinctFirst([...byTaste, ...unlinked], c => titleGroup(c.item.original_title || c.item.title) || c.item.uuid);
    for (let i = 0; i < ordered.length && results.length < limit; i += 20) {
      const batch = ordered.slice(i, i + 20);
      const rows = await client.marks(batch.map(c => c.item.uuid));
      const states = new Map(rows.map(m => [m.item_uuid, m.shelf_type]));
      for (const c of batch) {
        checkedIds.add(c.item.uuid);
        const state = states.get(c.item.uuid);
        if (state && state !== 'wishlist') continue;
        if (mode === 'wishlist' && state !== 'wishlist') continue;
        if (mode === 'new' && state) continue;
        results.push({ item: c.item, on_wishlist: state === 'wishlist', sources: [...c.sources], evidence: c.evidence });
        if (results.length === limit) break;
      }
    }
  }
  await select();
  if (results.length < limit && mode !== 'wishlist') {
    await optional('热门候选', async () => {
      for (const item of await client.trending(category)) add(item, 'trending');
    });
    await select();
  }
  return { category, mode, requested: limit, returned: results.length, items: results,
    preference_summary: { updated_at: new Date(profile.time).toISOString(), sampled: profile.sampled, total_complete: profile.total,
      highlights: profile.anchors.slice(0, 5).map(evidence) }, warnings: [...new Set(warnings)] };
}
