import { ConflictError } from '../src/store-github.js';

export const CSV = `id,list,kind,title,creator,year,category,rating,date,review,image,note
aaaa0001,2026,book,原则,瑞·达利欧,,思想,,,,assets/covers/2026/11.jpg,notes/2026/principles.md
aaaa0002,2026,film,七宗罪,大卫·芬奇,1995,犯罪,,,,assets/posters/2026/14.jpg,
aaaa0003,watchlist,film,宾虚,威廉·惠勒,1959,史诗,,,,assets/posters/watchlist/02.jpg,
`;

/** 内存里的假仓库，接口同 GitHubStore */
export class MemoryStore {
  constructor(files = { 'data/library.csv': CSV, 'notes/2026/principles.md': '# 原则\n\n1. 第一条\n' }) {
    this.files = new Map(Object.entries(files));
    this.commits = [];
    this.n = 1;
    this.failNext = 0; // 让接下来的 N 次提交模拟冲突
  }
  async head() { return `sha${this.n}`; }
  async readText(p) { const v = this.files.get(p); return v == null ? null : typeof v === 'string' ? v : new TextDecoder().decode(v); }
  async readBinary(p) { const v = this.files.get(p); return v == null ? null : typeof v === 'string' ? new TextEncoder().encode(v) : v; }
  async commit({ message, files, parent }) {
    if (parent !== `sha${this.n}`) throw new ConflictError('stale');
    if (this.failNext > 0) { this.failNext--; this.n++; throw new ConflictError('someone else pushed'); }
    for (const f of files) {
      if (f.delete) this.files.delete(f.path);
      else this.files.set(f.path, f.bytes ?? f.text);
    }
    this.commits.push({ message, paths: files.map((f) => f.path) });
    this.n++;
    return `sha${this.n}`;
  }
}

export const ENV = { APP_TOKEN: 'secret-pass', GITHUB_REPO: 'me/repo' };

export function req(path, { method = 'GET', body, token = ENV.APP_TOKEN, cookie } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (cookie) headers.Cookie = cookie;
  if (body) headers['Content-Type'] = 'application/json';
  return new Request(`https://app.example${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
}

// 一张最小的合法 JPEG（>500 字节）
export const JPEG = 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(600, 1), Buffer.from([0xff, 0xd9])]).toString('base64');
