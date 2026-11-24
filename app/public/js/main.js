import { $, $$, api, AuthError, state, toast } from './core.js';
import { loadCached, refresh, onChange, flush, getOutbox, schedule } from './data.js';
import { initShelf, renderShelf } from './shelf.js';
import { initStats, renderStats } from './stats.js';
import { openAdd } from './add.js';

export const APP_VERSION = '1.1.0';
const TITLES = { library: 'Z-Library', review: '回顾', settings: '设置' };

function syncNavHeight() {
  document.documentElement.style.setProperty('--nav-h', `${$('#nav').offsetHeight}px`);
}

function show(view) {
  state.view = view;
  for (const v of Object.keys(TITLES)) $(`#view-${v}`).hidden = v !== view;
  $$('.tabbar [data-view]').forEach((b) => b.classList.toggle('on', b.dataset.view === view));
  $('#nav-title').textContent = TITLES[view];
  $('#search-btn').hidden = $('#add-btn').hidden = view !== 'library';
  if (view !== 'library') closeSearch();
  render();
  scrollTo({ top: 0 });
  syncNavHeight();
}

function render() {
  if (state.view === 'library') renderShelf();
  if (state.view === 'review') renderStats();
  if (state.view === 'settings') {
    $('#repo-link').href = state.repo ? `https://github.com/${state.repo}` : '#';
    let theme = 'auto';
    try { theme = localStorage.getItem('rit.theme') || 'auto'; } catch { /* 私密模式 */ }
    $$('#theme-seg button').forEach((b) => b.classList.toggle('on', b.dataset.theme === theme));
  }
}

function setTheme(t) {
  try { localStorage.setItem('rit.theme', t); } catch { /* 私密模式 */ }
  if (t === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', t);
  render();
}

function openSearch() {
  $('#search-row').hidden = false;
  syncNavHeight();
  $('#shelf-q').focus({ preventScroll: true });
}
function closeSearch() {
  $('#search-row').hidden = true;
  $('#shelf-q').value = '';
  if (state.filter.q) { state.filter.q = ''; renderShelf(); }
  syncNavHeight();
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
    if (!navigator.onLine) toast('离线中，显示的是上次的数据');
  }
}

async function boot() {
  onChange(render);
  initShelf();
  initStats();

  $('.tabbar').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) show(b.dataset.view); });
  $('#add-btn').addEventListener('click', openAdd);
  $('#search-btn').addEventListener('click', () => ($('#search-row').hidden ? openSearch() : closeSearch()));
  $('#search-cancel').addEventListener('click', closeSearch);
  $('#shelf-q').addEventListener('input', (e) => { state.filter.q = e.target.value.trim(); renderShelf(); });
  $('#theme-seg').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setTheme(b.dataset.theme); });
  $('#sync-now').addEventListener('click', () => { flush(); toast(getOutbox().length ? '正在同步' : '没有待同步的修改'); });
  $('#reload').addEventListener('click', async () => {
    try { await refresh(); toast('已重新读取'); } catch (e) { toast(e.message); }
  });
  $('#logout').addEventListener('click', async () => {
    if (getOutbox().length && !confirm('还有未同步的修改，退出后它们会留在这台设备上。继续退出？')) return;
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
  $('#app-version').textContent = `Z-Library ${APP_VERSION}`;
  addEventListener('resize', syncNavHeight);

  if (loadCached()) await enter();
  else {
    try { await refresh(); await enter(); } catch (e) { showLogin(e instanceof AuthError ? '' : e.message); }
  }

  if ('serviceWorker' in navigator && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
}

boot();
