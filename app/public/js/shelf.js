// 文库：类别 / 状态筛选；「已完成」下有按年、按月的时间轴；3 列封面墙
import { $, $$, esc, state, statusOf, stars, coverHtml, kindMatches, metaLine } from './core.js';
import { openItem } from './item.js';
import { refresh } from './data.js';

const ORDER = { book: 0, film: 1, tv: 2, song: 3, album: 4 };
const monthOf = (it) => (it.date ? Number(it.date.slice(5, 7)) : 0);

function base() {
  const f = state.filter;
  return state.items.filter((it) => kindMatches(f.kind, it.kind) && statusOf(it) === f.status);
}

function search(items) {
  const q = state.filter.q.toLowerCase();
  if (!q) return items;
  return items.filter((it) => [it.title, it.creator, it.category, it.review, it.year].some((v) => String(v || '').toLowerCase().includes(q)));
}

function card(it) {
  return `<button class="card" data-id="${esc(it.id)}">
    ${coverHtml(it)}
    <div class="t">${esc(it.title)}</div>
    <div class="m">${esc(metaLine(it)) || '&nbsp;'}</div>
    ${it.rating ? `<div class="st">${stars(it.rating)}</div>` : ''}
  </button>`;
}

const grid = (items) => `<div class="grid">${items.map(card).join('')}</div>`;
const KIND_LABEL = [['book', '书'], ['film', '电影'], ['tv', '剧集'], ['music', '音乐']];
const inGroup = (g, k) => (g === 'music' ? k === 'song' || k === 'album' : g === k);

/** 「全部」里按 书 / 电影 / 音乐 分块：方形唱片和竖版封面不挤在同一行 */
function blocks(items) {
  if (state.filter.kind !== 'all') return grid(items);
  const groups = KIND_LABEL.map(([g, label]) => [label, items.filter((it) => inGroup(g, it.kind))]).filter(([, list]) => list.length);
  if (groups.length === 1) return grid(groups[0][1]);
  return groups.map(([label, list]) => `<p class="kind-h">${label}</p>${grid(list)}`).join('');
}

function renderTimeline(done) {
  const f = state.filter;
  const el = $('#timeline');
  if (f.status !== 'done' || f.q) { el.innerHTML = ''; return; }
  const years = [...new Set(done.map((it) => it.list))].sort((a, b) => b.localeCompare(a));
  if (f.year !== 'all' && !years.includes(f.year)) { f.year = 'all'; f.month = 0; }
  let html = `<div class="chips" role="tablist" aria-label="年份">
    <button class="chip ${f.year === 'all' ? 'on' : ''}" data-year="all">全部</button>
    ${years.map((y) => `<button class="chip ${f.year === y ? 'on' : ''}" data-year="${y}">${y}</button>`).join('')}
  </div>`;
  if (f.year !== 'all') {
    const inYear = done.filter((it) => it.list === f.year);
    const has = new Set(inYear.map(monthOf).filter(Boolean));
    if (has.size) {
      html += `<div class="chips months" role="tablist" aria-label="月份">
        <button class="chip ${!f.month ? 'on' : ''}" data-month="0">全年</button>
        ${Array.from({ length: 12 }, (_, i) => i + 1).map((m) => `<button class="chip ${f.month === m ? 'on' : ''}" data-month="${m}" ${has.has(m) ? '' : 'disabled'}>${m} 月</button>`).join('')}
      </div>`;
    } else f.month = 0;
  }
  el.innerHTML = html;
  el.querySelector('.chip.on')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
}

export function renderShelf() {
  const f = state.filter;
  $$('#kind-seg button').forEach((b) => b.classList.toggle('on', b.dataset.kind === f.kind));
  $$('#status-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.status === f.status));

  const el = $('#shelf');
  if (!state.items.length) {
    $('#timeline').innerHTML = '';
    el.innerHTML = state.loadError
      ? `<div class="retry"><b>文库没能读出来</b>${esc(state.loadError)}<br><button id="retry">重试</button></div>`
      : '<div class="spinner" aria-label="正在载入"></div>';
    return;
  }

  let items = base();
  renderTimeline(items);
  items = search(items);
  if (f.status === 'done' && !f.q) {
    if (f.year !== 'all') items = items.filter((it) => it.list === f.year && (!f.month || monthOf(it) === f.month));
  }
  if (!items.length) {
    el.innerHTML = `<p class="quiet">${f.q ? `没有找到「${esc(f.q)}」` : '暂无'}</p>`;
    return;
  }
  if (f.kind === 'all') items = items.slice().sort((a, b) => ORDER[a.kind] - ORDER[b.kind]);

  if (f.status === 'done' && f.year === 'all') {
    const years = [...new Set(items.map((it) => it.list))].sort((a, b) => b.localeCompare(a));
    el.innerHTML = years.map((y) => `<h2 class="year-h">${esc(y)}</h2>${blocks(items.filter((it) => it.list === y))}`).join('');
  } else {
    el.innerHTML = blocks(items);
  }
}

export function initShelf() {
  $('#kind-seg').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    state.filter.kind = b.dataset.kind; renderShelf();
  });
  $('#status-tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    state.filter.status = b.dataset.status; renderShelf();
  });
  $('#timeline').addEventListener('click', (e) => {
    const b = e.target.closest('.chip'); if (!b || b.disabled) return;
    if (b.dataset.year) { state.filter.year = b.dataset.year; state.filter.month = 0; }
    if (b.dataset.month) state.filter.month = Number(b.dataset.month);
    renderShelf();
  });
  $('#shelf').addEventListener('click', (e) => {
    if (e.target.id === 'retry') { state.loadError = null; renderShelf(); refresh().catch(() => {}); return; }
    const c = e.target.closest('.card'); if (c) openItem(c.dataset.id);
  });
}
