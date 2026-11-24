// Cloudflare Worker 入口：/api/* 和 /img/* 走接口，其余是 public/ 里的静态文件
import { handle } from './api.js';
import { GitHubStore } from './store-github.js';

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith('/api/') || pathname.startsWith('/img/')) {
      let store;
      try {
        store = new GitHubStore(env);
      } catch (e) {
        return new Response(JSON.stringify({ error: e.message }), { status: 500, headers: { 'Content-Type': 'application/json' } });
      }
      return handle(request, env, store, { imageCache: caches.default, assets: env.ASSETS });
    }
    return env.ASSETS.fetch(request);
  },
};
