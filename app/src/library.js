// 书单数据：校验、把 App 里的修改（ops）应用到 library.csv 的记录上

import { COLUMNS } from './csv.js';

export const KINDS = ['book', 'film', 'tv', 'song', 'album', 'game'];
export const KIND_ZH = { book: '书', film: '电影', tv: '剧集', song: '单曲', album: '专辑', game: '游戏' };
const EDITABLE = ['list', 'kind', 'title', 'creator', 'year', 'category', 'rating', 'date', 'review'];
const LIMITS = { title: 200, creator: 200, category: 40, review: 500 };

export class ValidationError extends Error {}

export function newId() {
  const b = new Uint8Array(4);
  crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

function clean(field, value) {
  let v = value == null ? '' : String(value).trim().replace(/[\r\n]+/g, ' ');
  if (LIMITS[field] && v.length > LIMITS[field]) throw new ValidationError(`${field} 太长（最多 ${LIMITS[field]} 字）`);
  switch (field) {
    case 'list':
      if (!/^(\d{4}|reading|watchlist)$/.test(v)) throw new ValidationError(`list 只能是年份、reading 或 watchlist：${v}`);
      break;
    case 'kind':
      if (!KINDS.includes(v)) throw new ValidationError(`kind 只能是 book / film / tv / song / album / game：${v}`);
      break;
    case 'title':
      v = v.replace(/^《([^《》]+)》$/, '$1').trim(); // 书名号由界面加，存进表里的标题不带
      if (!v) throw new ValidationError('标题不能为空');
      break;
    case 'year':
      if (v && !/^\d{4}$/.test(v)) throw new ValidationError(`年份格式不对：${v}`);
      break;
    case 'rating':
      if (v) {
        const n = Number(v);
        if (!(n >= 0.5 && n <= 5) || Math.round(n * 2) !== n * 2) throw new ValidationError(`评分只能是 0.5–5 之间的半星：${v}`);
        v = String(n);
      }
      break;
    case 'date':
      if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new ValidationError(`日期格式应为 YYYY-MM-DD：${v}`);
      break;
  }
  return v;
}

/** 统一成 App 用的形状 */
export function toItem(r) {
  return {
    id: r.id, list: r.list, kind: r.kind, title: r.title, creator: r.creator || '', year: r.year || '',
    category: r.category || '', rating: r.rating ? Number(r.rating) : null, date: r.date || '',
    review: r.review || '', image: r.image || '', note: r.note || '',
  };
}

/**
 * 把一批修改应用到记录上。
 * ops: {type:'upsert', item:{id,...}} | {type:'delete', id} | {type:'note', id, markdown}
 * covers: Map(id -> 仓库里的图片路径)，封面已由调用方下载好
 * 返回 { records, files, summary }，files 是除 CSV 外要一起提交的文本文件
 */
export function applyOps(records, ops, covers = new Map()) {
  const out = records.map((r) => ({ ...r }));
  const byId = new Map(out.map((r) => [r.id, r]));
  const files = [];
  const summary = [];

  for (const op of ops) {
    if (op.type === 'upsert') {
      const it = op.item || {};
      const id = String(it.id || '');
      if (!/^[0-9a-z]{6,16}$/.test(id)) throw new ValidationError(`id 不合法：${id}`);
      let r = byId.get(id);
      const isNew = !r;
      if (isNew) {
        r = Object.fromEntries(COLUMNS.map((c) => [c, '']));
        r.id = id;
        for (const f of ['list', 'kind', 'title']) r[f] = clean(f, it[f]);
      }
      const before = { ...r };
      for (const f of EDITABLE) if (f in it) r[f] = clean(f, it[f]);
      if (covers.has(id)) r.image = covers.get(id);
      if (isNew) {
        out.push(r);
        byId.set(id, r);
        summary.push(`添加《${r.title}》`);
      } else {
        const changed = EDITABLE.filter((f) => before[f] !== r[f]);
        if (before.image !== r.image) changed.push('image');
        if (changed.length) summary.push(`更新《${r.title}》${describe(before, r, changed)}`);
      }
    } else if (op.type === 'delete') {
      const r = byId.get(op.id);
      if (!r) continue; // 已经删过，重试时不报错
      out.splice(out.indexOf(r), 1);
      byId.delete(op.id);
      summary.push(`删除《${r.title}》`);
    } else if (op.type === 'note') {
      const r = byId.get(op.id);
      if (!r) throw new ValidationError(`找不到条目：${op.id}`);
      const md = String(op.markdown ?? '');
      if (md.length > 200_000) throw new ValidationError('笔记太长');
      if (!md.trim()) {
        if (r.note) files.push({ path: r.note, delete: true });
        r.note = '';
        summary.push(`删除《${r.title}》的笔记`);
      } else {
        if (!r.note) r.note = `notes/${r.id}.md`;
        files.push({ path: r.note, text: md.endsWith('\n') ? md : md + '\n' });
        summary.push(`更新《${r.title}》的笔记`);
      }
    } else {
      throw new ValidationError(`未知操作：${op.type}`);
    }
  }
  return { records: out, files, summary };
}

const STATUS = { reading: '在读', watchlist: '想看' };
const FIELD_ZH = { title: '标题', creator: '作者', year: '年份', category: '分类', date: '日期', review: '短评', image: '封面', kind: '类别' };
function describe(a, b, changed) {
  const parts = [];
  if (changed.includes('rating')) parts.push(b.rating ? `评分 ${b.rating}` : '取消评分');
  if (changed.includes('list')) parts.push(`→ ${STATUS[b.list] || b.list}`);
  const rest = changed.filter((f) => f !== 'rating' && f !== 'list');
  if (rest.length) parts.push(rest.map((f) => FIELD_ZH[f] || f).join('、'));
  return parts.length ? `：${parts.join('，')}` : '';
}

export function commitMessage(summary) {
  if (!summary.length) return 'app: 同步';
  if (summary.length <= 3) return `app: ${summary.join('；')}`;
  return `app: ${summary.slice(0, 2).join('；')} 等 ${summary.length} 项\n\n${summary.map((s) => `- ${s}`).join('\n')}`;
}
