// 统计：按年份看数量、分类、评分分布、每月节奏和一段年度回顾
import { $, $$, esc, state, statusOf, KIND_ZH, UNIT } from './core.js';

let year = null;
const COLOR = { book: 'var(--sage)', film: 'var(--orange)', album: 'var(--blue)' };
const KINDS = ['book', 'film', 'album'];

function bars(counts, color) {
  const max = Math.max(...counts.map(([, n]) => n), 1);
  return counts.map(([k, n]) => `<div class="bar"><span>${esc(k)}</span><span class="tr"><span class="fl" style="width:${(n / max) * 100}%;background:${color}"></span></span><span class="n">${n}</span></div>`).join('');
}

function count(items, key) {
  const m = {};
  for (const it of items) { const k = key(it); m[k] = (m[k] || 0) + 1; }
  return Object.entries(m).sort((a, b) => b[1] - a[1]);
}

export function renderStats() {
  const done = state.items.filter((it) => statusOf(it) === 'done');
  const years = [...new Set(done.map((it) => it.list))].sort((a, b) => b.localeCompare(a));
  if (!year || (year !== 'all' && !years.includes(year))) year = years[0] || 'all';
  $('#year-seg').innerHTML = [...years, 'all'].map((y) => `<button data-y="${y}" class="${y === year ? 'on' : ''}">${y === 'all' ? '全部' : y}</button>`).join('');

  const items = year === 'all' ? done : done.filter((it) => it.list === year);
  const rated = items.filter((it) => it.rating);
  const avg = rated.length ? rated.reduce((s, it) => s + it.rating, 0) / rated.length : null;
  const want = state.items.filter((it) => statusOf(it) === 'want').length;
  const doing = state.items.filter((it) => statusOf(it) === 'doing').length;
  const by = Object.fromEntries(KINDS.map((k) => [k, items.filter((it) => it.kind === k)]));

  const tiles = KINDS.filter((k) => by[k].length || k !== 'album').map((k) =>
    `<div class="tile"><div class="k">${{ book: 'READ', film: 'WATCHED', album: 'LISTENED' }[k]}</div><div class="v">${by[k].length}<small>${UNIT[k]}</small></div></div>`).join('')
    + `<div class="tile"><div class="k">AVG RATING</div><div class="v">${avg ? avg.toFixed(1) : '—'}<small>${rated.length ? `${rated.length} 个评分` : '还没打分'}</small></div></div>`;

  // 年度回顾
  const top = rated.slice().sort((a, b) => b.rating - a.rating)[0];
  const topCat = count(items, (it) => it.category || '未分类')[0];
  const VERB_DONE = { book: '读了', film: '看了', album: '听了' };
  const parts = KINDS.filter((k) => by[k].length).map((k) => `${VERB_DONE[k]} <b>${by[k].length}</b> ${UNIT[k]}${KIND_ZH[k]}`);
  const recap = items.length ? `<div class="recap">${year === 'all' ? '这些年' : `${year} 年`}，你${parts.join('，')}。
    ${topCat ? `最常去的角落是「<b>${esc(topCat[0])}</b>」。` : ''}
    ${top ? `打分最高的是《<b>${esc(top.title)}</b>》（${top.rating} 星）。` : '还没有给它们打分——点开任意一个就能打。'}
    ${doing ? `还有 ${doing} 个正在进行，` : ''}${want ? `${want} 个排在想要清单里。` : ''}</div>` : '<div class="empty"><b>这一年还没有记录</b></div>';

  const panels = KINDS.filter((k) => by[k].length).map((k) =>
    `<div class="panel"><h4>${KIND_ZH[k]} · 分类<small>${by[k].length} ${UNIT[k]}</small></h4>${bars(count(by[k], (it) => it.category || '未分类'), COLOR[k])}</div>`).join('');

  const dist = [5, 4.5, 4, 3.5, 3, 2.5, 2, 1.5, 1, 0.5].map((v) => [v.toFixed(1), rated.filter((it) => it.rating === v).length]).filter(([, n], i, a) => n || a.slice(0, i).some(([, m]) => m));
  const ratingPanel = rated.length ? `<div class="panel"><h4>评分分布<small>平均 ${avg.toFixed(1)}</small></h4>${bars(dist.filter(([, n]) => n), 'var(--orange)')}</div>` : '';

  const dated = items.filter((it) => it.date);
  const months = Array.from({ length: 12 }, (_, m) => dated.filter((it) => Number(it.date.slice(5, 7)) === m + 1).length);
  const maxM = Math.max(...months, 1);
  const monthPanel = year !== 'all' && dated.length ? `<div class="panel"><h4>每月节奏<small>${dated.length} 个有完成日期</small></h4>
    <div class="cols">${months.map((n, m) => `<div><span>${n || ''}</span><i style="height:${(n / maxM) * 80}px"></i><span>${m + 1}</span></div>`).join('')}</div></div>` : '';

  $('#stats').innerHTML = `<div class="tiles">${tiles}</div>${recap}${panels}${ratingPanel}${monthPanel}`;
}

export function initStats() {
  $('#year-seg').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    year = b.dataset.y; renderStats();
  });
}
