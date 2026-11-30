import { describe, it, expect } from 'vitest';
import { parseDouban, parseItunes, parseWikipedia, parseWeread, decodeDataUrl } from '../src/lookup.js';
import { GitHubStore, ConflictError } from '../src/store-github.js';
import { renderMarkdown } from '../public/js/markdown.js';
import { JPEG } from './helpers.js';

describe('lookup parsers', () => {
  it('douban: upgrades poster size and filters by type', () => {
    const out = parseDouban([
      { title: '七宗罪', year: '1995', type: 'movie', pic: 'https://img2.doubanio.com/view/photo/s_ratio_poster/public/p457760035.jpg', sub_title: 'Se7en' },
      { title: '七宗罪（书）', type: 'b', pic: 'x' },
    ], 'film');
    expect(out).toEqual([expect.objectContaining({ title: '七宗罪', year: '1995', cover: 'https://img2.doubanio.com/view/photo/m_ratio_poster/public/p457760035.jpg', extra: 'Se7en' })]);
  });

  it('itunes: album artwork at 600px', () => {
    const out = parseItunes({ results: [{ wrapperType: 'collection', collectionType: 'Album', collectionName: 'Blue', artistName: 'Joni Mitchell', releaseDate: '1971-06-22T07:00:00Z', artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/a/100x100bb.jpg', primaryGenreName: 'Pop' }] }, 'album');
    expect(out[0]).toMatchObject({ title: 'Blue', creator: 'Joni Mitchell', year: '1971', cover: 'https://is1-ssl.mzstatic.com/image/thumb/a/600x600bb.jpg' });
  });

  it('weread: web novels get a category and a larger cover', () => {
    const out = parseWeread({ books: [{ bookInfo: { title: '草清', author: '草上匪', format: 'txt', cover: 'https://wfqqreader-1252317822.image.myqcloud.com/cover/345/481345/s_481345.jpg', deepLink: 'https://weread.qq.com/x' } }] });
    expect(out[0]).toMatchObject({ source: '微信读书', title: '草清', creator: '草上匪', category: '网络小说', cover: 'https://wfqqreader-1252317822.image.myqcloud.com/cover/345/481345/t7_481345.jpg' });
  });

  it('wikipedia: strips the (film) suffix', () => {
    const out = parseWikipedia({ query: { pages: { 1: { title: 'Ben-Hur (1959 film)', index: 1, thumbnail: { source: 'https://upload.wikimedia.org/x.jpg' } } } } });
    expect(out[0]).toMatchObject({ title: 'Ben-Hur', year: '1959' });
  });

  it('data URLs: accepts images, rejects others', () => {
    expect(decodeDataUrl(JPEG).ext).toBe('jpg');
    expect(() => decodeDataUrl('data:text/html;base64,PGgxPg==')).toThrow();
  });
});

describe('GitHubStore', () => {
  it('calls fetch as a plain function (Workers throws "Illegal invocation" otherwise)', async () => {
    function strictFetch() {
      'use strict';
      if (this !== undefined) throw new TypeError('Illegal invocation');
      return Promise.resolve(Response.json({ object: { sha: 'abc' } }));
    }
    const s = new GitHubStore({ GITHUB_TOKEN: 'tok', GITHUB_REPO: 'me/repo' }, strictFetch);
    expect(await s.head()).toBe('abc');
  });

  it('commits via blobs → tree → commit → ref, and maps a rejected ref update to ConflictError', async () => {
    const calls = [];
    const fake = async (url, init) => {
      const u = new URL(url);
      calls.push(`${init.method || 'GET'} ${u.pathname.replace('/repos/me/repo', '')}`);
      expect(init.headers.Authorization).toBe('Bearer tok');
      if (u.pathname.endsWith('/git/commits/p1')) return Response.json({ tree: { sha: 't0' } });
      if (u.pathname.endsWith('/git/blobs')) return Response.json({ sha: 'b1' });
      if (u.pathname.endsWith('/git/trees')) return Response.json({ sha: 't1' });
      if (u.pathname.endsWith('/git/commits')) return Response.json({ sha: 'c1' });
      if (init.method === 'PATCH') return new Response('not fast forward', { status: 422 });
      return new Response('?', { status: 500 });
    };
    const s = new GitHubStore({ GITHUB_TOKEN: 'tok', GITHUB_REPO: 'me/repo' }, fake);
    await expect(s.commit({ message: 'm', parent: 'p1', files: [{ path: 'data/library.csv', text: 'x' }, { path: 'a.jpg', bytes: new Uint8Array([1, 2]) }] })).rejects.toBeInstanceOf(ConflictError);
    expect(calls).toEqual(['GET /git/commits/p1', 'POST /git/blobs', 'POST /git/blobs', 'POST /git/trees', 'POST /git/commits', 'PATCH /git/refs/heads/main']);
  });
});

describe('markdown', () => {
  it('renders numbered notes, tables and strips HTML safely', () => {
    const html = renderMarkdown('<p align="center">\n  <img src="x" onerror="alert(1)">\n</p>\n\n## 一、价值观（1—4）\n\n5. 第五条 **重点**\n\n6. 第六条\n\n| a | b |\n|---|---|\n| 1 | <script>x</script> |\n');
    expect(html).toContain('<h3>一、价值观（1—4）</h3>');
    expect(html).toContain('<ol start="5"><li>第五条 <strong>重点</strong></li><li>第六条</li></ol>');
    expect(html).toContain('<table>');
    expect(html).not.toMatch(/<img|<script|onerror/);
  });
});

describe('lookup relevance', () => {
  const song = (trackName, artistName, collectionName = '七里香') => ({ kind: 'song', trackName, artistName, collectionName, artworkUrl100: 'https://is1-ssl.mzstatic.com/a/100x100bb.jpg', releaseDate: '2004-08-03' });
  it('keeps near-miss titles and creator matches, drops unrelated ones', async () => {
    const { rank, parseItunes } = await import('../public/js/catalog-core.js');
    const rows = parseItunes({ results: [song('七里香', '周杰倫'), song('晴天', '周杰倫'), song('七里香 (Live)', '周杰倫'), song('Other', 'Someone', 'Elsewhere')] }, 'song');
    expect(rank(rows, '七里香').map((x) => x.title)).toEqual(['七里香', '晴天', '七里香 (Live)']); // 晴天 matches via album 七里香
    expect(rank(rows, '周杰倫').map((x) => x.title)).toEqual(['七里香', '晴天', '七里香 (Live)']);
    const films = [{ title: '不能说的·秘密', extra: 'Secret', creator: '', year: '2007' }, { title: '临时劫案', extra: 'Rob N Roll', creator: '', year: '2024' }];
    expect(rank(films, '不知道的秘密').map((x) => x.title)).toEqual(['不能说的·秘密']);
  });
});

describe('qq music', () => {
  it('parses songs with artists, album, year and a 500px cover', async () => {
    const { parseQQMusic } = await import('../src/lookup.js');
    const out = parseQQMusic({ data: { song: { list: [{ songname: '犯贱', singer: [{ name: '徐良' }, { name: '阿悄' }], albumname: '犯贱', albummid: '003e3ohO0HKzIL', pubtime: 1293120000, songmid: 'x' }] } } });
    expect(out[0]).toMatchObject({ source: 'QQ音乐', title: '犯贱', creator: '徐良 & 阿悄', year: '2010', extra: '犯贱', cover: 'https://y.gtimg.cn/music/photo_new/T002R500x500M000003e3ohO0HKzIL.jpg' });
  });
});

describe('games', () => {
  it('steam search → portrait library art, skips non-apps', async () => {
    const { parseSteam } = await import('../src/lookup.js');
    const out = parseSteam({ items: [{ type: 'app', id: 2358720, name: '黑神话：悟空' }, { type: 'sub', id: 1, name: 'Bundle' }] });
    expect(out).toEqual([expect.objectContaining({ source: 'Steam', title: '黑神话：悟空', cover: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2358720/library_600x900.jpg' })]);
  });
  it('steam featured lists are validated and deduplicated', async () => {
    const { steamFeatured } = await import('../src/lookup.js');
    const fake = async () => new Response(JSON.stringify({ top_sellers: { items: [{ id: 1, name: 'A' }, { id: 1, name: 'A' }, { id: 2, name: 'B', discount_percent: 40 }] } }));
    const r = await steamFeatured('top_sellers', fake);
    expect(r.results.map((x) => x.title)).toEqual(['A', 'B']);
    expect(r.results[1].score).toBe('-40%');
    await expect(steamFeatured('../x', fake)).rejects.toThrow();
  });
});
