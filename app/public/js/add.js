// 添加：按名字搜索（封面 + 基本信息）→ 打开新条目；也可一句话记录或手动填写
import { $, api, esc, state, toast, today, isMusic } from './core.js';
import { openNew } from './item.js';
import { openSheet } from './sheet.js';
import { searchCatalog } from './catalog.js';
import { renderDiscover } from './discover.js';

const LABEL = { book: '书', film: '电影', tv: '剧集', song: '音乐', game: '游戏' };
const PLACEHOLDER = { book: '书名或作者', film: '片名', tv: '剧名', song: '歌名或歌手', game: '游戏名' };

// 最近搜索：每个类别各记 10 条，只存在这台设备上（按回车搜索或从结果里选中时才记，打字过程中的半截词不记）
const RECENT_KEY = 'rit_recent_search';
const RECENT_MAX = 10;
function loadRecent() {
  try { return JSON.parse(localStorage.getItem(RECENT_KEY)) || {}; } catch { return {}; }
}
function recentFor(kind) { return (loadRecent()[kind] || []).slice(0, RECENT_MAX); }
function saveRecent(all) { try { localStorage.setItem(RECENT_KEY, JSON.stringify(all)); } catch { /* 无痕模式等：不记也没关系 */ } }
function remember(kind, text) {
  const t = String(text || '').trim();
  if (!t || t.length > 60) return;
  const all = loadRecent();
  const low = t.toLowerCase();
  all[kind] = [t, ...(all[kind] || []).filter((x) => x.toLowerCase() !== low)].slice(0, RECENT_MAX);
  saveRecent(all);
}
function forget(kind, text) {
  const all = loadRecent();
  all[kind] = text == null ? [] : (all[kind] || []).filter((x) => x !== text);
  saveRecent(all);
}

export function openAdd() {
  const f = state.filter.kind;
  let kind = f === 'music' ? 'song' : f === 'all' ? 'book' : f;
  let q = '';
  let results = null; // null = 还没搜
  let busy = false;
  let quick = false;
  let seq = 0;

  const html = () => `
    <div class="sheet-h">
      <span class="l"></span><h3>添加</h3>
      <span class="r"><button type="button" data-act="close">取消</button></span>
    </div>
    <div class="sheet-b">
      <div class="seg" id="add-kind">${Object.keys(LABEL).map((k) => `<button type="button" data-k="${k}" class="${k === kind ? 'on' : ''}">${LABEL[k]}</button>`).join('')}</div>
      <form id="add-search" class="search" style="margin-bottom:14px">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m20 20-4.6-4.6"/></svg>
        <input id="add-q" type="search" enterkeyhint="search" placeholder="${PLACEHOLDER[kind]}" autocomplete="off" value="${esc(q)}">
      </form>
      <div class="list">
        ${quick
          ? `<form class="quick-in" id="quick-form"><input id="quick-text" placeholder="例：昨晚看完了阿拉伯的劳伦斯，四星半" autocomplete="off"><button class="link" type="submit">识别</button></form>`
          : '<button type="button" class="row action" data-act="quick">用一句话记录</button>'}
        <button type="button" class="row action" data-act="manual">手动填写</button>
      </div>
      <div id="add-results">${resultsHtml()}</div>
    </div>`;

  function resultsHtml() {
    if (busy) return '<div class="spinner"></div>';
    if (results == null) return recentHtml() + '<div id="discover"></div>';
    if (!results.length) return `<p class="add-hint">没有找到「${esc(q)}」，可以手动填写。</p>`;
    const dupe = state.items.find((it) => it.title === q && (it.kind === kind || (isMusic(kind) && isMusic(it.kind))));
    return (dupe ? `<p class="add-hint" style="margin-top:0">文库里已经有《${esc(dupe.title)}》了</p>` : '')
      + `<div class="results sr">${results.map((r, i) => `<button type="button" class="result ${isMusic(kind) ? 'square' : ''}" data-i="${i}">
          <img src="${esc(r.cover)}" data-fb="${esc(r.fallback || '')}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="if(this.dataset.fb&&this.src!==this.dataset.fb){this.src=this.dataset.fb}else{this.style.visibility='hidden'}">
          <span class="txt"><b>${esc(r.title)}</b><small>${esc([r.creator, r.extra, r.year].filter(Boolean).join(' · '))}</small></span>
          <span class="src">${esc(r.source)}</span></button>`).join('')}</div>`;
  }

  function recentHtml() {
    const list = recentFor(kind);
    if (!list.length) return '';
    return `<div class="recent">
      <div class="recent-h"><span>最近搜索</span><button type="button" class="link" data-act="recent-clear">清除</button></div>
      <div class="recent-list">${list.map((t) => `<span class="recent-chip"><button type="button" data-recent="${esc(t)}">${esc(t)}</button><button type="button" class="x" data-recent-x="${esc(t)}" aria-label="删除这条记录">×</button></span>`).join('')}</div>
    </div>`;
  }

  const refreshResults = () => { const el = $('#add-results', sheet.el); if (el) { el.innerHTML = resultsHtml(); mountDiscover(); } };
  function refreshRecent() {
    const box = $('#add-results', sheet.el);
    if (!box || results != null) return;
    box.querySelector('.recent')?.remove();
    box.insertAdjacentHTML('afterbegin', recentHtml());
  }
  function mountDiscover() {
    const d = $('#discover', sheet.el);
    if (d && !d.dataset.on) {
      d.dataset.on = '1';
      renderDiscover(d, kind, (p) => { sheet.close(true); openNew(p); });
    }
  }

  async function search(text, preset = {}) {
    q = text.trim();
    if (!q) { results = null; refreshResults(); return; }
    const my = ++seq;
    busy = true; refreshResults();
    try {
      const found = await searchCatalog(kind, q);
      if (my !== seq) return;
      results = found;
      if (preset.status && results.length === 0) { sheet.close(true); openNew({ kind, title: q, ...preset }); return; }
      sheet._preset = preset;
    } catch (e) {
      if (my !== seq) return;
      results = []; toast(e.message);
    } finally {
      if (my === seq) { busy = false; refreshResults(); }
    }
  }

  let timer;
  const sheet = openSheet({
    tall: true,
    onMount(el) {
      el.onclick = (e) => {
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (act === 'close') sheet.close();
        if (act === 'recent-clear') { forget(kind); refreshRecent(); return; }
        const rx = e.target.closest('[data-recent-x]');
        if (rx) { forget(kind, rx.dataset.recentX); refreshRecent(); return; }
        const rq = e.target.closest('[data-recent]');
        if (rq) { const t = rq.dataset.recent; const inp = $('#add-q', el); inp.value = t; clearTimeout(timer); remember(kind, t); search(t); return; }
        if (act === 'manual') { sheet.close(true); openNew({ kind, title: q }); }
        if (act === 'quick') { quick = true; sheet.render(html()); $('#quick-text', el).focus({ preventScroll: true }); }
        const k = e.target.closest('#add-kind button')?.dataset.k;
        if (k && k !== kind) { kind = k; results = null; sheet.render(html()); if (q) search(q); }
        const r = e.target.closest('.sr [data-i]');
        if (r) {
          const hit = results[Number(r.dataset.i)];
          remember(kind, q);
          sheet.close(true);
          openNew({ kind, title: hit.title, creator: hit.creator, year: hit.year, cover: hit.cover, fallback: hit.fallback, category: hit.category || '', ...(sheet._preset || {}) });
        }
      };
      mountDiscover();
      // 中文输入法拼写拼音时（xu、xul…）不要搜，选好字（compositionend）再搜；停手 600ms 后才发请求
      const qIn = $('#add-q', el);
      const later = () => { clearTimeout(timer); timer = setTimeout(() => search(qIn.value), 600); };
      qIn.addEventListener('input', (e) => { if (!e.isComposing) later(); });
      qIn.addEventListener('compositionend', later);
      $('#add-search', el).addEventListener('submit', (e) => { e.preventDefault(); clearTimeout(timer); $('#add-q', el).blur(); remember(kind, $('#add-q', el).value); search($('#add-q', el).value); });
      $('#quick-form', el)?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const text = $('#quick-text', el).value.trim();
        if (!text) return;
        const btn = e.target.querySelector('button');
        btn.disabled = true; btn.textContent = '识别中…';
        try {
          const p = await api('/api/quick', { method: 'POST', body: { text, today: today() } });
          kind = p.kind === 'album' ? 'song' : p.kind;
          quick = false;
          sheet.render(html());
          $('#add-q', el).value = p.title;
          await search(p.title, { status: p.status, rating: p.rating, year_done: p.date ? p.date.slice(0, 4) : '', review: p.review });
        } catch (err) {
          toast(err.message, 3500);
          btn.disabled = false; btn.textContent = '识别';
        }
      });
    },
  });
  sheet.render(html());
}
