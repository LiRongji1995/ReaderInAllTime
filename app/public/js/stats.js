// 回顾：按年份看数量、分类、评分分布、每月节奏和一段年度回顾
import { $, esc, state, statusOf, isMusic } from './core.js';

let year = null;
const GROUPS = [
  { key: 'book', label: '书', tile: '读过', unit: '本', verb: '读了', color: 'var(--sage)', match: (k) => k === 'book' },
  { key: 'film', label: '电影', tile: '看过', unit: '部', verb: '看了', color: 'var(--orange)', match: (k) => k === 'film' },
  { key: 'tv', label: '剧', tile: '追完', unit: '部', verb: '追了', color: 'var(--faint)', match: (k) => k === 'tv' },
  { key: 'music', label: '音乐', tile: '听过', unit: '首', verb: '听了', color: 'var(--blue)', match: isMusic },
];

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
  const by = GROUPS.map((g) => ({ ...g, items: items.filter((it) => g.match(it.kind)) }));

  const tiles = by.map((g) => `<div class="tile"><div class="k">${g.tile}</div><div class="v">${g.items.length}<small>${g.unit}</small></div></div>`).join('')
    + `<div class="tile wide"><div class="k">平均评分</div><div class="v">${avg ? avg.toFixed(1) : '—'}<small>${rated.length ? `${rated.length} 个` : ''}</small></div></div>`;

  const top = rated.slice().sort((a, b) => b.rating - a.rating)[0];
  const topCat = count(items.filter((it) => it.category), (it) => it.category)[0];
  const parts = by.filter((g) => g.items.length).map((g) => `${g.verb} <b>${g.items.length}</b> ${g.unit}${g.key === 'music' ? '歌' : g.label}`);
  const recap = items.length
    ? `<div class="recap">${year === 'all' ? '这些年' : `${year} 年`}，你${parts.join('，')}。${topCat ? `去得最多的角落是「<b>${esc(topCat[0])}</b>」。` : ''}${top ? `打分最高的是《<b>${esc(top.title)}</b>》。` : ''}${doing || want ? `<br>还有 ${doing ? `${doing} 个正在进行` : ''}${doing && want ? '、' : ''}${want ? `${want} 个在想要清单里` : ''}。` : ''}</div>`
    : '<p class="quiet">这一年还没有记录</p>';

  const panels = by.filter((g) => g.items.length).map((g) =>
    `<div class="panel"><h4>${g.label}<small>${g.items.length} ${g.unit}</small></h4>${bars(count(g.items, (it) => it.category || '未分类'), g.color)}</div>`).join('');

  const dist = [5, 4.5, 4, 3.5, 3, 2.5, 2, 1.5, 1, 0.5].map((v) => [`${v.toFixed(1)} 星`, rated.filter((it) => it.rating === v).length]).filter(([, n]) => n);
  const ratingPanel = rated.length ? `<div class="panel"><h4>评分<small>平均 ${avg.toFixed(1)}</small></h4>${bars(dist, 'var(--orange)')}</div>` : '';

  const dated = items.filter((it) => it.date);
  const months = Array.from({ length: 12 }, (_, m) => dated.filter((it) => Number(it.date.slice(5, 7)) === m + 1).length);
  const maxM = Math.max(...months, 1);
  const monthPanel = year !== 'all' && dated.length ? `<div class="panel"><h4>每月<small>${dated.length} 个有完成日期</small></h4>
    <div class="cols">${months.map((n, m) => `<div><span>${n || ''}</span><i class="${n ? '' : 'zero'}" style="height:${Math.max(3, (n / maxM) * 80)}px"></i><span>${m + 1}</span></div>`).join('')}</div></div>` : '';

  $('#stats').innerHTML = `<div class="tiles">${tiles}</div>${recap}${panels}${ratingPanel}${monthPanel}`;
}

export function initStats() {
  $('#year-seg').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    year = b.dataset.y; renderStats();
  });
}
