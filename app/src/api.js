// /api/* 与 /img/* 的处理逻辑。与存储无关：线上用 GitHubStore，本地开发用 FsStore。

import { parseCsv, serializeCsv } from './csv.js';
import { applyOps, commitMessage, toItem, ValidationError } from './library.js';
import { ConflictError } from './store-github.js';
import { lookup, fetchCover, decodeDataUrl, wereadCategory, steamFeatured } from './lookup.js';
import { parseQuick } from './quick.js';

const CSV_PATH = 'data/library.csv';
const COOKIE = 'rit_session';
const IMG_PATH = /^assets\/[\w\-./]+\.(jpe?g|png|webp)$/i;
const IMG_TYPE = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers } });
const fail = (status, message) => json({ error: message }, status);

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

function presented(request) {
  const auth = request.headers.get('Authorization') || '';
  if (auth.startsWith('Bearer ')) return auth.slice(7);
  const m = (request.headers.get('Cookie') || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : '';
}

function cookie(value, maxAge, secure) {
  return `${COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}

// 在 GitHub 网页上手动加的行可能没有 id：按「类别|标题」算一个稳定的 id（FNV-1a），每次读取结果相同
export function ensureIds(records) {
  const used = new Set(records.map((r) => r.id).filter(Boolean));
  for (const r of records) {
    if (r.id) continue;
    let h = 0x811c9dc5;
    for (const ch of new TextEncoder().encode(`${r.kind}|${r.title}`)) h = Math.imul(h ^ ch, 0x01000193) >>> 0;
    let id = h.toString(16).padStart(8, '0');
    while (used.has(id)) id = ((parseInt(id, 16) + 1) >>> 0).toString(16).padStart(8, '0');
    used.add(id);
    r.id = id;
  }
}

// 同一个 isolate 里缓存最近一次读到的 CSV，版本（commit sha）没变就不再下载
let cache = { version: null, parsed: null };
let screenCache = { version: null, text: null };

async function loadLibrary(store) {
  const version = await store.head();
  if (cache.version !== version) {
    const text = await store.readText(CSV_PATH, version);
    if (text == null) throw new Error(`仓库里找不到 ${CSV_PATH}`);
    const parsed = parseCsv(text);
    ensureIds(parsed.records);
    cache = { version, parsed };
  }
  return { version, ...cache.parsed };
}

async function resolveCovers(ops, fetchImpl) {
  const covers = new Map();
  const files = [];
  for (const op of ops) {
    if (op.type !== 'upsert' || !op.cover) continue;
    const id = String(op.item?.id || '');
    let img;
    try {
      img = op.cover.dataUrl ? decodeDataUrl(op.cover.dataUrl) : await fetchCover(op.cover.url, fetchImpl);
    } catch {
      // 主图取不到（比如新游戏还没有竖版封面）就试备用图
      if (op.cover.fallback) {
        try { img = await fetchCover(op.cover.fallback, fetchImpl); } catch { /* 两个都不行就不要封面 */ }
      }
    }
    if (!img) {
      // 封面取不到不该连累条目本身：照常保存，只是没有封面（之后可以在详情里换）
      console.warn(`cover skipped for ${id}`);
      continue;
    }
    const path = `assets/library/${id}-${Date.now().toString(36)}.${img.ext}`;
    covers.set(id, path);
    files.push({ path, bytes: img.bytes });
  }
  return { covers, files };
}

export async function sync(store, ops, fetchImpl = fetch) {
  if (!Array.isArray(ops) || !ops.length) throw new ValidationError('没有要同步的修改');
  if (ops.length > 200) throw new ValidationError('一次最多同步 200 项');
  const { covers, files: coverFiles } = await resolveCovers(ops, fetchImpl);
  for (let attempt = 0; attempt < 4; attempt++) {
    const lib = await loadLibrary(store);
    const { records, files, summary } = applyOps(lib.records, ops, covers);
    if (!summary.length && !coverFiles.length) return { version: lib.version, items: records.map(toItem), summary };
    try {
      const version = await store.commit({
        message: commitMessage(summary),
        parent: lib.version,
        files: [{ path: CSV_PATH, text: serializeCsv(records, lib.columns) }, ...files, ...coverFiles],
      });
      cache = { version, parsed: { columns: lib.columns, records } };
      return { version, items: records.map(toItem), summary };
    } catch (e) {
      if (!(e instanceof ConflictError)) throw e;
      cache = { version: null, parsed: null }; // 仓库被别处更新了：重新读取后再应用一次
    }
  }
  throw new Error('仓库一直在变，稍后再试');
}

export async function handle(request, env, store, { fetchImpl = fetch, imageCache, assets } = {}) {
  const url = new URL(request.url);
  const path = url.pathname;
  const secure = url.protocol === 'https:';

  try {
    if (path === '/api/login' && request.method === 'POST') {
      const { password } = await request.json().catch(() => ({}));
      if (!env.APP_TOKEN) return fail(500, '服务器还没设置访问密码 APP_TOKEN');
      if (!safeEqual(String(password || ''), env.APP_TOKEN)) return fail(401, '密码不对');
      return json({ ok: true }, 200, { 'Set-Cookie': cookie(env.APP_TOKEN, 60 * 60 * 24 * 365, secure) });
    }
    if (path === '/api/logout' && request.method === 'POST') {
      return json({ ok: true }, 200, { 'Set-Cookie': cookie('', 0, secure) });
    }

    if (!env.APP_TOKEN || !safeEqual(presented(request), env.APP_TOKEN)) return fail(401, '请先登录');

    if (path === '/api/library' && request.method === 'GET') {
      const lib = await loadLibrary(store);
      return json({ version: lib.version, items: lib.records.map(toItem), repo: env.GITHUB_REPO || '' });
    }

    if (path === '/api/sync' && request.method === 'POST') {
      const body = await request.json().catch(() => null);
      return json(await sync(store, body?.ops, fetchImpl));
    }

    if (path === '/api/note' && request.method === 'GET') {
      const lib = await loadLibrary(store);
      const r = lib.records.find((x) => x.id === url.searchParams.get('id'));
      if (!r) return fail(404, '找不到这个条目');
      const markdown = r.note ? await store.readText(r.note, lib.version) : null;
      return json({ id: r.id, path: r.note, markdown: markdown || '' });
    }

    if (path === '/api/lookup' && request.method === 'GET') {
      return json(await lookup(url.searchParams.get('kind') || 'book', url.searchParams.get('q') || '', fetchImpl));
    }

    if (path === '/api/discover/screen' && request.method === 'GET') {
      const version = await store.head();
      if (screenCache.version !== version) {
        const text = await store.readText('data/discover/screen.json', version);
        screenCache = { version, text: text || '{"items":[]}' };
      }
      return new Response(screenCache.text, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, max-age=600' } });
    }

    if (path === '/api/discover/books' && request.method === 'GET') {
      return json(await wereadCategory(url.searchParams.get('cat'), Number(url.searchParams.get('index') || 0), fetchImpl));
    }

    if (path === '/api/discover/games' && request.method === 'GET') {
      return json(await steamFeatured(url.searchParams.get('list') || 'top_sellers', fetchImpl));
    }

    if (path === '/api/quick' && request.method === 'POST') {
      const { text, today } = await request.json().catch(() => ({}));
      if (!text || String(text).length > 300) return fail(400, '说一句话就好（300 字以内）');
      return json(await parseQuick(env, String(text), /^\d{4}-\d{2}-\d{2}$/.test(today || '') ? today : new Date().toISOString().slice(0, 10)));
    }

    if (path.startsWith('/img/') && request.method === 'GET') {
      const file = decodeURIComponent(path.slice(5));
      if (!IMG_PATH.test(file) || file.includes('..')) return fail(400, '图片路径不对');
      if (assets) {
        const bundled = await assets.fetch(new Request(url.toString()));
        if (bundled.ok) {
          return new Response(bundled.body, { headers: { 'Content-Type': bundled.headers.get('Content-Type') || IMG_TYPE[file.split('.').pop().toLowerCase()], 'Cache-Control': 'private, max-age=31536000, immutable' } });
        }
      }
      const hit = imageCache && (await imageCache.match(request.url));
      if (hit) return hit;
      const bytes = await store.readBinary(file);
      if (!bytes) return fail(404, '图片不存在');
      const res = new Response(bytes, {
        headers: { 'Content-Type': IMG_TYPE[file.split('.').pop().toLowerCase()], 'Cache-Control': 'private, max-age=31536000, immutable' },
      });
      if (imageCache) await imageCache.put(request.url, res.clone());
      return res;
    }

    return fail(404, '没有这个接口');
  } catch (e) {
    if (e instanceof ValidationError) return fail(400, e.message);
    if (e.status) return fail(e.status, e.message);
    console.error(e);
    return fail(502, e.message || '服务器出错了');
  }
}

export function _resetCache() {
  cache = { version: null, parsed: null };
}
