// 笔记：查看（渲染 Markdown）与编辑，叠在详情页之上
import { $, api, esc, toast } from './core.js';
import { queue } from './data.js';
import { renderMarkdown } from './markdown.js';
import { openSheet } from './sheet.js';

export function openNote(item) {
  let text = item._note ?? '';
  let editing = !item.note && item._note == null;
  let loading = !!item.note && item._note == null;

  const html = () => `
    <div class="sheet-h">
      <span class="l"><button type="button" data-act="${editing && item.note ? 'cancel-edit' : 'close'}">${editing && item.note ? '取消' : '关闭'}</button></span>
      <h3>${esc(item.title)}</h3>
      <span class="r"><button type="button" class="strong" data-act="${editing ? 'save' : 'edit'}" ${loading ? 'disabled' : ''}>${editing ? '完成' : '编辑'}</button></span>
    </div>
    <div class="sheet-b">${
      loading ? '<div class="spinner"></div>'
        : editing ? `<textarea class="note-edit" id="note-text" placeholder="用 Markdown 写下笔记……">${esc(text)}</textarea>`
          : `<article class="md">${renderMarkdown(text) || '<p class="muted">还没有内容</p>'}</article>`
    }</div>`;

  const sheet = openSheet({
    tall: true,
    canDismiss: () => !editing || $('#note-text', sheet.el)?.value === text || confirm('放弃未保存的修改？'),
    onMount(el) {
      el.onclick = (e) => {
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (act === 'close') sheet.close();
        if (act === 'cancel-edit') { editing = false; sheet.render(html()); }
        if (act === 'edit') { editing = true; sheet.render(html()); $('#note-text', el).focus({ preventScroll: true }); }
        if (act === 'save') {
          const next = $('#note-text', el).value;
          if (next !== text) {
            queue({ type: 'note', id: item.id, markdown: next });
            item._note = next;
            if (!next.trim()) toast('笔记已清空');
          }
          text = next;
          editing = false;
          sheet.render(html());
        }
      };
    },
  });
  sheet.render(html());
  if (editing) setTimeout(() => $('#note-text', sheet.el)?.focus({ preventScroll: true }), 350);

  if (loading) {
    api(`/api/note?id=${encodeURIComponent(item.id)}`)
      .then((r) => { text = r.markdown; })
      .catch((e) => { toast(`笔记读取失败：${e.message}`); })
      .finally(() => { loading = false; sheet.render(html()); });
  }
}
