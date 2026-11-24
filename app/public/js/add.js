// 添加：按名字搜索（封面 + 基本信息），或一句话记录，或手动填写
import { $, api, esc, state, toast, today, KIND_ZH } from './core.js';
import { openNew } from './item.js';

const sheet = () => $('#add-sheet');
let kind = 'book';
let seq = 0;

export function openAdd() {
  kind = state.filter.kind !== 'all' ? state.filter.kind : 'book';
  draw();
  sheet().showModal();
}

function draw() {
  sheet().innerHTML = `
    <div class="sheet-h"><button type="button" data-act="close">取消</button><h3>添加</h3><span style="min-width:52px"></span></div>
    <div class="sheet-b">
      <div class="seg" id="add-kind">${['book', 'film', 'album'].map((k) => `<button type="button" data-k="${k}" class="${k === kind ? 'on' : ''}">${KIND_ZH[k]}</button>`).join('')}</div>
      <form id="add-search" class="search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>
        <input id="add-q" type="search" enterkeyhint="search" placeholder="输入${KIND_ZH[kind]}名搜索封面" autocomplete="off"></form>
      <div id="add-results"></div>
      <div class="divider">或者</div>
      <form id="quick-form" class="field">
        <span>一句话记录</span>
        <div class="quick"><input id="quick-text" class="field" placeholder="昨晚看完了阿拉伯的劳伦斯，四星半" autocomplete="off" style="padding:11px 12px;border-radius:10px;border:1px solid var(--line);background:var(--card)"><button class="btn primary" type="submit" style="padding:10px 14px">识别</button></div>
      </form>
      <button type="button" class="btn ghost" data-act="manual">手动填写</button>
    </div>`;
}

async function search(q, preset = {}) {
  const box = $('#add-results');
  if (!q) { box.innerHTML = ''; return; }
  const my = ++seq;
  box.innerHTML = '<div class="spinner"></div>';
  try {
    const { results, errors } = await api(`/api/lookup?kind=${kind}&q=${encodeURIComponent(q)}`);
    if (my !== seq) return;
    const dupe = state.items.find((it) => it.kind === kind && it.title === q);
    box.innerHTML = (dupe ? `<p class="muted small">书架里已经有《${esc(dupe.title)}》了。</p>` : '') + (results.length
      ? `<div class="results">${results.map((r, i) => `<button type="button" class="result ${kind}" data-i="${i}">
          <img src="${esc(r.cover)}" alt="" loading="lazy" referrerpolicy="no-referrer">
          <span><b>${esc(r.title)}</b><small>${esc([r.creator, r.year, r.extra].filter(Boolean).join(' · '))}</small></span>
          <span class="src">${esc(r.source)}</span></button>`).join('')}</div>`
      : `<p class="muted small">没搜到「${esc(q)}」${errors.length ? '（部分来源暂时连不上）' : ''}，可以手动填写。</p>`);
    box.onclick = (e) => {
      const b = e.target.closest('[data-i]'); if (!b) return;
      const r = results[Number(b.dataset.i)];
      sheet().close();
      openNew({ kind, title: r.title, creator: r.creator, year: r.year, cover: r.cover, ...preset });
    };
  } catch (e) {
    if (my === seq) box.innerHTML = `<p class="muted small">${esc(e.message)}</p>`;
  }
}

export function initAdd() {
  const s = sheet();
  s.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'close') s.close();
    if (act === 'manual') { s.close(); openNew({ kind, title: $('#add-q').value.trim() }); }
    const k = e.target.closest('#add-kind button')?.dataset.k;
    if (k) { const q = $('#add-q').value; kind = k; draw(); $('#add-q').value = q; search(q.trim()); }
  });
  s.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (e.target.id === 'add-search') { $('#add-q').blur(); search($('#add-q').value.trim()); }
    if (e.target.id === 'quick-form') {
      const text = $('#quick-text').value.trim();
      if (!text) return;
      const btn = e.target.querySelector('button');
      btn.disabled = true; btn.textContent = '识别中';
      try {
        const p = await api('/api/quick', { method: 'POST', body: { text, today: today() } });
        kind = p.kind;
        draw();
        $('#add-q').value = p.title;
        toast(`识别为${KIND_ZH[p.kind]}《${p.title}》，选一个封面`);
        await search(p.title, { status: p.status, rating: p.rating, date: p.date, review: p.review });
      } catch (err) {
        toast(err.status === 501 ? '一句话记录需要部署到 Cloudflare 后才能用' : err.message, 3500);
        btn.disabled = false; btn.textContent = '识别';
      }
    }
  });
  let t;
  s.addEventListener('input', (e) => {
    if (e.target.id !== 'add-q') return;
    clearTimeout(t);
    t = setTimeout(() => search(e.target.value.trim()), 450);
  });
}
