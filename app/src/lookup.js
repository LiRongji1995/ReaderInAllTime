// 按名字搜封面和基本信息。全部是无需 API Key 的公开接口：
//   书    微信读书搜索（含起点等网络小说）+ 豆瓣读书联想（Apple Books 由手机端直接查，见 public/js/catalog.js）
//   电影  中文维基百科搜索（容错、认中文片名）→ 对应英文条目的海报与年份 + 豆瓣电影联想 + 英文维基百科
//   游戏  Steam 商店搜索（竖版封面）+ 中文维基百科（主机游戏）
//   音乐  QQ 音乐搜索（华语最全，简体歌名）；Apple 由手机端直接查（Cloudflare 的 IP 会被 Apple 限流）
// 想接入 TMDB 等需要 Key 的来源时，在 PROVIDERS 里加一项即可。

import { parseItunes, rank } from '../public/js/catalog-core.js';

export { parseItunes, rank };

const UA = 'ZLibraryPersonalApp/1.1 (self-hosted personal reading log; low volume)';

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

/** 微信读书全站搜索：出版物和网络小说都有；format 为 txt 的是网文 */
export function parseWeread(json) {
  return (json?.books || []).map((b) => b.bookInfo).filter((b) => b && b.title).map((b) => ({
    source: '微信读书',
    title: b.title.trim(),
    creator: String(b.author || '').replace(/\s{2,}/g, ' ').trim(),
    year: /^\d{4}/.test(b.publishTime || '') ? b.publishTime.slice(0, 4) : '',
    // 封面有 s_ / t6_ / t7_ 几种尺寸，t7_ 足够清晰
    cover: String(b.cover || '').replace(/\/s_([^/]+)$/, '/t7_$1'),
    link: b.deepLink || '',
    extra: b.publisher || '',
    category: b.format === 'txt' ? '网络小说' : '',
    // 微信读书推荐值：newRating 903 = 90.3% 推荐
    score: b.newRating ? `推荐 ${(b.newRating / 10).toFixed(1)}%` : '',
  })).filter((r) => r.cover);
}

/** 微信读书分类榜（心理、历史……），index 为分页起点（0、20、40…） */
export async function wereadCategory(cat, index = 0, fetchImpl = fetch) {
  if (!/^\d{6,7}$/.test(String(cat))) throw Object.assign(new Error('分类不对'), { status: 400 });
  const url = `https://weread.qq.com/web/bookListInCategory/${cat}${index ? `?maxIndex=${Number(index)}` : ''}`;
  const j = await getJson(fetchImpl, url);
  return { results: parseWeread(j), more: !!j.hasMore };
}

/** Steam 商店搜索：用竖版「库」封面（600×900） */
const STEAM_ART = (id) => `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${id}/library_600x900.jpg`;
// 新游戏 / 未发售的游戏常常还没有竖版封面：退而用 Steam 自己给出的横版图（新图的地址里带哈希，不能自己拼）
export function parseSteam(json) {
  return (json?.items || []).filter((i) => i.type === 'app' || !i.type).map((i, pos) => ({
    _pos: pos,
    source: 'Steam',
    title: String(i.name || '').trim(),
    creator: '',
    year: '',
    cover: STEAM_ART(i.id),
    fallback: i.tiny_image || '',
    link: `https://store.steampowered.com/app/${i.id}`,
    extra: '',
    category: '',
  })).filter((r) => r.title);
}

/** Steam 首页的榜单：热销 / 新品 / 特惠 */
export async function steamFeatured(list, fetchImpl = fetch) {
  if (!['top_sellers', 'new_releases', 'specials'].includes(list)) throw Object.assign(new Error('榜单不对'), { status: 400 });
  const j = await getJson(fetchImpl, 'https://store.steampowered.com/api/featuredcategories?cc=CN&l=schinese');
  const seen = new Set();
  const results = (j?.[list]?.items || []).filter((i) => i.id && !seen.has(i.id) && seen.add(i.id)).map((i, pos) => ({
    _pos: pos, source: 'Steam', title: i.name, creator: '', year: '', cover: STEAM_ART(i.id), fallback: i.header_image || i.large_capsule_image || '',
    link: `https://store.steampowered.com/app/${i.id}`, extra: '', category: '',
    score: i.discount_percent ? `-${i.discount_percent}%` : '',
  }));
  return { results, more: false };
}

/** QQ 音乐搜索：歌名、歌手、专辑、发行年份，封面按专辑 mid 拼 */
export function parseQQMusic(json) {
  const list = json?.data?.song?.list || [];
  return list.map((s, i) => ({
    _pos: i,
    _store: 'qq',
    source: 'QQ音乐',
    title: String(s.songname || '').trim(),
    creator: (s.singer || []).map((a) => a.name).join(' & '),
    year: s.pubtime ? String(new Date(s.pubtime * 1000).getUTCFullYear()) : '',
    cover: s.albummid ? `https://y.gtimg.cn/music/photo_new/T002R500x500M000${s.albummid}.jpg` : '',
    link: s.songmid ? `https://y.qq.com/n/ryqq/songDetail/${s.songmid}` : '',
    extra: String(s.albumname || '').trim(),
    category: '',
  })).filter((r) => r.title && r.cover);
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

const WIKI = (host, params) => `https://${host}/w/api.php?format=json&formatversion=2&${new URLSearchParams(params)}`;

/** 中文维基搜索结果（含英文对应条目名） */
export function parseZhWikiSearch(json) {
  return (json?.query?.pages || [])
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    .map((p) => ({ zh: p.varianttitles?.['zh-cn'] || p.title, en: p.langlinks?.[0]?.title || '', thumb: p.thumbnail?.source || '', desc: p.description || '' }));
}

const cleanZhTitle = (t) => t.replace(/\s*[（(][^）)]*(电影|電影|影片|电视剧|電視劇|剧集|劇集|游戏|遊戲|电子游戏|film|series|video game)[^）)]*[）)]\s*$/i, '').trim();
const isFilm = (zh, en, desc) => /电影|電影|影片/.test(zh.desc + zh.zh) || /\bfilm\b/i.test(en + ' ' + (desc || ''));
const isGame = (zh, en, desc) => /游戏|遊戲/.test(zh.desc + zh.zh) || /\bvideo game\b|\bgame\b/i.test(en + ' ' + (desc || ''));
const isSeries = (zh, en, desc) => /电视剧|電視劇|剧集|劇集|连续剧|連續劇/.test(zh.desc + zh.zh) || /\b(tv|television|web|streaming)\b.*\bseries\b|\bminiseries\b|\bdrama\b|\bsitcom\b/i.test(en + ' ' + (desc || ''));

/** 两步：中文维基找到电影 / 剧集条目 → 英文条目取海报与年份 */
async function zhWikiFilms(fetchImpl, q, kind = 'film') {
  const keyword = { tv: '电视剧', game: '游戏' }[kind] || '电影';
  const matches = { tv: isSeries, game: isGame }[kind] || isFilm;
  const zh = parseZhWikiSearch(await getJson(fetchImpl, WIKI('zh.wikipedia.org', {
    action: 'query', generator: 'search', gsrsearch: `${q} ${keyword}`, gsrlimit: '8', prop: 'langlinks|pageimages|description|info',
    inprop: 'varianttitles', lllang: 'en', piprop: 'thumbnail', pithumbsize: '500', pilicense: 'any',
  })));
  const enTitles = zh.map((p) => p.en).filter(Boolean);
  const en = new Map();
  if (enTitles.length) {
    const j = await getJson(fetchImpl, WIKI('en.wikipedia.org', {
      action: 'query', titles: enTitles.join('|'), prop: 'pageimages|description', piprop: 'thumbnail', pithumbsize: '500', pilicense: 'any', redirects: '1',
    }));
    const redirect = new Map((j?.query?.redirects || []).map((r) => [r.to, r.from]));
    for (const pg of j?.query?.pages || []) en.set(redirect.get(pg.title) || pg.title, pg);
  }
  return zh.filter((p) => matches(p, p.en, en.get(p.en)?.description)).map((p) => {
    const e = en.get(p.en);
    const year = (p.en.match(/\((\d{4})(?: [^)]*)? (?:film|TV series|video game)\)/) || (e?.description || '').match(/\b(1[89]\d\d|20\d\d)\b/) || [])[1] || '';
    return { source: '维基百科', title: cleanZhTitle(p.zh), creator: '', year, cover: e?.thumbnail?.source || p.thumb, link: `https://zh.wikipedia.org/wiki/${encodeURIComponent(p.zh)}`, extra: p.en.replace(/ \([^)]*(?:film|TV series|series|video game|game)\)$/, '') };
  }).filter((r) => r.cover);
}

async function getJson(fetchImpl, url, headers = {}) {
  const res = await fetchImpl(url, { headers: { 'User-Agent': UA, Accept: 'application/json', ...headers } });
  if (!res.ok) throw new Error(`${new URL(url).host} ${res.status}`);
  return res.json();
}

const PROVIDERS = {
  book: [
    (f, q) => getJson(f, `https://weread.qq.com/web/search/global?keyword=${encodeURIComponent(q)}&maxIdx=0&fragmentSize=120&count=12`).then(parseWeread),
    (f, q) => getJson(f, `https://book.douban.com/j/subject_suggest?q=${encodeURIComponent(q)}`, { Referer: 'https://book.douban.com/' }).then((j) => parseDouban(j, 'book')),
  ],
  film: [
    (f, q) => zhWikiFilms(f, q),
    (f, q) => getJson(f, `https://movie.douban.com/j/subject_suggest?q=${encodeURIComponent(q)}`, { Referer: 'https://movie.douban.com/' }).then((j) => parseDouban(j, 'film')),
    (f, q) => /[a-z]/i.test(q)
      ? getJson(f, `https://en.wikipedia.org/w/api.php?action=query&format=json&generator=search&gsrlimit=5&gsrsearch=${encodeURIComponent(q + ' film')}&prop=pageimages|description&piprop=thumbnail&pithumbsize=500&pilicense=any`).then(parseWikipedia)
      : [],
  ],
  tv: [
    (f, q) => zhWikiFilms(f, q, 'tv'),
    (f, q) => getJson(f, `https://movie.douban.com/j/subject_suggest?q=${encodeURIComponent(q)}`, { Referer: 'https://movie.douban.com/' }).then((j) => parseDouban(j, 'film')),
  ],
  game: [
    (f, q) => getJson(f, `https://store.steampowered.com/api/storesearch/?l=schinese&cc=CN&term=${encodeURIComponent(q)}`).then(parseSteam),
    (f, q) => zhWikiFilms(f, q, 'game'),
  ],
  song: [
    (f, q) => getJson(f, `https://c.y.qq.com/soso/fcgi-bin/client_search_cp?format=json&n=20&p=1&w=${encodeURIComponent(q)}`, { Referer: 'https://y.qq.com/' }).then(parseQQMusic),
  ],
  album: [],
};

export async function lookup(kind, q, fetchImpl = fetch) {
  const providers = PROVIDERS[kind];
  if (!providers || !providers.length || !q.trim()) return { results: [], errors: [] };
  const settled = await Promise.allSettled(providers.map((p) => p(fetchImpl, q.trim())));
  const results = [];
  const errors = [];
  for (const st of settled) {
    if (st.status === 'rejected') errors.push(String(st.reason?.message || st.reason));
    else results.push(...st.value);
  }
  return { results: rank(results, q), errors };
}

// ---------- 下载封面 ----------
const IMAGE_HOSTS = /(^|\.)(doubanio\.com|mzstatic\.com|wikimedia\.org|tmdb\.org|themoviedb\.org|weread\.qq\.com|myqcloud\.com|gtimg\.cn|steamstatic\.com)$/;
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
