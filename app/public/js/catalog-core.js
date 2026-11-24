// 搜索结果的解析与排序 —— 浏览器和 Worker 共用（不依赖任何运行环境）

/** Apple（iTunes Search API）。这类请求必须从手机/浏览器直接发：
 *  Cloudflare 的出口 IP 被 Apple 限流（429），服务器上查不到。 */
export function itunesUrls(kind, q) {
  const t = encodeURIComponent(q);
  if (kind === 'song') return [`https://itunes.apple.com/search?media=music&entity=song&limit=12&country=hk&term=${t}`, `https://itunes.apple.com/search?media=music&entity=song&limit=8&country=tw&term=${t}`];
  if (kind === 'album') return [`https://itunes.apple.com/search?media=music&entity=album&limit=10&country=hk&term=${t}`, `https://itunes.apple.com/search?media=music&entity=album&limit=6&country=tw&term=${t}`];
  if (kind === 'book') return [`https://itunes.apple.com/search?media=ebook&entity=ebook&limit=8&country=hk&term=${t}`];
  return [];
}

export function parseItunes(json, kind) {
  const list = json?.results || [];
  return list
    .filter((x) => (kind === 'album' ? x.collectionType === 'Album' || x.wrapperType === 'collection' : kind === 'song' ? x.kind === 'song' : true))
    .map((x) => ({
      source: 'Apple',
      title: kind === 'album' ? x.collectionName : x.trackName || x.collectionName,
      creator: x.artistName || '',
      year: (x.releaseDate || '').slice(0, 4),
      cover: (x.artworkUrl100 || '').replace(/\/\d+x\d+bb\./, '/600x600bb.'),
      link: x.trackViewUrl || x.collectionViewUrl || '',
      extra: kind === 'song' ? (x.collectionName || '').replace(/ - (Single|EP)$/, '') : x.primaryGenreName || '',
      category: x.primaryGenreName || '',
    }))
    .filter((x) => x.title && x.cover);
}

/** 去重 + 按相关度排序；记错一两个字也能找到（「不知道的秘密」→「不能说的秘密」），按作者/歌手搜也算相关 */
export function rank(results, q) {
  const norm = (s) => String(s || '').toLowerCase().replace(/[\s·・:：\-—《》()（）]/g, '');
  const nq = norm(q);
  const overlap = (t) => { const a = [...nq]; const set = new Set(t); return a.length ? a.filter((c) => set.has(c)).length / a.length : 0; };
  const score = (r) => {
    const t = norm(r.title); const alt = norm(r.extra);
    if (t === nq || alt === nq) return 0;
    if (t.startsWith(nq)) return 1;
    if (t.includes(nq) || nq.includes(t) || (alt && (alt.includes(nq) || nq.includes(alt)))) return 2;
    if (r.creator && norm(r.creator).includes(nq)) return 2;
    return overlap(t) >= 0.5 ? 2.5 : 3;
  };
  const seen = new Set();
  const unique = results.filter((r) => {
    const key = `${norm(r.title)}|${norm(r.creator)}|${r.year}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return unique.map((r, i) => [score(r), i, r]).filter(([s]) => s < 3).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, 16).map(([, , r]) => r);
}
