// 条目详情：已有条目随改随存（没有「保存」按钮）；新条目右上角「添加」
import { $, $$, api, esc, state, statusOf, coverHtml, toast, today, newId, KIND_ZH, VERB, CREATOR_LABEL, isMusic, metaLine } from './core.js';
import { queue } from './data.js';
import { openSheet } from './sheet.js';
import { openNote } from './note.js';
import { searchCatalog, prepareCover } from './catalog.js';

const FIELDS = ['title', 'creator', 'year', 'category', 'rating', 'date', 'review', 'list', 'kind'];

export function openItem(id) {
  const it = state.items.find((x) => x.id === id);
  if (it) show({ ...it }, false);
}

/** 从搜索结果、一句话记录或手动填写新建 */
export function openNew(p) {
  const status = p.status || 'done';
  const date = p.date || (status === 'done' ? today() : '');
  show({
    id: newId(), kind: p.kind || 'book', title: p.title || '', creator: p.creator || '', year: p.year || '',
    category: p.category || '', rating: p.rating ?? null, date, review: p.review || '', image: '', note: '',
    list: listFor(status, date), _cover: p.cover || '',
  }, true, p.cover ? { url: p.cover } : null);
}

const fmtDate = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? `${Number(v.slice(0, 4))}年${Number(v.slice(5, 7))}月${Number(v.slice(8, 10))}日` : '未设置');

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

function show(d, isNew, initialCover = null) {
  let cover = initialCover;
  let coverMenu = false;
  let coverResults = null;

  /** 改动：已有条目立即入队同步；新条目只改草稿 */
  const change = (fields, rerender = true) => {
    Object.assign(d, fields);
    if (!isNew) {
      const item = { id: d.id };
      for (const f of Object.keys(fields)) if (FIELDS.includes(f)) item[f] = f === 'rating' ? (d.rating ? String(d.rating) : '') : String(d[f] ?? '');
      queue({ type: 'upsert', item });
    }
    if (rerender) sheet.render(html());
  };

  const years = () => {
    const ys = [];
    for (let y = new Date().getFullYear(); y >= 1950; y--) ys.push(String(y));
    if (/^\d{4}$/.test(d.list) && !ys.includes(d.list)) ys.push(d.list);
    return ys;
  };

  const html = () => {
    const st = statusOf(d);
    const v = VERB[d.kind];
    const shown = { ...d, _cover: cover ? cover.dataUrl || cover.url : d._cover };
    return `
    <div class="sheet-h">
      <span class="l">${isNew ? '<button type="button" data-act="cancel">取消</button>' : ''}</span>
      <h3>${isNew ? `添加${KIND_ZH[d.kind]}` : ''}</h3>
      <span class="r"><button type="button" class="strong" data-act="${isNew ? 'add' : 'done'}" ${isNew && !d.title.trim() ? 'disabled' : ''}>${isNew ? '添加' : '完成'}</button></span>
    </div>
    <div class="sheet-b">
      <div class="detail-hero">
        <button type="button" class="cover-btn ${isMusic(d.kind) ? 'square' : ''}" data-act="cover" aria-label="更换封面">
          ${coverHtml(shown)}
          <span class="edit-cover"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m14 6 4 4"/></svg></span>
        </button>
        <h2 id="hero-title">${esc(d.title || '未命名')}</h2>
        <p id="hero-meta">${esc([metaLine(d), d.category].filter(Boolean).join(' · '))}</p>
        <span class="stars" id="stars" role="slider" tabindex="0" aria-label="评分" aria-valuemin="0" aria-valuemax="5" aria-valuenow="${d.rating || 0}">★★★★★<span class="fg" style="width:calc(${((d.rating || 0) / 5) * 100}% - ${((d.rating || 0) / 5) * 8}px)">★★★★★</span></span>
        <div class="rating-cap">${d.rating ? `${d.rating.toFixed(1)} 星 · 再点一次可清除` : '轻点星星打分'}</div>
      </div>

      ${coverMenu ? `<div class="menu">
        <button type="button" data-act="cover-search">搜索封面</button>
        <label class="menu-label"><button type="button" data-act="cover-pick">从相册选择</button></label>
      </div>` : ''}
      ${coverResults != null ? `<div class="results">${coverResults}</div>` : ''}
      <input type="file" accept="image/*" id="cover-file" hidden>

      <div class="seg" id="status-seg">
        ${['want', 'doing', 'done'].map((s, i) => `<button type="button" data-s="${s}" class="${st === s ? 'on' : ''}">${v[i]}</button>`).join('')}
      </div>

      ${st === 'done' ? `<div class="list">
        <div class="row date ${d.date ? 'has' : ''}"><span>完成日期</span><span class="val ${d.date ? '' : 'empty'}" id="date-val">${fmtDate(d.date)}</span>${d.date ? '<button type="button" class="date-clear" data-act="date-clear" aria-label="清除完成日期">清除</button>' : ''}<input type="date" id="date-in" value="${esc(d.date)}" max="${today()}" aria-label="完成日期"></div>
        <label class="row"><span>归入年份</span><select name="list">${years().map((y) => `<option ${y === d.list ? 'selected' : ''}>${y}</option>`).join('')}</select></label>
      </div>` : ''}

      <div class="list"><div class="row"><textarea name="review" maxlength="500" rows="3" placeholder="写一句短评">${esc(d.review)}</textarea></div></div>

      ${isNew ? '' : `<div class="list"><button type="button" class="row" data-act="note"><span>${d.kind === 'book' ? '读书笔记' : '笔记'}</span><span class="val">${d.note || d._note ? '查看' : '添加'} <span class="chev">›</span></span></button></div>`}

      <p class="list-h">信息</p>
      <div class="list">
        <label class="row"><span>标题</span><input name="title" maxlength="200" value="${esc(d.title)}" placeholder="必填"></label>
        <label class="row"><span>${CREATOR_LABEL[d.kind]}</span><input name="creator" maxlength="200" value="${esc(d.creator)}" placeholder="可选"></label>
        <label class="row"><span>${d.kind === 'book' ? '出版年份' : d.kind === 'film' ? '上映年份' : d.kind === 'tv' ? '首播年份' : '发行年份'}</span><input name="year" inputmode="numeric" maxlength="4" value="${esc(d.year)}" placeholder="可选"></label>
        <label class="row"><span>分类</span><input name="category" maxlength="40" list="cat-list" value="${esc(d.category)}" placeholder="如 文学、战争、流行"></label>
        ${isNew ? `<label class="row"><span>类别</span><select name="kind">${['book', 'film', 'tv', 'song', 'album'].map((k) => `<option value="${k}" ${k === d.kind ? 'selected' : ''}>${KIND_ZH[k]}</option>`).join('')}</select></label>` : ''}
      </div>
      <datalist id="cat-list">${categoriesFor(d.kind).map((c) => `<option value="${esc(c)}">`).join('')}</datalist>

      ${isNew ? '' : '<div class="list"><button type="button" class="row danger" data-act="delete">从文库中删除</button></div>'}
    </div>`;
  };

  const sheet = openSheet({
    tall: true,
    html: '',
    onMount(el) {
      el.onclick = async (e) => {
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (act === 'done' || act === 'cancel') sheet.close(true);
        if (act === 'add') add();
        if (act === 'delete') remove();
        if (act === 'date-clear') change({ date: '' });
        if (act === 'note') openNote(d);
        if (act === 'cover') { coverMenu = !coverMenu; coverResults = null; sheet.render(html()); }
        if (act === 'cover-pick') $('#cover-file', el).click();
        if (act === 'cover-search') searchCover();
        const s = e.target.closest('#status-seg button')?.dataset.s;
        if (s && s !== statusOf(d)) {
          if (s === 'done') { const date = d.date || today(); change({ date, list: date.slice(0, 4) }); }
          else change(d.date ? { list: listFor(s), date: '' } : { list: listFor(s) }); // 想要 / 进行中 没有完成日期
        }
        const pick = e.target.closest('[data-cover]');
        if (pick) setCover({ url: pick.dataset.cover });
      };
      const starsEl = $('#stars', el);
      starsEl.addEventListener('click', (e) => {
        const r = starsEl.getBoundingClientRect();
        const v = Math.min(5, Math.max(0.5, Math.ceil(((e.clientX - r.left - 8) / (r.width - 8)) * 10) / 2));
        change({ rating: d.rating === v ? null : v });
      });
      starsEl.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        change({ rating: Math.min(5, Math.max(0, (d.rating || 0) + (e.key === 'ArrowRight' ? 0.5 : -0.5))) || null });
        $('#stars', sheet.el).focus({ preventScroll: true });
      });
      // 完成日期：滚动/点选时只更新显示的文字；选择器关闭后才保存并重绘。
      // （iOS 一打开选择器就会填入今天并触发 change，若此时重绘，选择器会被立刻关掉）
      const dateIn = $('#date-in', el);
      if (dateIn) {
        const touch = matchMedia('(pointer: coarse)').matches;
        const show = () => { const v = $('#date-val', el); v.textContent = fmtDate(dateIn.value); v.classList.toggle('empty', !dateIn.value); };
        const commit = () => {
          const v = dateIn.value;
          if (v === d.date) return;
          if (v && v > today()) { toast('完成日期不能晚于今天'); dateIn.value = d.date; show(); return; }
          change(v ? { date: v, list: v.slice(0, 4) } : { date: '' });
        };
        dateIn.addEventListener('input', show);
        dateIn.addEventListener('change', () => { show(); if (!touch) commit(); });
        // 稍等一下再保存：若是点了「完成」等按钮导致失焦，先让那次点击生效，再重绘
        dateIn.addEventListener('blur', () => { if (touch) setTimeout(commit, 250); });
        dateIn.addEventListener('click', () => { if (!touch) { try { dateIn.showPicker(); } catch { /* 不支持就用默认行为 */ } } });
      }
      // 文字字段：离开输入框时保存，不重绘（避免打断输入）
      $$('input[name], textarea[name], select[name]', el).forEach((input) => {
        input.addEventListener('change', () => {
          const name = input.name;
          let val = input.value.trim();
          if (name === 'year' && val && !/^\d{4}$/.test(val)) { toast('年份写四位数字，比如 1997'); input.value = d.year; return; }
          if (name === 'title' && !val) { if (!isNew) { input.value = d.title; return; } }
          // 改了归入年份、而完成日期在另一年：日期已经对不上了，清掉，避免「2019 年读完」却写着 2026 年 3 月
          if (name === 'list') { change(d.date && d.date.slice(0, 4) !== val ? { list: val, date: '' } : { list: val }); return; }
          if (name === 'kind') { change({ [name]: val }); return; }
          change({ [name]: val }, false);
          $('#hero-title', el).textContent = d.title || '未命名';
          $('#hero-meta', el).textContent = [metaLine(d), d.category].filter(Boolean).join(' · ');
        });
        if (isNew && input.name === 'title') input.addEventListener('input', () => {
          d.title = input.value;
          $('[data-act="add"]', el).disabled = !input.value.trim();
        });
      });
      $('#cover-file', el).addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        try { setCover({ dataUrl: await shrink(file) }); } catch { toast('这张图片读不出来'); }
      });
    },
  });
  sheet.render(html());
  if (isNew && !d.title) setTimeout(() => $('input[name="title"]', sheet.el)?.focus({ preventScroll: true }), 350);

  async function setCover(c) {
    cover = c; coverMenu = false; coverResults = null;
    sheet.render(html());
    if (!isNew) queue({ type: 'upsert', item: { id: d.id }, cover: await prepareCover(c) });
  }

  async function searchCover() {
    coverMenu = false;
    coverResults = '<div class="spinner"></div>';
    sheet.render(html());
    try {
      const results = await searchCatalog(d.kind, d.title);
      coverResults = results.length
        ? results.slice(0, 8).map((r) => `<button type="button" class="result ${isMusic(d.kind) ? 'square' : ''}" data-cover="${esc(r.cover)}"><img src="${esc(r.cover)}" referrerpolicy="no-referrer" alt=""><span class="txt"><b>${esc(r.title)}</b><small>${esc([r.creator, r.year].filter(Boolean).join(' · '))}</small></span><span class="src">${esc(r.source)}</span></button>`).join('')
        : '<p class="add-hint">没搜到封面，可以从相册选择。</p>';
    } catch (e) {
      coverResults = `<p class="add-hint">${esc(e.message)}</p>`;
    }
    sheet.render(html());
  }

  async function add() {
    $$('input[name], textarea[name]', sheet.el).forEach((i) => { d[i.name] = i.value.trim(); });
    const dateIn = $('#date-in', sheet.el);
    if (dateIn && dateIn.value !== d.date) { d.date = dateIn.value; if (d.date) d.list = d.date.slice(0, 4); }
    if (!d.title) return;
    const item = Object.fromEntries(FIELDS.map((f) => [f, f === 'rating' ? (d.rating ? String(d.rating) : '') : String(d[f] ?? '')]));
    item.id = d.id;
    const btn = $('[data-act="add"]', sheet.el);
    if (btn) { btn.disabled = true; btn.textContent = '添加中'; }
    const c = cover ? await prepareCover(cover) : null;
    queue({ type: 'upsert', item, ...(c ? { cover: c } : {}) });
    state.filter.kind = isMusic(d.kind) ? 'music' : d.kind;
    state.filter.status = statusOf(d);
    state.filter.year = 'all'; state.filter.month = 0;
    sheet.close(true);
    toast(`已添加《${d.title}》`);
  }

  function remove() {
    if (!confirm(`从文库中删除《${d.title}》？`)) return;
    queue({ type: 'delete', id: d.id });
    sheet.close(true);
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
