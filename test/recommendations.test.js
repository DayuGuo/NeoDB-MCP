import assert from 'node:assert/strict';
import test from 'node:test';
import { recommend } from '../src/recommendations.js';

test('cold start filters live membership, isolates account caches and labels trending fallback', async () => {
  const opts = { category: 'movie', mode: 'new', limit: 2 };
  let reads = 0;
  const states = { seen: 'complete', skip: 'dropped', planned: 'wishlist' };
  const client = {
    shelf: async () => { reads++; return { pages: 0, count: 0, marks: [] }; },
    personalCandidates: async () => { throw Error('Unavailable'); },
    trending: async () => ['seen', 'skip', 'planned', 'new', 'other'].map(uuid => ({ uuid, category: 'movie' })),
    marks: async ids => ids.map(item_uuid => ({ item_uuid, shelf_type: states[item_uuid] })),
  };
  const rec = await recommend(client, 'first account', opts);
  assert.equal(reads, 1);
  assert.deepEqual(rec.items.map(c => c.item.uuid), ['new', 'other']);
  assert.deepEqual(rec.items[0].evidence, []);
  assert.deepEqual(rec.items[0].sources, ['trending']);
  assert.equal(rec.warnings.length, 1);
  states.new = 'wishlist';
  const again = await recommend(client, 'first account', opts);
  assert.deepEqual(again.items.map(c => c.item.uuid), ['other']);
  assert.equal(reads, 1);
  await recommend(client, 'second account', opts);
  assert.equal(reads, 2);
});

test('recommendations draw on multiple highly rated works before repeating the same evidence', async () => {
  const film = uuid => ({ uuid, title: uuid, category: 'movie' });
  const client = {
    shelf: async () => ({ pages: 1, count: 2, marks: ['seed1', 'seed2'].map(id => ({
      item: film(id), rating_grade: 10, shelf_type: 'complete',
    })) }),
    personalCandidates: async () => ({ items: [], seeds: {} }),
    similar: async id => (id === 'seed1' ? ['spinoff1', 'spinoff2', 'spinoff3'] : ['other']).map(film),
    marks: async ids => ids.map(item_uuid => ({ item_uuid, status: 'not_returned' })),
  };
  const result = await recommend(client, 'diversity test', { category: 'movie', mode: 'new', limit: 2 });
  assert.deepEqual(result.items.map(i => i.evidence[0].item_uuid), ['seed1', 'seed2']);
});

test('specials of one series do not consume all three similar-item lookups', async () => {
  const titles = ['唐顿庄园', '唐顿庄园：2015圣诞特别篇', '唐顿庄园：2011圣诞特别篇', '一一', '放大'];
  const seeds = [];
  const client = {
    shelf: async () => ({ pages: 1, count: titles.length, marks: titles.map((title, i) => ({
      item: { uuid: String(i), title, category: 'movie' }, shelf_type: 'complete', rating_grade: 10,
    })) }),
    personalCandidates: async () => ({ items: [], seeds: {} }),
    similar: async id => { seeds.push(id); return [{ uuid: 'rec' + id, category: 'movie', title: '推荐' + id }]; },
    marks: async ids => ids.map(item_uuid => ({ item_uuid, status: 'not_returned' })),
  };
  await recommend(client, 'series test', { category: 'movie', mode: 'new', limit: 3 });
  assert.deepEqual(seeds, ['0', '3', '4']);
});
