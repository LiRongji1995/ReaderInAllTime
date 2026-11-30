import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseCsv, serializeCsv } from '../src/csv.js';
import { applyOps, commitMessage, ValidationError } from '../src/library.js';
import { extractJson } from '../src/quick.js';
import { CSV } from './helpers.js';

describe('csv', () => {
  it('round-trips the real library.csv byte for byte', () => {
    const text = readFileSync(new URL('../../data/library.csv', import.meta.url), 'utf8');
    const { columns, records } = parseCsv(text);
    expect(records.length).toBeGreaterThan(50);
    expect(columns[0]).toBe('id');
    expect(serializeCsv(records, columns)).toBe(text);
  });

  it('quotes commas, quotes and newlines', () => {
    const recs = [{ id: 'x1', title: 'A, "B"', review: 'line1\nline2' }];
    const back = parseCsv(serializeCsv(recs)).records[0];
    expect(back.title).toBe('A, "B"');
    expect(back.review).toBe('line1\nline2');
  });

  it('keeps unknown extra columns when writing', () => {
    const { columns, records } = parseCsv('id,title,mood\nx1,T,happy\n');
    const out = serializeCsv(records, columns);
    expect(out.split('\n')[0]).toBe('id,title,mood,list,kind,creator,year,category,rating,date,review,image,note');
    expect(parseCsv(out).records[0].mood).toBe('happy');
  });
});

describe('applyOps', () => {
  const base = () => parseCsv(CSV).records;

  it('adds a new item at the end', () => {
    const { records, summary } = applyOps(base(), [{ type: 'upsert', item: { id: 'bbbb0001', list: '2026', kind: 'album', title: 'Blue', creator: 'Joni Mitchell', rating: '4.5' } }]);
    expect(records.at(-1)).toMatchObject({ id: 'bbbb0001', kind: 'album', rating: '4.5' });
    expect(summary).toEqual(['添加《Blue》']);
  });

  it('merges only the given fields and describes them', () => {
    const { records, summary } = applyOps(base(), [{ type: 'upsert', item: { id: 'aaaa0003', list: '2026', rating: '5', date: '2026-11-20' } }]);
    const r = records.find((x) => x.id === 'aaaa0003');
    expect(r).toMatchObject({ list: '2026', rating: '5', date: '2026-11-20', creator: '威廉·惠勒', category: '史诗' });
    expect(summary[0]).toBe('更新《宾虚》：评分 5，→ 2026，日期');
  });

  it('strips 书名号 wrapped around a whole title', () => {
    const { records, summary } = applyOps(base(), [{ type: 'upsert', item: { id: 'bbbb0002', list: '2026', kind: 'game', title: '《红色警戒 2》' } }]);
    expect(records.at(-1).title).toBe('红色警戒 2');
    expect(summary).toEqual(['添加《红色警戒 2》']);
  });

  it('rejects bad values', () => {
    expect(() => applyOps(base(), [{ type: 'upsert', item: { id: 'aaaa0002', rating: '4.3' } }])).toThrow(ValidationError);
    expect(() => applyOps(base(), [{ type: 'upsert', item: { id: 'aaaa0002', list: 'someday' } }])).toThrow(ValidationError);
    expect(() => applyOps(base(), [{ type: 'upsert', item: { id: 'cccc0001', list: '2026', kind: 'boardgame', title: 'X' } }])).toThrow(ValidationError);
    expect(() => applyOps(base(), [{ type: 'upsert', item: { id: '../x', title: 'X' } }])).toThrow(ValidationError);
  });

  it('delete is idempotent; note creates or removes the file', () => {
    let r = applyOps(base(), [{ type: 'delete', id: 'aaaa0002' }, { type: 'delete', id: 'aaaa0002' }]);
    expect(r.records.map((x) => x.id)).toEqual(['aaaa0001', 'aaaa0003']);
    r = applyOps(base(), [{ type: 'note', id: 'aaaa0002', markdown: '很好看' }]);
    expect(r.records.find((x) => x.id === 'aaaa0002').note).toBe('notes/aaaa0002.md');
    expect(r.files).toEqual([{ path: 'notes/aaaa0002.md', text: '很好看\n' }]);
    r = applyOps(base(), [{ type: 'note', id: 'aaaa0001', markdown: '  ' }]);
    expect(r.files).toEqual([{ path: 'notes/2026/principles.md', delete: true }]);
    expect(r.records[0].note).toBe('');
  });

  it('commit messages stay short for big batches', () => {
    expect(commitMessage(['a', 'b'])).toBe('app: a；b');
    expect(commitMessage(['a', 'b', 'c', 'd']).split('\n')[0]).toBe('app: a；b 等 4 项');
  });
});

describe('quick parse', () => {
  it('extracts and normalises model output', () => {
    const out = extractJson('<think>嗯</think>好的：{"kind":"film","title":"《阿拉伯的劳伦斯》","status":"done","rating":4.5,"date":"2026-11-23","review":""}');
    expect(out).toEqual({ kind: 'film', title: '阿拉伯的劳伦斯', status: 'done', rating: 4.5, date: '2026-11-23', review: '' });
    expect(extractJson('{"kind":"x","title":"T","status":"?","rating":9}')).toMatchObject({ kind: 'book', status: 'done', rating: null });
  });
});
