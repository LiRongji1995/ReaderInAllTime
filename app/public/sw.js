// 离线：App 外壳预缓存；书单接口先走网络、断网用上次的；封面图先用缓存
// 改了前端文件后把 VERSION 加 1，手机下次打开会自动更新
const VERSION = 1;
const SHELL = `rit-shell-v${VERSION}`;
const DATA = 'rit-data';
const IMAGES = 'rit-images';
const FILES = [
  '/', '/index.html', '/style.css', '/theme-init.js', '/manifest.webmanifest',
  '/js/main.js', '/js/core.js', '/js/data.js', '/js/shelf.js', '/js/item.js', '/js/note.js',
  '/js/add.js', '/js/stats.js', '/js/markdown.js', '/icons/icon-192.png', '/icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('rit-shell-') && k !== SHELL).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  if (url.pathname.startsWith('/img/')) {
    e.respondWith(caches.open(IMAGES).then(async (c) => {
      const hit = await c.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) c.put(req, res.clone());
      return res;
    }));
    return;
  }
  if (url.pathname === '/api/library' || url.pathname === '/api/note') {
    e.respondWith(fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(DATA).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.open(DATA).then((c) => c.match(req)).then((hit) => hit || Response.error())));
    return;
  }
  if (url.pathname.startsWith('/api/')) return;

  // 外壳：先用缓存，同时后台更新
  e.respondWith(caches.open(SHELL).then(async (c) => {
    const key = req.mode === 'navigate' ? '/index.html' : req;
    const hit = await c.match(key);
    const net = fetch(req).then((res) => { if (res.ok && req.mode !== 'navigate') c.put(req, res.clone()); return res; }).catch(() => hit);
    return hit || net;
  }));
});
