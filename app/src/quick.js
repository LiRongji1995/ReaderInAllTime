// 一句话记录：用 Workers AI 把「昨晚看完了阿拉伯的劳伦斯，四星半」拆成结构化字段

const SYSTEM = `你是一个书影音记录助手。用户会用一句中文描述读书、看电影或听专辑的情况。
只输出一个 JSON 对象，不要任何解释，字段如下：
{"kind":"book|film|tv|song|album|game","title":"作品名（不带书名号）","status":"want|doing|done","rating":数字或null,"date":"YYYY-MM-DD 或空字符串","review":"一句话感想，没有就空字符串"}
规则：
- 读/看完/听完/通关 → done；在读/正在看/听到一半/在玩 → doing；想读/想看/想听/想玩/种草 → want
- 评分按 5 分制，可以有 .5；「四星半」=4.5，「满分」=5，「十分制8分」=4；没提评分就 null
- 「今天」「昨晚」「上周六」等换算成具体日期，今天是 {TODAY}；没提就空字符串
- 书、小说、读 → book；电影、片子、看 → film；电视剧、剧、美剧、日剧、韩剧、追剧 → tv；歌、单曲、听 → song；游戏、玩、通关、打完 → game；明确说专辑、唱片 → album`;

export function extractJson(text) {
  const m = String(text || '').replace(/<think>[\s\S]*?<\/think>/g, '').match(/\{[\s\S]*\}/);
  if (!m) throw new Error('没能理解这句话');
  const o = JSON.parse(m[0]);
  const kind = ['book', 'film', 'tv', 'song', 'album', 'game'].includes(o.kind) ? o.kind : 'book';
  const status = ['want', 'doing', 'done'].includes(o.status) ? o.status : 'done';
  let rating = Number(o.rating);
  rating = rating >= 0.5 && rating <= 5 ? Math.round(rating * 2) / 2 : null;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(o.date || '') ? o.date : '';
  return { kind, title: String(o.title || '').replace(/[《》]/g, '').trim(), status, rating, date, review: String(o.review || '').trim() };
}

export async function parseQuick(env, text, today) {
  if (!env.AI) throw Object.assign(new Error('这台服务器没有开启 Workers AI'), { status: 501 });
  const out = await env.AI.run(env.AI_MODEL || '@cf/qwen/qwen3.8-27b', {
    messages: [
      { role: 'system', content: SYSTEM.replace('{TODAY}', today) },
      { role: 'user', content: text },
    ],
    max_tokens: 300,
  });
  return extractJson(out?.response ?? out?.result?.response ?? out);
}
