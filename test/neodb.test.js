import test from 'node:test';
import assert from 'node:assert/strict';
import { neoClient } from '../src/neodb.js';

test('a new mark requires a state and defaults to private', async () => {
  let saved;
  const client = neoClient('https://neo.example', 'example', async (_url, opts) => {
    if (opts.method === 'GET') return Response.json({}, { status: 404 });
    saved = JSON.parse(opts.body);
    return Response.json({ message: 'OK' });
  });
  await assert.rejects(client.mark({ item_uuid: 'New', rating_grade: 8 }), /首次/);
  assert.equal(saved, undefined);
  await client.mark({ item_uuid: 'New', shelf_type: 'complete', rating_grade: 8, comment_text: '读完' });
  assert.deepEqual(saved, { shelf_type: 'complete', rating_grade: 8, visibility: 2,
    comment_text: '读完', tags: [], post_to_fediverse: false });
});

test('a failed lookup prevents writing and redirects cannot send the bearer off-instance', async () => {
  for (const response of [Response.json({}, { status: 403 }), new Response(null, {
    status: 302, headers: { Location: 'https://other.example/api/me/shelf/item/Book1' },
  })]) {
    let calls = 0;
    const client = neoClient('https://neo.example', 'example', async url => {
      calls++;
      assert.equal(url.origin, 'https://neo.example');
      return response;
    });
    await assert.rejects(client.mark({ item_uuid: 'Book1', shelf_type: 'wishlist' }));
    assert.equal(calls, 1);
  }
});

test('wishlist insertion resolves a merge before writing and preserves a finished mark', async () => {
  const calls = [];
  const client = neoClient('https://neo.example', 'example', async (url, opts) => {
    calls.push(opts.method);
    if (url.pathname.endsWith('/OldId')) return new Response(null, { status: 302, headers: { Location: '/api/me/shelf/item/NewId' } });
    return Response.json({ shelf_type: 'complete' });
  });
  const moved = await client.ensureWishlist('OldId');
  assert.equal(moved.redirect, 'NewId');
  assert.equal((await client.ensureWishlist(moved.redirect)).status, 'kept_existing');
  assert.deepEqual(calls, ['GET', 'GET']);
});

test('Chinese queries retain film and album metadata and the original title', async () => {
  const rows = [
    { uuid: 'Film', category: 'movie', title: 'Blade Runner', localized_title: [{ lang: 'zh-cn', text: '银翼杀手' }],
      director: ['Ridley Scott'], year: 1982 },
    { uuid: 'Music', category: 'music', title: 'Abbey Road', localized_title: [{ lang: 'zh-cn', text: '艾比路' }],
      artist: ['The Beatles'], release_date: '1969-09-26' },
  ];
  const c = neoClient('https://neo.example', 'example', async () => Response.json({ data: rows, count: 2, pages: 1 }));
  const { items: [film, album] } = await c.search({ query: '作品' });
  assert.deepEqual([film.title, film.original_title, film.year, film.director], ['银翼杀手', 'Blade Runner', 1982, ['Ridley Scott']]);
  assert.deepEqual([album.title, album.original_title, album.year, album.artist], ['艾比路', 'Abbey Road', '1969', ['The Beatles']]);
});
