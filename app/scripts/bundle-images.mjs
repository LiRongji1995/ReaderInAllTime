// 部署前把仓库里已有的封面 / 海报复制进 public/img/，随 Worker 一起发布到 Cloudflare 边缘节点，
// 打开 App 时不必再逐张去 GitHub 取图（workers.dev 上没有服务端缓存，逐张取很慢）。
// 访问仍需登录：/img/* 先经过 Worker 校验密码，再从静态资源里读出（见 wrangler.toml 的 run_worker_first）。
// 之后在 App 里新加的封面不在包里，Worker 会自动回落到 GitHub 读取；下次部署时就会被打进包里。
import { cp, rm, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = path.resolve(APP, '..');
const OUT = path.join(APP, 'public', 'img', 'assets');

await rm(path.join(APP, 'public', 'img'), { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
let n = 0;
for (const dir of ['covers', 'posters', 'library']) {
  const src = path.join(REPO, 'assets', dir);
  if (!existsSync(src)) continue;
  await cp(src, path.join(OUT, dir), { recursive: true, filter: (f) => !/\.md$/i.test(f) });
  n++;
}
console.log(`bundled images from ${n} folders into public/img/assets`);
