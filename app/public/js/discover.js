// 「添加」里搜索框为空时显示：为你推荐 + 按分类浏览
//   书     微信读书分类榜（服务器转发）
//   电影/剧 每周生成的片库 data/discover/screen.json（Wikidata + IMDb 评分）
//   音乐   Apple 排行榜 / 搜索（手机直接查）
import { $, api, esc, state, statusOf, toast, isMusic, newId } from './core.js';
import { toSimp, parseItunes } from './catalog-core.js';
import { prepareCover } from './catalog.js';
import { queue } from './data.js';

// ---------- 配置 ----------
const BOOK_CATS = [
  ['800000', '心理'], ['200000', '历史'], ['300000', '文学'], ['1000000', '个人成长'], ['1100000', '经济理财'],
  ['600000', '哲学宗教'], ['500000', '人物传记'], ['900000', '社会文化'], ['1200000', '政治军事'], ['1500000', '科学技术'],
  ['700000', '计算机'], ['400000', '艺术'], ['100000', '精品小说'], ['1900001', '男生小说'], ['2000001', '女生小说'],
];
// 文库里的分类 → 微信读书分类，用来做推荐
const BOOK_CAT_OF = { 文学: '300000', 历史: '200000', 思想: '600000', 心理: '800000', 经济: '1100000', 推理: '100000', 网络小说: '1900001', 技术: '700000', 传记: '500000', 成长: '1000000' };

const LANGS = [['zh', '华语'], ['yue', '粤语'], ['en', '英语'], ['ja', '日语'], ['ko', '韩语']];
const STYLES = [['top', '热门'], ['pop', '流行'], ['love', '情歌'], ['rock', '摇滚'], ['folk', '民谣'], ['hiphop', '嘻哈'], ['rnb', 'R&B'], ['country', '乡村'], ['edm', '电子']];
// 每种语言用哪家商店、哪个风格编号（韩国商店没有排行榜，用台湾商店的韩语分类）
const MUSIC = {
  zh: { store: 'tw', top: 1253, pop: 1253, rock: 1248, hiphop: 1241, rnb: 15, edm: 7, folk: { term: '民谣' }, country: { term: '乡村 民谣' }, love: { term: '情歌' } },
  yue: { store: 'hk', top: 1251, pop: 1251, rock: 21, hiphop: 18, rnb: 15, edm: 7, folk: { term: '粵語 民謠' }, country: { term: '粵語 鄉村' }, love: { term: '粵語 情歌' } },
  en: { store: 'us', top: 0, pop: 14, rock: 21, folk: 10, hiphop: 18, rnb: 15, country: 6, edm: 7, love: { term: 'love song' } },
  ja: { store: 'jp', top: 27, pop: 27, rock: 21, folk: 10, hiphop: 18, rnb: 15, country: 6, edm: 7, love: { term: 'ラブソング' } },
  ko: { store: 'tw', top: 51, pop: 51, rock: 1249, hiphop: 1242, rnb: { term: 'K-R&B' }, folk: { term: '인디 포크' }, country: { term: 'korean ballad' }, edm: { term: 'K-pop EDM' }, love: { term: '사랑 발라드' } },
};
const GAME_LISTS = [['top_sellers', '热销'], ['new_releases', '新品'], ['specials', '特惠']];
const DECADES = [['all', '全部年代'], ['2020', '20年代'], ['2010', '10年代'], ['2000', '00年代'], ['1990', '90年代'], ['1980', '80年代'], ['old', '更早']];

const ui = { book: { cat: '800000' }, film: { region: 'all', decade: 'all', genre: 'all' }, tv: { region: 'all', decade: 'all', genre: 'all' }, song: { lang: 'zh', style: 'top' }, game: { list: 'top_sellers' } };
let screen = null; // 片库（缓存在内存里）

// ---------- 工具 ----------
const norm = (s) => toSimp(s).toLowerCase().replace(/[\s·・:：\-—《》()（）'’"“”.,!?！？]/g, '').replace(/[(（].*$/, '');
function owned(kind) {
  const set = new Set();
  for (const it of state.items) if (kind === 'song' ? isMusic(it.kind) : it.kind === kind) set.add(norm(it.title));
  return set;
}
const notOwned = (kind, list) => { const o = owned(kind); return list.filter((r) => !o.has(norm(r.title))); };

async function loadScreen() {
  if (!screen) screen = await api('/api/discover/screen');
  return screen;
}

function fromScreen(x) {
  return { title: x.t, creator: '', year: String(x.y || ''), cover: x.p, extra: x.e && x.e !== x.t ? x.e : '', score: `IMDb ${x.r.toFixed(1)}`, category: (x.g || []).map((g) => screen.genres[g])[0] || '' };
}

function parseRss(j, store) {
  let e = j?.feed?.entry || [];
  if (!Array.isArray(e)) e = [e];
  return e.map((x, i) => ({
    title: x['im:name']?.label || '', creator: x['im:artist']?.label || '',
    year: (x['im:releaseDate']?.label || '').slice(0, 4),
    cover: (x['im:image']?.slice(-1)[0]?.label || '').replace(/\/\d+x\d+bb\./, '/600x600bb.'),
    extra: x.category?.attributes?.label || '', category: x.category?.attributes?.label || '', score: `#${i + 1}`, _store: store,
  })).filter((r) => r.title && r.cover);
}

async function appleChart(lang, style) {
  const cfg = MUSIC[lang];
  const spec = cfg[style] ?? cfg.top;
  if (typeof spec === 'object') {
    const res = await fetch(`https://itunes.apple.com/search?media=music&entity=song&limit=40&country=${cfg.store}&term=${encodeURIComponent(spec.term)}`);
    return parseItunes(await res.json(), 'song').map((r, i) => ({ ...r, score: '' , _i: i }));
  }
  const res = await fetch(`https://itunes.apple.com/${cfg.store}/rss/topsongs/limit=50${spec ? `/genre=${spec}` : ''}/json`);
  return parseRss(await res.json(), cfg.store);
}

// ---------- 为你推荐 ----------
function favourites(kinds, key) {
  const w = {};
  for (const it of state.items) {
    if (!kinds.includes(it.kind) || statusOf(it) === 'want') continue;
    const k = key(it);
    if (k) w[k] = (w[k] || 0) + (it.rating || 3);
  }
  return Object.entries(w).sort((a, b) => b[1] - a[1]).map(([k]) => k);
}

async function recommend(kind) {
  if (kind === 'game') {
    const d = await api('/api/discover/games?list=top_sellers');
    return notOwned('game', d.results).slice(0, 15).map((r) => ({ ...r, reason: 'Steam 热销' }));
  }
  if (kind === 'film' || kind === 'tv') {
    const s = await loadScreen();
    const label2key = Object.fromEntries(Object.entries(s.genres).map(([k, v]) => [v, k]));
    const favCats = favourites(['film', 'tv'], (it) => label2key[it.category]).slice(0, 3);
    const pool = notOwned(kind, s.items.filter((x) => x.k === kind).map((x) => ({ ...fromScreen(x), _g: x.g, _v: x.v })));
    if (!favCats.length) return pool.slice(0, 12).map((r) => ({ ...r, reason: 'IMDb 高分' }));
    const picks = [];
    for (const g of favCats) for (const r of pool.filter((p) => p._g.includes(g)).slice(0, 6)) if (!picks.includes(r)) picks.push({ ...r, reason: `你常看「${s.genres[g]}」` });
    return picks.slice(0, 15);
  }
  if (kind === 'book') {
    // 用你自己的分类名说明理由（「推理」），再换成微信读书的分类去取榜单
    const mine = favourites(['book'], (it) => (BOOK_CAT_OF[it.category] ? it.category : '')).slice(0, 2);
    const lists = await Promise.all((mine.length ? mine : ['心理']).map((c) => api(`/api/discover/books?cat=${BOOK_CAT_OF[c]}`).then((d) => d.results.map((r) => ({ ...r, reason: mine.length ? `你常读「${c}」` : '微信读书热门' }))).catch(() => [])));
    return notOwned('book', lists.flat()).slice(0, 15);
  }
  const artists = favourites(['song', 'album'], (it) => it.creator).slice(0, 2);
  if (!artists.length) return notOwned('song', await appleChart('zh', 'top').catch(() => [])).slice(0, 12).map((r) => ({ ...r, reason: '华语热门' }));
  const lists = await Promise.all(artists.map(async (a) => {
    const d = await api(`/api/lookup?kind=song&q=${encodeURIComponent(a)}`).catch(() => ({ results: [] }));
    return d.results.filter((r) => norm(r.creator).includes(norm(toSimp(a).split(/\s*&\s*/)[0]))).map((r) => ({ ...r, reason: `你常听 ${a.split(/\s*&\s*/)[0]}` }));
  }));
  const seen = new Set();
  return notOwned('song', lists.flat()).filter((r) => (seen.has(norm(r.title)) ? false : seen.add(norm(r.title)))).slice(0, 15);
}

// ---------- 浏览 ----------
function chips(name, options, value) {
  return `<div class="chips" data-facet="${name}">${options.map(([k, l]) => `<button class="chip ${String(k) === String(value) ? 'on' : ''}" data-v="${esc(k)}">${esc(l)}</button>`).join('')}</div>`;
}

async function browse(kind, page) {
  if (kind === 'game') {
    const d = await api(`/api/discover/games?list=${ui.game.list}`);
    return { list: notOwned('game', d.results), more: false };
  }
  if (kind === 'book') {
    const d = await api(`/api/discover/books?cat=${ui.book.cat}&index=${page * 20}`);
    return { list: notOwned('book', d.results), more: d.more };
  }
  if (kind === 'film' || kind === 'tv') {
    const s = await loadScreen();
    const f = ui[kind];
    const list = s.items.filter((x) => x.k === kind
      && (f.region === 'all' || x.c === f.region)
      && (f.genre === 'all' || x.g.includes(f.genre))
      && (f.decade === 'all' || (f.decade === 'old' ? x.y < 1980 : x.y >= Number(f.decade) && x.y < Number(f.decade) + 10)));
    const all = notOwned(kind, list.map(fromScreen));
    return { list: all.slice(page * 30, page * 30 + 30), more: all.length > page * 30 + 30, total: all.length };
  }
  const list = await appleChart(ui.song.lang, ui.song.style);
  return { list: notOwned('song', list), more: false };
}

function facetsHtml(kind) {
  if (kind === 'book') return chips('cat', BOOK_CATS, ui.book.cat);
  if (kind === 'game') return chips('list', GAME_LISTS, ui.game.list);
  if (kind === 'song') return chips('lang', LANGS, ui.song.lang) + chips('style', STYLES, ui.song.style);
  const f = ui[kind];
  const regions = [['all', '全部地区'], ...Object.entries(screen?.regions || {})];
  const genres = [['all', '全部类型'], ...Object.entries(screen?.genres || {})];
  return chips('region', regions, f.region) + chips('decade', DECADES, f.decade) + chips('genre', genres, f.genre);
}

function rowHtml(r, i, kind) {
  return `<div class="result disc-row ${isMusic(kind) || kind === 'song' ? 'square' : ''}" data-i="${i}">
    <img src="${esc(r.cover)}" data-fb="${esc(r.fallback || '')}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="if(this.dataset.fb&&this.src!==this.dataset.fb){this.src=this.dataset.fb}else{this.style.visibility='hidden'}">
    <span class="txt"><b>${esc(r.title)}</b><small>${esc([r.extra, r.creator, r.year].filter(Boolean).join(' · '))}</small>${r.score ? `<em class="badge">${esc(r.score)}</em>` : ''}</span>
    <button type="button" class="quick-add" data-add="${i}" aria-label="加入想要">＋</button>
  </div>`;
}

/**
 * 在 el 里渲染发现页。onPick(prefill) 打开新条目；kind 为 book / film / tv / song
 */
export function renderDiscover(el, kind, onPick) {
  let page = 0;
  let rows = [];
  let recs = [];
  const token = {};
  el._token = token;
  const alive = () => el._token === token && el.isConnected;

  el.innerHTML = `
    <p class="disc-h">为你推荐</p>
    <div class="hscroll" id="recs"><div class="spinner small"></div></div>
    <p class="disc-h">发现</p>
    <div id="facets"></div>
    <div id="disc-list"><div class="spinner"></div></div>`;

  const prefill = (r) => ({ kind, title: r.title, creator: r.creator, year: r.year, cover: r.cover, fallback: r.fallback, category: r.category || '', status: 'want' });

  async function quickAdd(r, btn) {
    btn.disabled = true; btn.textContent = '✓';
    const item = { id: newId(), list: 'watchlist', kind, title: r.title, creator: r.creator || '', year: /^\d{4}$/.test(r.year) ? r.year : '', category: r.category || '', rating: '', date: '', review: '' };
    const cover = await prepareCover({ url: r.cover, fallback: r.fallback });
    queue({ type: 'upsert', item, cover });
    toast(`《${r.title}》已加入想要清单`);
  }

  async function loadRecs() {
    try {
      recs = await recommend(kind);
      if (!alive()) return;
      $('#recs', el).innerHTML = recs.length
        ? recs.map((r, i) => `<button type="button" class="hcard ${kind === 'song' ? 'square' : ''}" data-rec="${i}"><img src="${esc(r.cover)}" data-fb="${esc(r.fallback || '')}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="if(this.dataset.fb&&this.src!==this.dataset.fb){this.src=this.dataset.fb}else{this.style.visibility='hidden'}"><b>${esc(r.title)}</b><small>${esc(r.reason || r.creator)}</small></button>`).join('')
        : '<p class="add-hint">多记录几条、打几个分，推荐会更准</p>';
    } catch {
      if (alive()) $('#recs', el).innerHTML = '<p class="add-hint">推荐暂时加载不出来</p>';
    }
  }

  async function loadList(append = false) {
    const box = $('#disc-list', el);
    if (!append) { page = 0; rows = []; box.innerHTML = '<div class="spinner"></div>'; }
    try {
      const { list, more } = await browse(kind, page);
      if (!alive()) return;
      $('#facets', el).innerHTML = facetsHtml(kind);
      rows = rows.concat(list);
      box.innerHTML = rows.length
        ? `<div class="results">${rows.map((r, i) => rowHtml(r, i, kind)).join('')}</div>${more ? '<button type="button" class="more" data-more="1">加载更多</button>' : ''}`
        : '<p class="add-hint">这个组合暂时没有结果，换个条件试试</p>';
    } catch (e) {
      if (alive()) box.innerHTML = `<p class="add-hint">${esc(e.message || '加载失败')}</p>`;
    }
  }

  el.onclick = (e) => {
    const chip = e.target.closest('.chip');
    if (chip) {
      const facet = chip.closest('[data-facet]').dataset.facet;
      ui[kind][facet] = chip.dataset.v;
      $$chipsOn(chip);
      loadList();
      return;
    }
    if (e.target.dataset.more) { page++; e.target.remove(); loadList(true); return; }
    const add = e.target.closest('[data-add]');
    if (add) { quickAdd(rows[Number(add.dataset.add)], add); return; }
    const row = e.target.closest('[data-i]');
    if (row) { onPick(prefill(rows[Number(row.dataset.i)])); return; }
    const rec = e.target.closest('[data-rec]');
    if (rec) onPick(prefill(recs[Number(rec.dataset.rec)]));
  };

  $('#facets', el).innerHTML = kind === 'film' || kind === 'tv' ? '' : facetsHtml(kind);
  loadRecs();
  loadList();
}

function $$chipsOn(chip) {
  chip.parentElement.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c === chip));
}
