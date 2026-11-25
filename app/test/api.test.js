import { describe, it, expect, beforeEach } from 'vitest';
import { handle, _resetCache, ensureIds } from '../src/api.js';
import { parseCsv } from '../src/csv.js';
import { MemoryStore, ENV, req, JPEG } from './helpers.js';

let store;
beforeEach(() => { store = new MemoryStore(); _resetCache(); });
const call = (r, opts) => handle(r, ENV, store, opts);

describe('auth', () => {
  it('rejects missing or wrong passwords', async () => {
    expect((await call(req('/api/library', { token: '' }))).status).toBe(401);
    expect((await call(req('/api/library', { token: 'nope' }))).status).toBe(401);
    expect((await call(req('/api/login', { method: 'POST', body: { password: 'nope' }, token: '' }))).status).toBe(401);
  });

  it('login sets an HttpOnly cookie that then works', async () => {
    const res = await call(req('/api/login', { method: 'POST', body: { password: 'secret-pass' }, token: '' }));
    const set = res.headers.get('Set-Cookie');
    expect(set).toMatch(/HttpOnly/);
    expect(set).toMatch(/Secure/);
    const cookie = set.split(';')[0];
    expect((await call(req('/api/library', { token: '', cookie }))).status).toBe(200);
  });
});

describe('library + sync', () => {
  it('lists items with numeric ratings', async () => {
    const data = await (await call(req('/api/library'))).json();
    expect(data.version).toBe('sha1');
    expect(data.items).toHaveLength(3);
    expect(data.items[0]).toMatchObject({ id: 'aaaa0001', title: '原则', rating: null });
  });

  it('batches several ops into one commit and returns the new state', async () => {
    const ops = [
      { type: 'upsert', item: { id: 'aaaa0002', rating: '5' } },
      { type: 'upsert', item: { id: 'aaaa0003', list: '2026' } },
      { type: 'note', id: 'aaaa0002', markdown: '# 七宗罪\n\n结尾太狠了。' },
    ];
    const data = await (await call(req('/api/sync', { method: 'POST', body: { ops } }))).json();
    expect(store.commits).toHaveLength(1);
    expect(store.commits[0].paths).toEqual(['data/library.csv', 'notes/aaaa0002.md']);
    expect(store.commits[0].message).toMatch(/^app: 更新《七宗罪》：评分 5；更新《宾虚》：→ 2026；更新《七宗罪》的笔记/);
    expect(data.items.find((x) => x.id === 'aaaa0002')).toMatchObject({ rating: 5, note: 'notes/aaaa0002.md' });
    const csv = parseCsv(await store.readText('data/library.csv')).records;
    expect(csv.find((r) => r.id === 'aaaa0003').list).toBe('2026');
  });

  it('retries on conflict by re-reading the latest CSV', async () => {
    store.failNext = 1;
    const res = await call(req('/api/sync', { method: 'POST', body: { ops: [{ type: 'upsert', item: { id: 'aaaa0001', rating: '4' } }] } }));
    expect(res.status).toBe(200);
    expect(store.commits).toHaveLength(1);
  });

  it('saves an uploaded cover into assets/library and points the item at it', async () => {
    const ops = [{ type: 'upsert', item: { id: 'dddd0001', list: 'reading', kind: 'book', title: '新书' }, cover: { dataUrl: JPEG } }];
    const data = await (await call(req('/api/sync', { method: 'POST', body: { ops } }))).json();
    const it = data.items.find((x) => x.id === 'dddd0001');
    expect(it.image).toMatch(/^assets\/library\/dddd0001-[a-z0-9]+\.jpg$/);
    const img = await call(req(`/img/${it.image}`));
    expect(img.status).toBe(200);
    expect(img.headers.get('Content-Type')).toBe('image/jpeg');
  });

  it('never downloads covers from unknown hosts, but still saves the item', async () => {
    const ops = [{ type: 'upsert', item: { id: 'dddd0002', list: '2026', kind: 'film', title: 'X' }, cover: { url: 'https://evil.example/x.jpg' } }];
    const data = await (await call(req('/api/sync', { method: 'POST', body: { ops } }))).json();
    expect(store.commits).toHaveLength(1);
    expect(store.commits[0].paths).toEqual(['data/library.csv']);
    expect(data.items.find((x) => x.id === 'dddd0002').image).toBe('');
  });

  it('returns 400 for invalid edits and commits nothing', async () => {
    const res = await call(req('/api/sync', { method: 'POST', body: { ops: [{ type: 'upsert', item: { id: 'aaaa0001', rating: '7' } }] } }));
    expect(res.status).toBe(400);
    expect(store.commits).toHaveLength(0);
  });

  it('a no-op sync does not create a commit', async () => {
    const res = await call(req('/api/sync', { method: 'POST', body: { ops: [{ type: 'delete', id: 'missing1' }] } }));
    expect(res.status).toBe(200);
    expect(store.commits).toHaveLength(0);
  });
});

describe('notes, images, ids', () => {
  it('reads a note', async () => {
    const data = await (await call(req('/api/note?id=aaaa0001'))).json();
    expect(data.markdown).toContain('第一条');
  });

  it('serves bundled covers from static assets, still behind the password', async () => {
    let asked = 0;
    const assets = { fetch: async () => { asked++; return new Response(new Uint8Array([1, 2, 3]), { headers: { 'Content-Type': 'image/jpeg' } }); } };
    const readBinary = store.readBinary;
    store.readBinary = async () => { throw new Error('should not hit the repo'); };
    expect((await call(req('/img/assets/covers/2026/01.jpg', { token: '' }), { assets })).status).toBe(401);
    expect(asked).toBe(0);
    const res = await call(req('/img/assets/covers/2026/01.jpg'), { assets });
    expect(res.status).toBe(200);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    // 包里没有的（App 新加的封面）回落到仓库
    store.readBinary = readBinary;
    store.files.set('assets/library/x-1.jpg', new Uint8Array(600));
    const miss = { fetch: async () => new Response('nope', { status: 404 }) };
    expect((await call(req('/img/assets/library/x-1.jpg'), { assets: miss })).status).toBe(200);
  });

  it('refuses image paths outside assets/', async () => {
    expect((await call(req('/img/data/library.csv'))).status).toBe(400);
    expect((await call(req('/img/assets/../data/x.jpg'))).status).toBe(400);
  });

  it('gives hand-added rows a stable id', () => {
    const a = [{ kind: 'film', title: '天城山奇案' }, { id: 'x', kind: 'book', title: 'T' }];
    const b = [{ kind: 'film', title: '天城山奇案' }];
    ensureIds(a); ensureIds(b);
    expect(a[0].id).toMatch(/^[0-9a-f]{8}$/);
    expect(a[0].id).toBe(b[0].id);
  });
});

describe('lookup endpoint', () => {
  it('merges providers and survives failures', async () => {
    const fake = async (url) => {
      if (url.includes('douban')) return new Response(JSON.stringify([{ title: '原则', author_name: '瑞·达利欧', year: '2018', pic: 'https://img1.doubanio.com/view/subject/s/public/s29.jpg', type: 'b' }]));
      throw new Error('offline');
    };
    const data = await (await call(req('/api/lookup?kind=book&q=原则'), { fetchImpl: fake })).json();
    expect(data.results).toEqual([expect.objectContaining({ title: '原则', cover: 'https://img1.doubanio.com/view/subject/l/public/s29.jpg' })]);
    expect(data.errors).toEqual(['offline']); // 微信读书这一路在测试里模拟为断网，豆瓣的结果照样返回
  });
});

describe('discover endpoints', () => {
  it('serves the prebuilt screen list from the repo', async () => {
    store.files.set('data/discover/screen.json', '{"items":[{"t":"红高粱","r":7.4}]}');
    const res = await call(req('/api/discover/screen'));
    expect(res.status).toBe(200);
    expect((await res.json()).items[0].t).toBe('红高粱');
  });

  it('proxies WeRead category rankings with a recommendation score', async () => {
    const fake = async (url) => {
      expect(url).toBe('https://weread.qq.com/web/bookListInCategory/800000?maxIndex=20');
      return new Response(JSON.stringify({ hasMore: 1, books: [{ bookInfo: { title: '认知觉醒', author: '周岭', newRating: 903, cover: 'https://cdn.weread.qq.com/weread/cover/1/s_a.jpg' } }] }));
    };
    const data = await (await call(req('/api/discover/books?cat=800000&index=20'), { fetchImpl: fake })).json();
    expect(data.more).toBe(true);
    expect(data.results[0]).toMatchObject({ title: '认知觉醒', score: '推荐 90.3%', cover: 'https://cdn.weread.qq.com/weread/cover/1/t7_a.jpg' });
    expect((await call(req('/api/discover/books?cat=../x'))).status).toBe(400);
  });
});
