// 按名字搜封面和基本信息。全部是无需 API Key 的公开接口：
//   书    豆瓣读书联想 + Apple Books（iTunes Search）
//   电影  豆瓣电影联想 + iTunes 电影 + 英文维基百科
//   专辑  iTunes 音乐
// 想接入 TMDB 等需要 Key 的来源时，在 PROVIDERS 里加一项即可。

const UA = 'Mozilla/5.0 (compatible; reader-in-all-time-app/1.0)';

export function parseDouban(json, kind) {
  if (!Array.isArray(json)) return [];
  return json
    .filter((x) => x && x.title && (kind === 'book' ? x.type !== 'movie' : x.type !== 'b'))
    .map((x) => ({
      source: '豆瓣',
      title: x.title,
      creator: x.author_name || '',
      year: /^\d{4}/.test(x.year || '') ? String(x.year).slice(0, 4) : '',
      cover: upgradeDouban(x.pic || x.img || ''),
      link: x.url || '',
      extra: x.sub_title || '',
    }));
}

function upgradeDouban(u) {
  return u.replace('/s_ratio_poster/', '/m_ratio_poster/').replace('/view/subject/s/', '/view/subject/l/').replace('/view/subject/m/', '/view/subject/l/');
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
      extra: kind === 'song' ? (x.collectionName || '').replace(/ - Single$/, '') : x.primaryGenreName || '',
      category: x.primaryGenreName || '',
    }))
    .filter((x) => x.title && x.cover);
}

export function parseWikipedia(json) {
  const pages = Object.values(json?.query?.pages || {});
  return pages
    .filter((p) => p.thumbnail?.source)
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    .map((p) => ({
      source: '维基百科',
      title: p.title.replace(/ \((\d{4} )?film\)$/, ''),
      creator: '',
      year: (p.title.match(/\((\d{4}) film\)/) || [])[1] || '',
      cover: p.thumbnail.source,
      link: `https://en.wikipedia.org/wiki/${encodeURIComponent(p.title.replace(/ /g, '_'))}`,
      extra: p.description || '',
    }));
}

async function getJson(fetchImpl, url, headers = {}) {
  const res = await fetchImpl(url, { headers: { 'User-Agent': UA, Accept: 'application/json', ...headers } });
  if (!res.ok) throw new Error(`${new URL(url).host} ${res.status}`);
  return res.json();
}

const PROVIDERS = {
  book: [
    (f, q) => getJson(f, `https://book.douban.com/j/subject_suggest?q=${encodeURIComponent(q)}`, { Referer: 'https://book.douban.com/' }).then((j) => parseDouban(j, 'book')),
    (f, q) => getJson(f, `https://itunes.apple.com/search?media=ebook&entity=ebook&limit=8&country=hk&term=${encodeURIComponent(q)}`).then((j) => parseItunes(j, 'book')),
  ],
  film: [
    (f, q) => getJson(f, `https://movie.douban.com/j/subject_suggest?q=${encodeURIComponent(q)}`, { Referer: 'https://movie.douban.com/' }).then((j) => parseDouban(j, 'film')),
    (f, q) => getJson(f, `https://itunes.apple.com/search?media=movie&entity=movie&limit=6&country=us&term=${encodeURIComponent(q)}`).then((j) => parseItunes(j, 'film')),
    (f, q) => /[a-z]/i.test(q)
      ? getJson(f, `https://en.wikipedia.org/w/api.php?action=query&format=json&generator=search&gsrlimit=5&gsrsearch=${encodeURIComponent(q + ' film')}&prop=pageimages|description&piprop=thumbnail&pithumbsize=500&pilicense=any`).then(parseWikipedia)
      : [],
  ],
  song: [
    (f, q) => getJson(f, `https://itunes.apple.com/search?media=music&entity=song&limit=12&country=hk&term=${encodeURIComponent(q)}`).then((j) => parseItunes(j, 'song')),
    (f, q) => getJson(f, `https://itunes.apple.com/search?media=music&entity=song&limit=6&country=us&term=${encodeURIComponent(q)}`).then((j) => parseItunes(j, 'song')),
  ],
  album: [
    (f, q) => getJson(f, `https://itunes.apple.com/search?media=music&entity=album&limit=10&country=hk&term=${encodeURIComponent(q)}`).then((j) => parseItunes(j, 'album')),
    (f, q) => getJson(f, `https://itunes.apple.com/search?media=music&entity=album&limit=6&country=us&term=${encodeURIComponent(q)}`).then((j) => parseItunes(j, 'album')),
  ],
};

export async function lookup(kind, q, fetchImpl = fetch) {
  const providers = PROVIDERS[kind];
  if (!providers || !q.trim()) return { results: [], errors: [] };
  const settled = await Promise.allSettled(providers.map((p) => p(fetchImpl, q.trim())));
  const seen = new Set();
  const results = [];
  const errors = [];
  for (const s of settled) {
    if (s.status === 'rejected') { errors.push(String(s.reason?.message || s.reason)); continue; }
    for (const r of s.value) {
      const key = `${r.title}|${r.creator}|${r.year}`.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      results.push(r);
    }
  }
  // 标题和关键词越贴近越靠前；已有足够相关结果时，丢掉完全不相关的（Apple 书库常返回无关条目）
  const norm = (s) => s.toLowerCase().replace(/[\s·・:：\-—《》()（）]/g, '');
  const nq = norm(q);
  const score = (r) => { const t = norm(r.title); return t === nq ? 0 : t.startsWith(nq) ? 1 : t.includes(nq) || nq.includes(t) ? 2 : 3; };
  const ranked = results.map((r, i) => [score(r), i, r]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const relevant = ranked.filter(([s]) => s < 3);
  return { results: (relevant.length >= 2 ? relevant : ranked).slice(0, 16).map(([, , r]) => r), errors };
}

// ---------- 下载封面 ----------
const IMAGE_HOSTS = /(^|\.)(doubanio\.com|mzstatic\.com|wikimedia\.org|tmdb\.org|themoviedb\.org)$/;
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

export async function fetchCover(url, fetchImpl = fetch) {
  const u = new URL(url);
  if (u.protocol !== 'https:' || !IMAGE_HOSTS.test(u.hostname)) throw new Error(`不支持的图片来源：${u.hostname}`);
  const headers = { 'User-Agent': UA };
  if (u.hostname.endsWith('doubanio.com')) headers.Referer = 'https://www.douban.com/';
  const res = await fetchImpl(url, { headers });
  if (!res.ok) throw new Error(`下载封面失败：${res.status}`);
  const type = (res.headers.get('content-type') || '').split(';')[0].trim();
  if (!EXT[type]) throw new Error(`封面格式不支持：${type || '未知'}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  return checkImage(bytes, type);
}

export function decodeDataUrl(dataUrl) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl || '');
  if (!m) throw new Error('上传的图片格式不对');
  const bin = atob(m[2]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return checkImage(bytes, m[1]);
}

function checkImage(bytes, type) {
  if (bytes.length < 500) throw new Error('图片太小，可能不是封面');
  if (bytes.length > 3_000_000) throw new Error('图片太大（超过 3 MB）');
  return { bytes, ext: EXT[type], type };
}
