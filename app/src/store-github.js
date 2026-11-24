// 把 GitHub 私有仓库当作数据库：读文件、一次提交写多个文件
// 需要 env.GITHUB_TOKEN（fine-grained token，仅此仓库，Contents: Read and write）

export class ConflictError extends Error {}

const API = 'https://api.github.com';

export function bytesToBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export class GitHubStore {
  constructor(env, fetchImpl = fetch) {
    if (!env.GITHUB_TOKEN) throw new Error('缺少 GITHUB_TOKEN（用 wrangler secret put GITHUB_TOKEN 设置）');
    this.repo = env.GITHUB_REPO;
    this.branch = env.GITHUB_BRANCH || 'main';
    this.token = env.GITHUB_TOKEN;
    this.author = env.COMMIT_NAME && env.COMMIT_EMAIL ? { name: env.COMMIT_NAME, email: env.COMMIT_EMAIL } : undefined;
    // 不能写成 this.fetch = fetch 再用 this.fetch(...) 调用：Cloudflare 运行时要求 fetch 的 this 不能是别的对象，
    // 否则报 "Illegal invocation"。包一层箭头函数，按普通函数调用。
    this.fetch = (url, init) => fetchImpl(url, init);
  }

  async call(path, { method = 'GET', body, accept = 'application/vnd.github+json', raw = false } = {}) {
    const res = await this.fetch(`${API}/repos/${this.repo}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.token}`,
        Accept: accept,
        'User-Agent': 'reader-in-all-time-app',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 404) return null;
    if (method === 'PATCH' && res.status === 422) throw new ConflictError('仓库刚被别处更新');
    if (!res.ok) throw new Error(`GitHub ${method} ${path} → ${res.status} ${(await res.text()).slice(0, 200)}`);
    return raw ? res : res.json();
  }

  async head() {
    const ref = await this.call(`/git/ref/heads/${this.branch}`);
    if (!ref) throw new Error(`找不到分支 ${this.branch}`);
    return ref.object.sha;
  }

  async readText(path, ref) {
    const res = await this.call(`/contents/${encodePath(path)}?ref=${ref || this.branch}`, { accept: 'application/vnd.github.raw+json', raw: true });
    return res ? res.text() : null;
  }

  async readBinary(path, ref) {
    const res = await this.call(`/contents/${encodePath(path)}?ref=${ref || this.branch}`, { accept: 'application/vnd.github.raw+json', raw: true });
    return res ? new Uint8Array(await res.arrayBuffer()) : null;
  }

  /** files: [{path, text} | {path, bytes} | {path, delete:true}]；parent 不是最新时抛 ConflictError */
  async commit({ message, files, parent }) {
    const base = await this.call(`/git/commits/${parent}`);
    const tree = [];
    for (const f of files) {
      if (f.delete) { tree.push({ path: f.path, mode: '100644', type: 'blob', sha: null }); continue; }
      const blob = f.bytes
        ? await this.call('/git/blobs', { method: 'POST', body: { content: bytesToBase64(f.bytes), encoding: 'base64' } })
        : await this.call('/git/blobs', { method: 'POST', body: { content: f.text, encoding: 'utf-8' } });
      tree.push({ path: f.path, mode: '100644', type: 'blob', sha: blob.sha });
    }
    const newTree = await this.call('/git/trees', { method: 'POST', body: { base_tree: base.tree.sha, tree } });
    const commit = await this.call('/git/commits', {
      method: 'POST',
      body: { message, tree: newTree.sha, parents: [parent], ...(this.author ? { author: this.author } : {}) },
    });
    await this.call(`/git/refs/heads/${this.branch}`, { method: 'PATCH', body: { sha: commit.sha, force: false } });
    return commit.sha;
  }
}

function encodePath(p) {
  return p.split('/').map(encodeURIComponent).join('/');
}
