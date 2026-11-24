import { $, $$, api, AuthError, state, toast } from './core.js';
import { loadCached, refresh, onChange, flush, getOutbox, schedule } from './data.js';
import { initShelf, renderShelf } from './shelf.js';
import { initStats, renderStats } from './stats.js';
import { initAdd, openAdd } from './add.js';

export const APP_VERSION = '1.0.0';
const TITLES = { shelf: ['MY LIBRARY', '书架'], stats: ['BY THE NUMBERS', '统计'], settings: ['SETTINGS', '设置'] };

function show(view) {
  state.view = view;
  for (const v of Object.keys(TITLES)) $(`#view-${v}`).hidden = v !== view;
  $$('.tabbar [data-view]').forEach((b) => b.classList.toggle('on', b.dataset.view === view));
  [$('#top-eyebrow').textContent, $('#top-title').textContent] = TITLES[view];
  render();
  scrollTo({ top: 0 });
}

function render() {
  if (state.view === 'shelf') renderShelf();
  if (state.view === 'stats') renderStats();
  if (state.view === 'settings') {
    $('#repo-link').href = state.repo ? `https://github.com/${state.repo}` : '#';
    const theme = localStorage.getItem('rit.theme') || 'auto';
    $$('#theme-seg button').forEach((b) => b.classList.toggle('on', b.dataset.theme === theme));
  }
}

function setTheme(t) {
  try { localStorage.setItem('rit.theme', t); } catch { /* 私密模式 */ }
  if (t === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', t);
  render();
}

function showLogin(msg = '') {
  $('#app').hidden = true;
  $('#login').hidden = false;
  $('#login-error').textContent = msg;
}

async function enter() {
  $('#login').hidden = true;
  $('#app').hidden = false;
  show(state.view);
  try {
    await refresh();
    if (getOutbox().length) schedule(500);
  } catch (e) {
    if (e instanceof AuthError) { showLogin(); return; }
    toast(navigator.onLine ? `读取失败：${e.message}` : '离线中，显示的是上次的数据');
  }
}

async function boot() {
  onChange(render);
  initShelf();
  initStats();
  initAdd();

  $('.tabbar').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'add-btn') openAdd(); else show(b.dataset.view);
  });
  $('#theme-seg').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setTheme(b.dataset.theme); });
  $('#sync-now').addEventListener('click', () => flush());
  $('#sync-pill').addEventListener('click', () => flush());
  $('#reload').addEventListener('click', async () => {
    try { await refresh(); toast('已从仓库重新读取'); } catch (e) { toast(e.message); }
  });
  $('#logout').addEventListener('click', async () => {
    if (getOutbox().length && !confirm('还有未同步的修改，退出后它们会保留在这台设备上。继续退出？')) return;
    await api('/api/logout', { method: 'POST' }).catch(() => {});
    showLogin();
  });
  $('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button');
    btn.disabled = true;
    try {
      await api('/api/login', { method: 'POST', body: { password: $('#login-password').value } });
      $('#login-password').value = '';
      await enter();
    } catch (err) {
      $('#login-error').textContent = err.message;
    } finally { btn.disabled = false; }
  });
  $('#app-version').textContent = `书影音 v${APP_VERSION}`;

  // 有本地缓存就先显示，再去服务器拿最新的；没有缓存时先确认登录状态
  if (loadCached()) await enter();
  else {
    try { await refresh(); await enter(); } catch (e) { showLogin(e instanceof AuthError ? '' : e.message); }
  }

  if ('serviceWorker' in navigator && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
}

boot();
