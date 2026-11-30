// 搜索封面与基本信息：Apple 由手机直接查（避开 Cloudflare 被限流），豆瓣 / 维基百科走服务器，两边合并排序
import { api } from './core.js';
import { itunesUrls, parseItunes, rank } from './catalog-core.js';

const cache = new Map(); // 同一次打开 App 里，同样的关键词不重复请求
let appleBlockedUntil = 0; // Apple 限流（429）后暂停一会儿，别越查越被封

async function apple(kind, q) {
  if (Date.now() < appleBlockedUntil) return [];
  const lists = await Promise.allSettled(itunesUrls(kind, q).map(async (u) => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 8000);
    try {
      const res = await fetch(u, { signal: ctrl.signal });
      if (res.status === 429 || res.status === 403) { appleBlockedUntil = Date.now() + 60_000; throw new Error('Apple 限流'); }
      if (!res.ok) throw new Error(`Apple ${res.status}`);
      return parseItunes(await res.json(), kind, (u.match(/country=(\w+)/) || [])[1]);
    } finally { clearTimeout(t); }
  }));
  return lists.flatMap((l) => (l.status === 'fulfilled' ? l.value : []));
}

export async function searchCatalog(kind, q) {
  q = q.trim();
  if (!q) return [];
  const key = `${kind}|${q}`;
  if (cache.has(key)) return cache.get(key);
  const [server, local] = await Promise.allSettled([
    api(`/api/lookup?kind=${kind}&q=${encodeURIComponent(q)}`),
    apple(kind, q),
  ]);
  const all = [
    ...(server.status === 'fulfilled' ? server.value.results : []),
    ...(local.status === 'fulfilled' ? local.value : []),
  ];
  if (!all.length && server.status === 'rejected') throw server.reason;
  // 服务器来源（中文资料更准）排前面，排序时同分保持这个先后
  const ranked = rank(all, q);
  if (ranked.length) cache.set(key, ranked);
  return ranked;
}

/** 选中的封面在手机上下载并压缩，随修改一起上传；下载不了（来源不允许跨域）就交给服务器去取 */
export async function prepareCover(cover) {
  if (!cover?.url) return cover;
  const got = await toDataUrl(cover.url) || (cover.fallback && await toDataUrl(cover.fallback));
  return got ? { dataUrl: got } : cover;
}

async function toDataUrl(url) {
  try {
    const res = await fetch(url, { mode: 'cors', referrerPolicy: 'no-referrer' });
    if (!res.ok) throw new Error(String(res.status));
    const bmp = await createImageBitmap(await res.blob());
    const scale = Math.min(1, 900 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * scale);
    c.height = Math.round(bmp.height * scale);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.86);
  } catch {
    return '';
  }
}
