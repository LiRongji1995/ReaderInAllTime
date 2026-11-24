// 条目详情 / 编辑弹层
import { $, $$, api, esc, state, statusOf, coverHtml, toast, today, newId, KIND_ZH, VERB, CREATOR_LABEL } from './core.js';
import { queue } from './data.js';
import { openNote } from './note.js';

const sheet = () => $('#item-sheet');
let draft = null;     // 正在编辑的字段
let original = null;  // 打开时的样子（新建时为 null）
let cover = null;     // 新选的封面 {url} | {dataUrl}

const FIELDS = ['title', 'creator', 'year', 'category', 'rating', 'date', 'review', 'list', 'kind'];

export function openItem(id) {
  const it = state.items.find((x) => x.id === id);
  if (!it) return;
  original = { ...it };
  draft = { ...it };
  cover = null;
  render();
  sheet().showModal();
}

/** 从搜索结果或一句话记录新建 */
export function openNew(prefill) {
  original = null;
  const status = prefill.status || 'done';
  draft = {
    id: newId(), kind: prefill.kind || 'book', title: prefill.title || '', creator: prefill.creator || '',
    year: prefill.year || '', category: prefill.category || '', rating: prefill.rating ?? null,
    date: prefill.date || (status === 'done' ? today() : ''), review: prefill.review || '', image: '', note: '',
    list: listFor(status, prefill.date),
  };
  cover = prefill.cover ? { url: prefill.cover } : null;
  render();
  sheet().showModal();
}

function listFor(status, date) {
  if (status === 'want') return 'watchlist';
  if (status === 'doing') return 'reading';
  return (date || today()).slice(0, 4);
}

function categoriesFor(kind) {
  const counts = {};
  for (const it of state.items) if (it.kind === kind && it.category) counts[it.category] = (counts[it.category] || 0) + 1;
  return Object.keys(counts).sort((a, b) => counts[b] - counts[a]);
}

function starsHtml(v) {
  return `<div class="rating-row">
    <span class="stars" id="stars" role="slider" aria-label="评分" aria-valuemin="0" aria-valuemax="5" aria-valuenow="${v || 0}" tabindex="0">★★★★★<span class="fg" style="width:${((v || 0) / 5) * 100}%">★★★★★</span></span>
    <span class="val">${v ? v.toFixed(1) : ''}</span>
    ${v ? '<button type="button" class="clear" id="clear-rating">清除</button>' : ''}
  </div>`;
}

function render() {
  const d = draft;
  const st = statusOf(d);
  const verbs = VERB[d.kind];
  const shown = { ...d, _cover: cover ? cover.dataUrl || cover.url : d._cover };
  const thisYear = new Date().getFullYear();
  const years = [];
  for (let y = thisYear; y >= 2000; y--) years.push(String(y));
  if (st === 'done' && !years.includes(d.list)) years.push(d.list);
  const notePreview = d._note ?? null;

  sheet().innerHTML = `
    <div class="sheet-h">
      <button type="button" data-act="close">${original ? '关闭' : '取消'}</button>
      <h3>${original ? esc(d.title) : `添加${KIND_ZH[d.kind]}`}</h3>
      <button type="button" class="save" data-act="save">保存</button>
    </div>
    <form class="sheet-b" id="item-form" autocomplete="off">
      <div class="hero">
        ${coverHtml(shown)}
        <div class="meta">
          <h2>${esc(d.title || '未命名')}</h2>
          <p>${esc([KIND_ZH[d.kind], d.creator, d.year].filter(Boolean).join(' · '))}</p>
          <div class="cover-actions">
            <label class="link">相册上传<input type="file" accept="image/*" id="cover-file" hidden></label>
            <button type="button" class="link" data-act="cover-search">搜索封面</button>
          </div>
        </div>
      </div>
      <div id="cover-results"></div>

      <div class="seg" id="status-seg">
        <button type="button" data-s="want" class="${st === 'want' ? 'on' : ''}">${verbs[0]}</button>
        <button type="button" data-s="doing" class="${st === 'doing' ? 'on' : ''}">${verbs[1]}</button>
        <button type="button" data-s="done" class="${st === 'done' ? 'on' : ''}">${verbs[2]}</button>
      </div>

      ${st === 'done' ? `<div class="two">
        <label class="field"><span>归入年份</span><select name="list">${years.map((y) => `<option ${y === d.list ? 'selected' : ''}>${y}</option>`).join('')}</select></label>
        <label class="field"><span>完成日期</span><input type="date" name="date" value="${esc(d.date)}"></label>
      </div>` : ''}

      <div class="field"><span>评分</span>${starsHtml(d.rating)}</div>
      <label class="field"><span>短评</span><textarea name="review" maxlength="500" placeholder="一句话感想">${esc(d.review)}</textarea></label>

      ${original ? `<button type="button" class="note-btn" data-act="note"><span>📝 ${d.note ? '读书笔记' : '写笔记'}</span><small>${d.note ? (notePreview != null ? '有未同步的修改' : '查看 ›') : '›'}</small></button>` : ''}

      <label class="field"><span>标题</span><input name="title" required maxlength="200" value="${esc(d.title)}"></label>
      <div class="two">
        <label class="field"><span>${CREATOR_LABEL[d.kind]}</span><input name="creator" maxlength="200" value="${esc(d.creator)}"></label>
        <label class="field"><span>出版 / 上映年份</span><input name="year" inputmode="numeric" pattern="\\d{4}" maxlength="4" value="${esc(d.year)}"></label>
      </div>
      <label class="field"><span>分类</span><input name="category" maxlength="40" list="cat-list" value="${esc(d.category)}" placeholder="如 文学、推理、战争"></label>
      <datalist id="cat-list">${categoriesFor(d.kind).map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
      ${original ? '' : `<label class="field"><span>类别</span><select name="kind">${['book', 'film', 'album'].map((k) => `<option value="${k}" ${k === d.kind ? 'selected' : ''}>${KIND_ZH[k]}</option>`).join('')}</select></label>`}

      ${original ? '<button type="button" class="btn ghost danger" data-act="delete" style="margin-top:12px">删除这个条目</button>' : ''}
    </form>`;
  bind();
}

function readForm() {
  const f = $('#item-form');
  for (const el of $$('input[name], textarea[name], select[name]', f)) draft[el.name] = el.value.trim();
}

function bind() {
  const s = sheet();
  s.onclick = async (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'close') s.close();
    if (act === 'save') save();
    if (act === 'delete') remove();
    if (act === 'note') { readForm(); openNote(draft); }
    if (act === 'cover-search') searchCover();
    const s2 = e.target.closest('#status-seg button')?.dataset.s;
    if (s2) {
      readForm();
      const was = statusOf(draft);
      if (s2 === 'done' && was !== 'done') { draft.date = draft.date || today(); draft.list = draft.date.slice(0, 4); }
      else if (s2 !== 'done') draft.list = listFor(s2);
      render();
    }
    if (e.target.id === 'clear-rating') { readForm(); draft.rating = null; render(); }
    const pick = e.target.closest('[data-cover]');
    if (pick) { readForm(); cover = { url: pick.dataset.cover }; render(); }
  };
  const starsEl = $('#stars', s);
  const setFromPointer = (clientX) => {
    const r = starsEl.getBoundingClientRect();
    const v = Math.min(5, Math.max(0.5, Math.ceil(((clientX - r.left) / r.width) * 10) / 2));
    readForm();
    draft.rating = draft.rating === v ? null : v;
    render();
  };
  starsEl.addEventListener('click', (e) => setFromPointer(e.clientX));
  starsEl.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    readForm();
    draft.rating = Math.min(5, Math.max(0, (draft.rating || 0) + (e.key === 'ArrowRight' ? 0.5 : -0.5))) || null;
    render();
    $('#stars', s).focus();
  });
  $('[name="date"]', s)?.addEventListener('change', (e) => { if (e.target.value) { readForm(); draft.list = e.target.value.slice(0, 4); render(); } });
  $('[name="kind"]', s)?.addEventListener('change', () => { readForm(); render(); });
  $('#cover-file', s).addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try { readForm(); cover = { dataUrl: await shrink(file) }; render(); } catch { toast('这张图片读不出来'); }
  });
  $('#item-form', s).addEventListener('submit', (e) => { e.preventDefault(); save(); });
}

async function searchCover() {
  readForm();
  const box = $('#cover-results');
  box.innerHTML = '<div class="spinner"></div>';
  try {
    const { results } = await api(`/api/lookup?kind=${draft.kind}&q=${encodeURIComponent(draft.title)}`);
    box.innerHTML = results.length
      ? `<div class="results">${results.slice(0, 8).map((r) => `<button type="button" class="result ${draft.kind}" data-cover="${esc(r.cover)}"><img src="${esc(r.cover)}" referrerpolicy="no-referrer" alt=""><span><b>${esc(r.title)}</b><small>${esc([r.creator, r.year].filter(Boolean).join(' · '))}</small></span><span class="src">${esc(r.source)}</span></button>`).join('')}</div>`
      : '<p class="muted small">没搜到，可以从相册上传。</p>';
  } catch (e) {
    box.innerHTML = `<p class="muted small">${esc(e.message)}</p>`;
  }
}

/** 把相册照片缩到 900px 以内的 JPEG */
async function shrink(file) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 900 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.85);
}

function save() {
  readForm();
  if (!draft.title) { toast('标题不能为空'); return; }
  if (draft.year && !/^\d{4}$/.test(draft.year)) { toast('年份写四位数字，比如 1997'); return; }
  const rating = draft.rating ? String(draft.rating) : '';
  if (!original) {
    const item = Object.fromEntries(FIELDS.map((f) => [f, f === 'rating' ? rating : draft[f] ?? '']));
    item.id = draft.id;
    queue({ type: 'upsert', item, ...(cover ? { cover } : {}) });
    state.filter.kind = draft.kind;
    state.filter.status = statusOf(draft);
    toast(`已添加《${draft.title}》`);
  } else {
    const item = { id: draft.id };
    for (const f of FIELDS) {
      const now = f === 'rating' ? rating : String(draft[f] ?? '');
      const was = f === 'rating' ? (original.rating ? String(original.rating) : '') : String(original[f] ?? '');
      if (now !== was) item[f] = now;
    }
    if (Object.keys(item).length === 1 && !cover) { sheet().close(); return; }
    queue({ type: 'upsert', item, ...(cover ? { cover } : {}) });
    toast('已保存，稍后自动同步');
  }
  sheet().close();
}

function remove() {
  if (!confirm(`删除《${original.title}》？\n（GitHub 的历史记录里仍能找回）`)) return;
  queue({ type: 'delete', id: original.id });
  sheet().close();
  toast(`已删除《${original.title}》`);
}
