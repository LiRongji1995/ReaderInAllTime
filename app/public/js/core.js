// 公共工具与全局状态

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export const KIND_ZH = { book: '书', film: '电影', tv: '剧集', game: '游戏', song: '单曲', album: '专辑' };
export const UNIT = { book: '本', film: '部', tv: '部', game: '款', song: '首', album: '张' };
export const VERB = {
  book: ['想读', '在读', '读过'], film: ['想看', '在看', '看过'], tv: ['想追', '在追', '追完'], game: ['想玩', '在玩', '玩过'],
  song: ['想听', '在听', '听过'], album: ['想听', '在听', '听过'],
};
export const CREATOR_LABEL = { book: '作者', film: '导演', tv: '主创', game: '开发商', song: '歌手', album: '歌手' };
export const isMusic = (k) => k === 'song' || k === 'album';
export const kindMatches = (filter, k) => filter === 'all' || filter === k || (filter === 'music' && isMusic(k));

export const state = {
  items: [],          // 服务器版本 + 本地未同步修改
  version: null,
  repo: '',
  view: 'library',
  filter: { kind: 'all', status: 'done', year: 'all', month: 0, q: '' },
  loadError: null,
};

export class AuthError extends Error {}

export async function api(path, { method = 'GET', body, timeout = 25000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  let res;
  try {
    res = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
  } catch (e) {
    throw new Error(e.name === 'AbortError' ? '服务器太久没有响应' : '网络连接失败');
  } finally {
    clearTimeout(timer);
  }
  let data = null;
  try { data = await res.json(); } catch { /* 非 JSON */ }
  if (res.status === 401) throw new AuthError(data?.error || '请先登录');
  if (!res.ok) throw Object.assign(new Error(data?.error || `请求失败（${res.status}）`), { status: res.status });
  return data;
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

let toastTimer;
export function toast(msg, ms = 2400) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

export function statusOf(it) {
  return it.list === 'watchlist' ? 'want' : it.list === 'reading' ? 'doing' : 'done';
}

export function stars(r) {
  if (!r) return '';
  return '★'.repeat(Math.floor(r)) + (r % 1 ? '½' : '');
}

export function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function newId() {
  const b = new Uint8Array(4);
  crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

/** 电影 / 音乐把年份放前面，名字太长被截断时年份也还在 */
export function metaLine(it) {
  return [it.kind !== 'book' ? it.year : '', it.creator].filter(Boolean).join(' · ');
}

/** 封面地址：已入库的走 /img/，刚添加还没同步的直接用来源地址或本地图片 */
export function coverSrc(it) {
  if (it._cover) return it._cover;
  if (it.image) return `/img/${it.image.split('/').map(encodeURIComponent).join('/')}`;
  return '';
}

export function coverHtml(it, extra = '') {
  const src = coverSrc(it);
  const sq = isMusic(it.kind);
  const cls = `cover ${sq ? 'square' : ''} ${statusOf(it) === 'want' ? 'want' : ''} ${extra}`;
  const img = src
    ? `<img src="${esc(src)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onload="if(this.naturalWidth/this.naturalHeight>${sq ? 1.2 : 0.95})this.classList.add('meet');this.classList.add('in')" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'ph',textContent:${esc(JSON.stringify(it.title))}}))">`
    : `<div class="ph">${esc(it.title)}</div>`;
  return `<div class="${cls}">${img}${it._pending ? '<i class="pending" aria-label="待同步"></i>' : ''}</div>`;
}
