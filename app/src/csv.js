// 读写 data/library.csv（RFC 4180，与 Python csv 模块默认格式兼容）

export const COLUMNS = ['id', 'list', 'kind', 'title', 'creator', 'year', 'category', 'rating', 'date', 'review', 'image', 'note'];

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  let i = 0;
  if (text.charCodeAt(0) === 0xfeff) i = 1; // BOM
  for (; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  if (!rows.length) return { columns: COLUMNS.slice(), records: [] };
  const columns = rows[0].map((h) => h.trim());
  const records = rows.slice(1).map((r) => {
    const o = {};
    columns.forEach((h, k) => { o[h] = (r[k] ?? '').trim(); });
    return o;
  });
  return { columns, records };
}

function cell(v) {
  const s = v == null ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** 写回时保留原有列顺序，缺的标准列补在后面 */
export function serializeCsv(records, columns = COLUMNS) {
  const cols = [...columns];
  for (const c of COLUMNS) if (!cols.includes(c)) cols.push(c);
  const lines = [cols.join(',')];
  for (const r of records) lines.push(cols.map((c) => cell(r[c])).join(','));
  return lines.join('\n') + '\n';
}
