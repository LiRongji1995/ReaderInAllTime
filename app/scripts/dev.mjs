// 本地开发服务器：http://localhost:8791
// 数据存在 app/.dev-repo（本仓库的一个本地克隆），在这里的任何修改都不会影响真正的仓库。
//   npm run dev                       # 密码默认 dev，可在 .dev.vars 里写 APP_TOKEN=...
//   BUILD_PYTHON=/path/to/python npm run dev   # 每次提交后在副本里跑 build_page.py，模拟线上自动重建
import http from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { execFileSync, execFile } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handle } from '../src/api.js';
import { FsStore } from './store-fs.mjs';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = path.resolve(APP, '..');
const DEV_REPO = process.env.DEV_REPO || path.join(APP, '.dev-repo');
const PORT = Number(process.env.PORT || 8791);

const vars = Object.fromEntries(
  (existsSync(path.join(APP, '.dev.vars')) ? readFileSync(path.join(APP, '.dev.vars'), 'utf8') : '')
    .split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#') && l.includes('='))
    .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]),
);
const env = { APP_TOKEN: vars.APP_TOKEN || 'dev', GITHUB_REPO: 'LiRongji1995/ReaderInAllTime' };

if (!existsSync(DEV_REPO)) {
  console.log(`首次运行：把仓库克隆到 ${DEV_REPO}（本地副本，随便改）`);
  execFileSync('git', ['clone', '-q', REPO, DEV_REPO]);
}

const afterCommit = process.env.BUILD_PYTHON
  ? (sha) => new Promise((resolve) => execFile(process.env.BUILD_PYTHON, ['scripts/build_page.py'], { cwd: DEV_REPO }, (err, out) => {
      console.log(err ? `build_page 失败：${err.message}` : `build_page（${sha.slice(0, 7)}）：${out.trim()}`);
      resolve();
    }))
  : undefined;
const store = new FsStore(DEV_REPO, { afterCommit });

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  try {
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/img/')) {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const request = new Request(url, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks) });
      const response = await handle(request, env, store);
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
      console.log(req.method, url.pathname + url.search, response.status);
      return;
    }
    let file = path.join(APP, 'public', url.pathname === '/' ? 'index.html' : url.pathname);
    if (!file.startsWith(path.join(APP, 'public')) || !existsSync(file)) file = path.join(APP, 'public', 'index.html');
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(await readFile(file));
  } catch (e) {
    console.error(e);
    res.writeHead(500).end(String(e.message));
  }
}).listen(PORT, () => console.log(`书影音开发服务器：http://localhost:${PORT}  （密码：${env.APP_TOKEN === 'dev' ? 'dev' : '见 .dev.vars'}）`));
