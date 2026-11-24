// 数据层：读取书单、本地缓存、离线待同步队列（outbox）
// 修改先应用到本地并存进 outbox；停手 2 秒后把这段时间的所有修改合并成一次提交。
import { api, AuthError, state, toast, $ } from './core.js';

const CACHE_KEY = 'rit.library';
const OUTBOX_KEY = 'rit.outbox';
const DEBOUNCE = 2000;
let server = { items: [], version: null };
let timer = null;
let flushing = false;
let inflight = 0; // 正在发送的 outbox 前 N 项，不能再被合并或删除
let listeners = [];

export const onChange = (fn) => listeners.push(fn);
const emit = () => listeners.forEach((fn) => fn());

function read(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
function write(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}

export const getOutbox = () => read(OUTBOX_KEY, []);

/** 在服务器版本上叠加未同步的修改 */
function rebuild() {
  const items = server.items.map((it) => ({ ...it }));
  const byId = new Map(items.map((it) => [it.id, it]));
  for (const op of getOutbox()) {
    if (op.type === 'upsert') {
      let it = byId.get(op.item.id);
      if (!it) { it = { creator: '', year: '', category: '', rating: null, date: '', review: '', image: '', note: '', ...op.item }; items.push(it); byId.set(it.id, it); }
      Object.assign(it, op.item, { _pending: true });
      if (op.cover) it._cover = op.cover.dataUrl || op.cover.url;
    } else if (op.type === 'delete') {
      const it = byId.get(op.id);
      if (it) { items.splice(items.indexOf(it), 1); byId.delete(op.id); }
    } else if (op.type === 'note') {
      const it = byId.get(op.id);
      if (it) { it._pending = true; it._note = op.markdown; if (!it.note && op.markdown.trim()) it.note = `notes/${it.id}.md`; }
    }
  }
  state.items = items;
  state.version = server.version;
  updatePill();
  emit();
}

export function loadCached() {
  const c = read(CACHE_KEY, null);
  if (c) { server = c; state.repo = c.repo || ''; }
  rebuild();
  return !!c;
}

export async function refresh() {
  let data;
  try {
    data = await api('/api/library');
  } catch (e) {
    if (!(e instanceof AuthError)) { state.loadError = e.message; emit(); }
    throw e;
  }
  state.loadError = null;
  server = { items: data.items, version: data.version, repo: data.repo };
  state.repo = data.repo;
  write(CACHE_KEY, server);
  rebuild();
}

/** 记录一项修改：立即生效，稍后合并同步 */
export function queue(op) {
  const box = getOutbox();
  // 同一条目连续修改只保留最后的字段合并结果，封面以最新为准
  if (op.type === 'upsert') {
    const prev = box[box.length - 1];
    if (box.length > inflight && prev.type === 'upsert' && prev.item.id === op.item.id) {
      Object.assign(prev.item, op.item);
      if (op.cover) prev.cover = op.cover;
    } else box.push(op);
  } else if (op.type === 'note') {
    const i = box.findIndex((o, k) => k >= inflight && o.type === 'note' && o.id === op.id);
    if (i >= 0) box.splice(i, 1);
    box.push(op);
  } else box.push(op);
  if (!write(OUTBOX_KEY, box)) toast('手机存储空间不足，这次修改可能无法离线保存');
  rebuild();
  schedule();
}

export function schedule(delay = DEBOUNCE) {
  clearTimeout(timer);
  timer = setTimeout(flush, delay);
}

export async function flush() {
  if (flushing) return;
  const box = getOutbox();
  if (!box.length) return;
  if (!navigator.onLine) { updatePill(); return; }
  flushing = true;
  inflight = box.length;
  updatePill();
  try {
    const data = await api('/api/sync', { method: 'POST', body: { ops: box } });
    // 同步期间又产生的新修改保留下来
    const rest = getOutbox().slice(box.length);
    write(OUTBOX_KEY, rest);
    server = { items: data.items, version: data.version, repo: state.repo };
    write(CACHE_KEY, server);
    toast(data.summary?.length ? `已同步：${data.summary[0]}${data.summary.length > 1 ? ` 等 ${data.summary.length} 项` : ''}` : '已同步');
    if (rest.length) schedule(500);
  } catch (e) {
    if (e instanceof AuthError) { location.reload(); return; }
    if (e.status === 400) {
      // 数据本身有问题（比如字段不合法），重试也不会成功：丢弃并提示
      write(OUTBOX_KEY, getOutbox().slice(box.length));
      toast(`有修改没能保存：${e.message}`, 4000);
    } else {
      toast('暂时无法同步，联网后会自动重试');
      schedule(15000);
    }
  } finally {
    flushing = false;
    inflight = 0;
    rebuild();
  }
}

function updatePill() {
  const n = getOutbox().length;
  const pill = $('#sync-pill');
  const count = $('#pending-count');
  if (count) count.textContent = n;
  if (!pill) return;
  pill.hidden = !n && !flushing;
  pill.classList.toggle('busy', flushing);
  pill.textContent = flushing ? '同步中' : navigator.onLine ? `${n} 项待同步` : `离线 · ${n} 项待同步`;
}

addEventListener('online', () => schedule(300));
addEventListener('offline', updatePill);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
