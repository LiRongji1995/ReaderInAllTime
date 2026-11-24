// 书架：按类别 / 状态筛选，已完成的按年份分组，3 列封面墙
import { $, $$, esc, state, statusOf, stars, coverHtml, UNIT, VERB } from './core.js';
import { openItem } from './item.js';
import { refresh } from './data.js';

const ORDER = { book: 0, film: 1, album: 2 };

function matches(it) {
  const f = state.filter;
  if (f.kind !== 'all' && it.kind !== f.kind) return false;
  if (statusOf(it) !== f.status) return false;
  if (f.q) {
    const q = f.q.toLowerCase();
    return [it.title, it.creator, it.category, it.review, it.year].some((v) => String(v || '').toLowerCase().includes(q));
  }
  return true;
}

function card(it, no) {
  const meta = it.kind !== 'book' && it.year ? `${it.year} · ${it.creator}` : it.creator;
  return `<button class="card" data-id="${esc(it.id)}">
    ${coverHtml(it)}
    <div class="no">NO. ${String(no).padStart(2, '0')}</div>
    <div class="t">${esc(it.title)}</div>
    <div class="m">${esc(meta || ' ')}</div>
    ${it.rating ? `<div class="st">${stars(it.rating)}</div>` : ''}
  </button>`;
}

function grid(items) {
  return `<div class="grid">${items.map((it, i) => card(it, i + 1)).join('')}</div>`;
}

function countLabel(items) {
  const by = {};
  for (const it of items) by[it.kind] = (by[it.kind] || 0) + 1;
  return Object.keys(by).sort((a, b) => ORDER[a] - ORDER[b]).map((k) => `${by[k]} ${UNIT[k]}`).join(' · ');
}

export function renderShelf() {
  const f = state.filter;
  $$('#kind-seg button').forEach((b) => b.classList.toggle('on', b.dataset.kind === f.kind));
  $$('#status-chips button').forEach((b) => {
    const s = b.dataset.status;
    b.classList.toggle('on', s === f.status);
    const n = state.items.filter((it) => statusOf(it) === s && (f.kind === 'all' || it.kind === f.kind)).length;
    const verbs = f.kind === 'all' ? ['想要', '进行中', '已完成'] : VERB[f.kind];
    b.innerHTML = `${verbs[{ want: 0, doing: 1, done: 2 }[s]]}<span class="n">${n}</span>`;
  });

  const items = state.items.filter(matches);
  const el = $('#shelf');
  if (!items.length) {
    if (state.items.length) el.innerHTML = `<div class="empty"><b>这里还空着</b>${f.q ? '换个关键词试试' : '点下方的 + 添加一个'}</div>`;
    else if (state.loadError) el.innerHTML = `<div class="empty"><b>书单没能读出来</b>${esc(state.loadError)}<br><br><button class="btn ghost" id="retry" style="width:auto">重试</button></div>`;
    else el.innerHTML = '<div class="empty"><b>正在打开书架…</b><div class="spinner"></div></div>';
    return;
  }

  if (f.status === 'done') {
    const years = [...new Set(items.map((it) => it.list))].sort((a, b) => b.localeCompare(a));
    el.innerHTML = years.map((y) => {
      const group = items.filter((it) => it.list === y);
      // 同一年里：全部视图下先书后电影再音乐；各自保持入库先后顺序
      if (f.kind === 'all') group.sort((a, b) => ORDER[a.kind] - ORDER[b.kind]);
      return `<div class="group-h"><h2>${esc(y)}</h2><span>${countLabel(group)}</span></div>${grid(group)}`;
    }).join('');
  } else {
    el.innerHTML = `<div class="group-h"><h2>${f.status === 'want' ? '想要' : '进行中'}</h2><span>${countLabel(items)}</span></div>${grid(items)}`;
  }
}

export function initShelf() {
  $('#kind-seg').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    state.filter.kind = b.dataset.kind; renderShelf();
  });
  $('#status-chips').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    state.filter.status = b.dataset.status; renderShelf();
  });
  $('#shelf-q').addEventListener('input', (e) => { state.filter.q = e.target.value.trim(); renderShelf(); });
  $('#shelf').addEventListener('click', (e) => {
    if (e.target.id === 'retry') { state.loadError = null; renderShelf(); refresh().catch(() => {}); return; }
    const c = e.target.closest('.card'); if (c) openItem(c.dataset.id);
  });
}
