// 离线：打开 App 时先走网络、断网时用缓存的页面；书单接口同样先走网络；封面图先用缓存
// 改了前端文件后把 VERSION 加 1，手机下次打开会自动更新
const VERSION = 14;
const SHELL = `rit-shell-v${VERSION}`;
const DATA = 'rit-data';
const IMAGES = 'rit-images';
// 注意：不要缓存 /index.html —— Cloudflare 会把它 307 跳转到 /，
// 用带跳转的缓存去响应页面打开请求，Safari 会直接拒绝（v1 的 bug）。
const FILES = [
  '/', '/style.css', '/theme-init.js', '/manifest.webmanifest',
  '/js/main.js', '/js/core.js', '/js/data.js', '/js/shelf.js', '/js/item.js', '/js/note.js',
  '/js/add.js', '/js/stats.js', '/js/markdown.js', '/js/sheet.js', '/js/catalog.js', '/js/catalog-core.js', '/js/discover.js', '/icons/icon-192.png', '/icons/apple-touch-icon.png',
];

/** 跟随过跳转的响应不能直接拿去响应页面请求：重新包一层干净的 Response */
async function clean(res) {
  if (!res || !res.redirected) return res;
  return new Response(await res.blob(), { status: res.status, statusText: res.statusText, headers: res.headers });
}

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(SHELL);
    await Promise.all(FILES.map(async (f) => {
      const res = await fetch(f, { cache: 'no-cache' });
      if (res.ok) await c.put(f, await clean(res));
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('rit-shell-') && k !== SHELL).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  // 打开 App：先走网络（总是最新），断网时用缓存的首页
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      try {
        const res = await fetch(req);
        if (res.ok) { const copy = await clean(res.clone()); caches.open(SHELL).then((c) => c.put('/', copy)); }
        return await clean(res);
      } catch {
        return (await caches.match('/', { cacheName: SHELL })) || Response.error();
      }
    })());
    return;
  }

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

  // 样式、脚本、图标：先用缓存，同时后台更新
  e.respondWith(caches.open(SHELL).then(async (c) => {
    const hit = await c.match(req);
    const net = fetch(req).then(async (res) => { if (res.ok) await c.put(req, await clean(res.clone())); return res; }).catch(() => hit);
    return hit || net;
  }));
});
