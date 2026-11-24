// 极简 Markdown 渲染：标题、段落、有序/无序列表、引用、表格、分隔线、粗体/斜体/行内代码/链接。
// 原文里的 HTML 标签一律去掉（笔记里只有排版用的 <p>/<img>/<table> 包装），内容全部转义，不执行任何 HTML。

const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function inline(s) {
  let out = esc(s);
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '$1'); // 仓库内相对链接在 App 里没有意义，只留文字
  return out;
}

export function renderMarkdown(src) {
  const lines = String(src || '')
    .replace(/\r\n?/g, '\n')
    .replace(/<!--[\s\S]*?-->/g, '')
    .split('\n')
    .map((l) => l.replace(/<\/?[a-zA-Z][^>]*>/g, '').replace(/&emsp;|&nbsp;/g, ' '));
  const html = [];
  let i = 0;
  const isTableSep = (l) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l);
  const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => inline(c.trim()));

  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    let m;
    if ((m = /^(#{1,6})\s+(.*)$/.exec(l))) { const n = Math.min(m[1].length + 1, 4); html.push(`<h${n}>${inline(m[2])}</h${n}>`); i++; continue; }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(l)) { html.push('<hr>'); i++; continue; }
    if (l.includes('|') && isTableSep(lines[i + 1] || '')) {
      const head = cells(l); i += 2;
      const rows = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) rows.push(cells(lines[i++]));
      html.push(`<table><thead><tr>${head.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
      continue;
    }
    if (/^>\s?/.test(l)) {
      const buf = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) buf.push(lines[i++].replace(/^>\s?/, ''));
      html.push(`<blockquote>${buf.map(inline).join('<br>')}</blockquote>`);
      continue;
    }
    if ((m = /^\s*(\d+)\.\s+(.*)$/.exec(l))) {
      const start = Number(m[1]);
      const items = [];
      // 编号列表的条目之间常有空行，一并收进同一个列表
      while (i < lines.length) {
        const mm = /^\s*\d+\.\s+(.*)$/.exec(lines[i]);
        if (mm) { items.push(mm[1]); i++; continue; }
        if (!lines[i].trim() && /^\s*\d+\.\s+/.test(lines[i + 1] || '')) { i++; continue; }
        if (lines[i].trim() && /^\s{2,}/.test(lines[i])) { items[items.length - 1] += ' ' + lines[i].trim(); i++; continue; }
        break;
      }
      html.push(`<ol${start !== 1 ? ` start="${start}"` : ''}>${items.map((t) => `<li>${inline(t)}</li>`).join('')}</ol>`);
      continue;
    }
    if (/^\s*[-*+]\s+/.test(l)) {
      const items = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*[-*+]\s+/, ''));
      html.push(`<ul>${items.map((t) => `<li>${inline(t)}</li>`).join('')}</ul>`);
      continue;
    }
    const buf = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|>|\s*\d+\.\s|\s*[-*+]\s|\s*-{3,}\s*$)/.test(lines[i])) buf.push(lines[i++].trim());
    if (buf.length) html.push(`<p>${buf.map(inline).join('<br>')}</p>`);
    else i++;
  }
  return html.join('\n');
}
