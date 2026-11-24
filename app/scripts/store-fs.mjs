// 本地开发用的存储：一个本地 git 仓库（默认是 app/.dev-repo，从本仓库克隆出来的副本）。
// 接口与 GitHubStore 相同：head / readText / readBinary / commit。
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ConflictError } from '../src/store-github.js';

const run = promisify(execFile);

export class FsStore {
  constructor(dir, { author = { name: 'Li Rongji', email: '45198436+LiRongji1995@users.noreply.github.com' }, afterCommit } = {}) {
    this.dir = dir;
    this.author = author;
    this.afterCommit = afterCommit;
  }

  async git(args, opts = {}) {
    const { stdout } = await run('git', args, { cwd: this.dir, maxBuffer: 64 * 1024 * 1024, encoding: opts.binary ? 'buffer' : 'utf8', env: { ...process.env, ...opts.env } });
    return stdout;
  }

  async head() {
    return (await this.git(['rev-parse', 'HEAD'])).trim();
  }

  async readText(p, ref = 'HEAD') {
    try { return await this.git(['show', `${ref}:${p}`]); } catch { return null; }
  }

  async readBinary(p, ref = 'HEAD') {
    try { return new Uint8Array(await this.git(['show', `${ref}:${p}`], { binary: true })); } catch { return null; }
  }

  async commit({ message, files, parent }) {
    if ((await this.head()) !== parent) throw new ConflictError('仓库刚被别处更新');
    for (const f of files) {
      const abs = path.join(this.dir, f.path);
      if (!abs.startsWith(this.dir + path.sep)) throw new Error(`非法路径：${f.path}`);
      if (f.delete) { await rm(abs, { force: true }); continue; }
      await mkdir(path.dirname(abs), { recursive: true });
      await writeFile(abs, f.bytes ?? f.text);
    }
    await this.git(['add', '-A', '--', ...files.map((f) => f.path)]);
    const env = { GIT_AUTHOR_NAME: this.author.name, GIT_AUTHOR_EMAIL: this.author.email, GIT_COMMITTER_NAME: this.author.name, GIT_COMMITTER_EMAIL: this.author.email };
    await this.git(['commit', '-q', '-m', message], { env });
    const sha = await this.head();
    if (this.afterCommit) await this.afterCommit(sha);
    return sha;
  }
}
